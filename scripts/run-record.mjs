#!/usr/bin/env node
// Writer and checker for unattended run records:
// runs/<YYYYMMDD>-<slug>/RUN.md (see skills/orchestrating-factory/references/run-record.md).
// Usage:
//   node scripts/run-record.mjs new <slug> --goal TEXT --chain "a -> b" --exit-test TEXT
//        [--level L0|L1|L2] [--tier T1|T2|T3] [--budget TEXT] [--constraints TEXT] [--project DIR]
//   node scripts/run-record.mjs slice <run> --name NAME [--group G1] [--agent factory-t2]
//        [--files PATHS] [--check CMD]
//   node scripts/run-record.mjs status <run> <#> <pending|running|done|failed|blocked> [--evidence TEXT]
//   node scripts/run-record.mjs log <run> <entry...>
//   node scripts/run-record.mjs report <run> --from FILE
//   node scripts/run-record.mjs check <run>
//   node scripts/run-record.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { check as checkReport } from "./check-report.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.FACTORY_ROOT ? path.resolve(process.env.FACTORY_ROOT) : path.resolve(HERE, "..");
const STATUSES = ["pending", "running", "done", "failed", "blocked"];
const HEADER = "| # | Group | Agent | Slice | Files | Check | Status | Evidence |";
const SEPARATOR = "| --- | --- | --- | --- | --- | --- | --- | --- |";

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function freeArgs(argv) {
  const withValue = new Set(["--goal", "--chain", "--exit-test", "--level", "--tier", "--budget", "--constraints", "--project", "--name", "--group", "--agent", "--files", "--check", "--evidence", "--from"]);
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      if (withValue.has(argv[i])) i++;
      continue;
    }
    out.push(argv[i]);
  }
  return out;
}
function clipCell(value) {
  return String(value ?? "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim() || "-";
}
function splitRow(line) {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}
function renderRow(cells) {
  return "| " + cells.map(clipCell).join(" | ") + " |";
}
function dateStamp(now) {
  return (now || new Date().toISOString()).slice(0, 10).replace(/-/g, "");
}
function resolveProject(project) {
  return path.resolve(project || process.cwd());
}
function resolveRunFile(target, project) {
  const base = resolveProject(project);
  const direct = path.resolve(base, target);
  if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) return path.join(direct, "RUN.md");
  if (fs.existsSync(direct)) return direct;
  const withMd = direct.endsWith(".md") ? direct : path.join(direct, "RUN.md");
  if (fs.existsSync(withMd)) return withMd;
  throw new Error(`run record not found: ${target}`);
}
function tableRange(lines) {
  const header = lines.findIndex((line) => line.trim().startsWith("| # |"));
  if (header < 0) return null;
  let sep = -1;
  for (let i = header + 1; i < lines.length; i++) {
    if (/^\|[\s:|-]+\|$/.test(lines[i].trim())) {
      sep = i;
      break;
    }
    if (lines[i].trim()) return null;
  }
  if (sep < 0) return null;
  let end = sep + 1;
  while (end < lines.length && lines[end].trim().startsWith("|")) end++;
  return { header, sep, end };
}
function parseRows(lines, range) {
  if (!range) return [];
  const rows = [];
  for (let i = range.sep + 1; i < range.end; i++) {
    if (!lines[i].trim()) continue;
    const cells = splitRow(lines[i]);
    while (cells.length < 8) cells.push("-");
    rows.push(cells.slice(0, 8));
  }
  return rows;
}
function renderTable(rows) {
  return [HEADER, SEPARATOR, ...rows.map(renderRow)];
}
function sectionText(text, heading) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith("## ")) {
      end = i;
      break;
    }
  }
  return { lines, start, end, body: lines.slice(start + 1, end).join("\n") };
}
function checkChain(chain) {
  const names = String(chain || "").split(" -> ").map((name) => name.trim()).filter(Boolean);
  if (!names.length) return ["Chain: empty"];
  const problems = [];
  for (const name of names) {
    if (!fs.existsSync(path.join(ROOT, "skills", name, "SKILL.md"))) problems.push(`Chain: unknown skill "${name}"`);
  }
  return problems;
}

export function checkRunRecord(file, opts = {}) {
  const problems = [];
  if (!fs.existsSync(file)) return [`run record not found: ${file}`];
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  if (!/^# Run \S+/m.test(text)) problems.push("missing title: # Run <YYYYMMDD>-<slug>");

  const head = text.split(/^## /m)[0] || "";
  const fields = {};
  for (const line of head.split("\n")) {
    const match = line.match(/^(Goal|Chain|Exit test|Level|Tier|Budget|Constraints):\s*(.*)$/);
    if (match) fields[match[1]] = match[2].trim();
  }
  for (const label of ["Goal", "Chain", "Exit test", "Level", "Tier", "Budget", "Constraints"]) {
    if (!fields[label]) problems.push(`missing header field: ${label}`);
  }
  if (fields.Level && !["L0", "L1", "L2"].includes(fields.Level)) problems.push(`Level: "${fields.Level}" is not L0, L1 or L2`);
  if (fields.Tier && !["T1", "T2", "T3"].includes(fields.Tier)) problems.push(`Tier: "${fields.Tier}" is not T1, T2 or T3`);
  if (fields.Chain) problems.push(...checkChain(fields.Chain));

  const range = tableRange(lines);
  const rows = parseRows(lines, range);
  if (!range) problems.push("missing slices table");
  else if (rows.length === 0) problems.push("slices table has no rows");
  const seen = new Set();
  for (const row of rows) {
    const [num, , , , , , status, evidence] = row;
    if (!/^\d+$/.test(num)) problems.push(`slice #: "${num}" is not a number`);
    else if (seen.has(num)) problems.push(`slice #${num}: duplicate number`);
    seen.add(num);
    if (!STATUSES.includes(status)) problems.push(`slice #${num}: unknown status "${status}"`);
    if (status === "done" && !/->\s*exit\s*0\b/.test(evidence)) {
      problems.push(`slice #${num}: done requires evidence matching "<command> -> exit 0"`);
    }
  }
  if (sectionText(text, "Log") === null) problems.push("missing ## Log section");
  const report = sectionText(text, "Report");
  if (report === null) problems.push("missing ## Report section");
  else {
    let schema;
    try {
      schema = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "report-schema.json"), "utf8"));
    } catch (error) {
      problems.push(`report schema unavailable: ${error.message}`);
    }
    if (schema) {
      const envelopeProblems = checkReport(report.body, schema, opts.root || ROOT);
      for (const problem of envelopeProblems) problems.push(`report: ${problem}`);
    }
  }
  return problems;
}

function makeRecord({ id, goal, chain, exitTest, level = "L1", tier = "T2", budget = "one agent, 3 tries", constraints = "none" }) {
  return [
    `# Run ${id}`,
    "",
    `Goal:        ${goal}`,
    `Chain:       ${chain}`,
    `Exit test:   ${exitTest}`,
    `Level:       ${level}`,
    `Tier:        ${tier}`,
    `Budget:      ${budget}`,
    `Constraints: ${constraints}`,
    "",
    "## Slices",
    "",
    HEADER,
    SEPARATOR,
    "",
    "Status: `pending`, `running`, `done`, `failed`, `blocked`.",
    "A `done` row has evidence: `<command> -> exit <n>`.",
    "A `running` row with no evidence after a crash is read as failed.",
    "",
    "## Log",
    "",
    "## Report",
    "",
    "<paste the result envelope from result-envelope.md; it must pass scripts/check-report.mjs>",
    "",
  ].join("\n");
}
function normalizeId(slug, now) {
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error("slug must use lowercase letters, digits and hyphens");
  return /^\d{8}-/.test(slug) ? slug : `${dateStamp(now)}-${slug}`;
}
function writeRecord(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text.endsWith("\n") ? text : text + "\n");
}

function cmdNew(argv) {
  const rest = freeArgs(argv);
  const slug = rest[0];
  if (!slug) throw new Error("usage: run-record.mjs new <slug> --goal TEXT --chain \"a -> b\" --exit-test TEXT");
  const goal = flag(argv, "--goal");
  const chain = flag(argv, "--chain");
  const exitTest = flag(argv, "--exit-test");
  if (!goal || !chain || !exitTest) throw new Error("new requires --goal, --chain and --exit-test");
  const project = resolveProject(flag(argv, "--project"));
  const id = normalizeId(slug);
  const file = path.join(project, "runs", id, "RUN.md");
  if (fs.existsSync(file) && !has(argv, "--force")) throw new Error(`run record already exists: ${file} (pass --force to replace)`);
  const text = makeRecord({
    id,
    goal,
    chain,
    exitTest,
    level: flag(argv, "--level") || "L1",
    tier: flag(argv, "--tier") || "T2",
    budget: flag(argv, "--budget") || "one agent, 3 tries",
    constraints: flag(argv, "--constraints") || "none",
  });
  writeRecord(file, text);
  return { file, id };
}

function cmdSlice(argv) {
  const rest = freeArgs(argv);
  const target = rest[0];
  if (!target) throw new Error("usage: run-record.mjs slice <run> --name NAME [--group G1] [--agent factory-t2] [--files PATHS] [--check CMD]");
  const name = flag(argv, "--name");
  if (!name) throw new Error("slice requires --name");
  const file = resolveRunFile(target, flag(argv, "--project"));
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  let range = tableRange(lines);
  if (!range) throw new Error(`missing slices table in ${file}`);
  let rows = parseRows(lines, range);
  const next = rows.reduce((max, row) => Math.max(max, Number(row[0]) || 0), 0) + 1;
  rows.push([String(next), flag(argv, "--group") || "G1", flag(argv, "--agent") || "factory-t2", name, flag(argv, "--files") || "-", flag(argv, "--check") || "-", "pending", "-"]);
  lines.splice(range.header, range.end - range.header, ...renderTable(rows));
  writeRecord(file, lines.join("\n"));
  return { file, number: next };
}

function cmdStatus(argv) {
  const rest = freeArgs(argv);
  const target = rest[0];
  const number = rest[1];
  const status = rest[2];
  if (!target || !number || !status) throw new Error("usage: run-record.mjs status <run> <#> <pending|running|done|failed|blocked> [--evidence TEXT]");
  if (!STATUSES.includes(status)) throw new Error(`status must be one of ${STATUSES.join(", ")}`);
  const file = resolveRunFile(target, flag(argv, "--project"));
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const range = tableRange(lines);
  const rows = parseRows(lines, range);
  const row = rows.find((item) => item[0] === String(number));
  if (!row) throw new Error(`slice #${number} not found in ${file}`);
  const evidence = flag(argv, "--evidence");
  if (status === "done" && !evidence) throw new Error("done requires --evidence \"<command> -> exit 0\"");
  row[6] = status;
  if (evidence !== undefined) row[7] = evidence;
  lines.splice(range.header, range.end - range.header, ...renderTable(rows));
  writeRecord(file, lines.join("\n"));
  return { file, number: Number(number), status, evidence: evidence ?? row[7] };
}

function cmdLog(argv) {
  const rest = freeArgs(argv);
  const target = rest[0];
  const entry = rest.slice(1).join(" ").trim() || flag(argv, "--entry");
  if (!target || !entry) throw new Error("usage: run-record.mjs log <run> <entry...>");
  const file = resolveRunFile(target, flag(argv, "--project"));
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.trim() === "## Log");
  if (start < 0) throw new Error(`missing ## Log section in ${file}`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith("## ")) {
      end = i;
      break;
    }
  }
  let insert = end;
  while (insert > start + 1 && !lines[insert - 1].trim()) insert--;
  const time = new Date().toISOString().slice(11, 16);
  lines.splice(insert, 0, `- ${time} ${entry}`);
  writeRecord(file, lines.join("\n"));
  return { file, entry };
}

function cmdReport(argv) {
  const rest = freeArgs(argv);
  const target = rest[0];
  if (!target) throw new Error("usage: run-record.mjs report <run> --from FILE");
  const file = resolveRunFile(target, flag(argv, "--project"));
  const from = flag(argv, "--from");
  let envelope;
  if (from) {
    if (!fs.existsSync(from)) throw new Error(`report file not found: ${from}`);
    envelope = fs.readFileSync(from, "utf8");
  } else if (!process.stdin.isTTY) envelope = fs.readFileSync(0, "utf8");
  else throw new Error("report requires --from FILE or stdin");
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "report-schema.json"), "utf8"));
  const problems = checkReport(envelope, schema, ROOT);
  if (problems.length) throw new Error(`invalid result envelope: ${problems.join("; ")}`);
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.trim() === "## Report");
  if (start < 0) throw new Error(`missing ## Report section in ${file}`);
  const before = lines.slice(0, start + 1);
  writeRecord(file, [...before, "", envelope.trim(), ""].join("\n"));
  return { file };
}

function runCheckCli(argv) {
  const target = freeArgs(argv)[0] || flag(argv, "--dir");
  if (!target) throw new Error("usage: run-record.mjs check <run-dir|RUN.md>");
  const file = resolveRunFile(target, flag(argv, "--project"));
  const problems = checkRunRecord(file);
  if (problems.length) {
    console.error(`run-record: ${problems.length} problem(s) in ${file}`);
    for (const problem of problems) console.error(`  ${problem}`);
    return 1;
  }
  console.log(`run-record: ok - ${file}`);
  return 0;
}

function runCheck() {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-run-check-"));
  try {
    const project = path.join(temp, "project");
    fs.mkdirSync(project, { recursive: true });
    const cli = (args) => spawnCli([fileURLToPath(import.meta.url), ...args], { cwd: project });
    const created = cli(["new", "demo", "--goal", "Ship run records", "--chain", "implementing-changes -> verifying-changes", "--exit-test", "node check.mjs exits 0", "--project", project]);
    must(created.status === 0, `new failed: ${created.stderr}`);
    const file = path.join(project, "runs", `${dateStamp()}-demo`, "RUN.md");
    must(fs.existsSync(file), "new did not create runs/<date>-demo/RUN.md");
    must(fs.readFileSync(file, "utf8").includes("# Run " + path.basename(path.dirname(file))), "new title is wrong");
    const emptyProblems = checkRunRecord(file);
    must(emptyProblems.some((p) => p.includes("no rows")) && emptyProblems.some((p) => p.includes("report:")), "an empty run record must fail check");

    const slice1 = cli(["slice", file, "--name", "Add writer", "--group", "G1", "--agent", "factory-t2", "--files", "scripts/run-record.mjs", "--check", "node check.mjs"]);
    must(slice1.status === 0, `slice failed: ${slice1.stderr}`);
    const slice2 = cli(["slice", file, "--name", "Run checks", "--group", "G2", "--files", "docs/"]);
    must(slice2.status === 0, `second slice failed: ${slice2.stderr}`);
    const badDone = cli(["status", file, "1", "done"]);
    must(badDone.status !== 0 && /requires --evidence/.test(badDone.stderr), "done without evidence must be refused");
    const done1 = cli(["status", file, "1", "done", "--evidence", "node check.mjs -> exit 0"]);
    must(done1.status === 0, `status done failed: ${done1.stderr}`);
    const run2 = cli(["status", file, "2", "running"]);
    must(run2.status === 0, `status running failed: ${run2.stderr}`);
    const logged = cli(["log", file, "assume | chose JSONL store | reversible: yes"]);
    must(logged.status === 0, `log failed: ${logged.stderr}`);
    must(fs.readFileSync(file, "utf8").includes("assume | chose JSONL store"), "log entry missing");

    const envelopeFile = path.join(project, "reply.txt");
    fs.writeFileSync(envelopeFile, [
      "Outcome:       done",
      "Chain:         implementing-changes -> verifying-changes",
      "Tiers used:    T2/factory-t2, 0 retries",
      "Evidence:      node check.mjs -> exit 0",
      "Changed:       scripts/run-record.mjs",
      "Docs impact:   skills/orchestrating-factory/references/run-record.md",
      "Assumed:       none",
      "Blocked:       none",
      "Not verified:  none",
      "Learned:       none",
      "",
    ].join("\n"));
    const report = cli(["report", file, "--from", envelopeFile]);
    must(report.status === 0, `report failed: ${report.stderr}`);
    const checked = cli(["check", file]);
    must(checked.status === 0 && checked.stdout.includes("run-record: ok"), `complete record check failed: ${checked.stdout} ${checked.stderr}`);
    const text = fs.readFileSync(file, "utf8");
    must(text.includes("node check.mjs -> exit 0") && text.includes("Outcome:       done") && text.includes("| 2 | G2 | factory-t2 | Run checks |"), "written record is missing data");

    const badEnvelope = path.join(project, "bad.txt");
    fs.writeFileSync(badEnvelope, fs.readFileSync(envelopeFile, "utf8").replace("Learned:       none\n", ""));
    const badReport = cli(["report", file, "--from", badEnvelope]);
    must(badReport.status !== 0 && /invalid result envelope/.test(badReport.stderr), "invalid envelope must be refused");
    const before = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, before.replace("| done | node check.mjs -> exit 0 |", "| done | looks fine |"));
    must(checkRunRecord(file).some((p) => p.includes("done requires evidence")), "done without exit 0 must fail check");
    fs.writeFileSync(file, before.replace("| running | - |", "| nonsense | - |"));
    must(checkRunRecord(file).some((p) => p.includes("unknown status")), "unknown status must fail check");
    fs.writeFileSync(file, before.replace("Chain:       implementing-changes -> verifying-changes", "Chain:       no-such-skill"));
    must(checkRunRecord(file).some((p) => p.includes("unknown skill")), "unknown header chain skill must fail check");

    const explicit = cli(["new", "20261215-explicit", "--goal", "Explicit id", "--chain", "implementing-changes", "--exit-test", "true", "--project", project]);
    must(explicit.status === 0 && fs.existsSync(path.join(project, "runs", "20261215-explicit", "RUN.md")), "explicit dated slug failed");
    const duplicate = cli(["new", "20261215-explicit", "--goal", "Again", "--chain", "implementing-changes", "--exit-test", "true", "--project", project]);
    must(duplicate.status !== 0, "duplicate run must fail without --force");
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("run-record --check: FAIL " + problem);
    return 1;
  }
  console.log("run-record --check: ok - new, slice, status, log, report, check, invalid cases and CLI fixtures pass");
  return 0;
}

function spawnCli(args, opts = {}) {
  return spawnSync(process.execPath, args, { encoding: "utf8", timeout: 30000, ...opts });
}

function main(argv) {
  if (argv[0] === "--check") return runCheck();
  if (has(argv, "--help") || has(argv, "-h")) {
    console.log("usage: node scripts/run-record.mjs <new|slice|status|log|report|check> ... | --check");
    return 0;
  }
  const cmd = argv[0];
  if (cmd === "new") {
    const result = cmdNew(argv.slice(1));
    console.log(`Run record created: ${result.file}`);
    return 0;
  }
  if (cmd === "slice") {
    const result = cmdSlice(argv.slice(1));
    console.log(`Added slice #${result.number} to ${result.file}`);
    return 0;
  }
  if (cmd === "status" || cmd === "set") {
    const result = cmdStatus(argv.slice(1));
    console.log(`Slice #${result.number} -> ${result.status}${result.evidence ? ` (${result.evidence})` : ""}`);
    return 0;
  }
  if (cmd === "log") {
    const result = cmdLog(argv.slice(1));
    console.log(`Logged to ${result.file}`);
    return 0;
  }
  if (cmd === "report") {
    const result = cmdReport(argv.slice(1));
    console.log(`Report written to ${result.file}`);
    return 0;
  }
  if (cmd === "check") return runCheckCli(argv.slice(1));
  throw new Error("usage: run-record.mjs <new|slice|status|log|report|check> ... (or --check)");
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("run-record.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("run-record: " + error.message);
    process.exitCode = 1;
  }
}
export { runCheck as checkRunRecordFixtures };
