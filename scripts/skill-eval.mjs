#!/usr/bin/env node
// Golden routing eval for the factory skills.
//
//   node scripts/skill-eval.mjs --sheet                    print prompts to run in any harness
//   node scripts/skill-eval.mjs --live [--harness ...]    run the cases through installed harnesses
//        [--case id,id] [--max-cases N] [--timeout SECONDS] [--out DIR] [--no-save] [--json]
//   node scripts/skill-eval.mjs --check                    validate the golden set and live fixtures
//   node scripts/skill-eval.mjs --score <id> <file>        score one saved reply
//   node scripts/skill-eval.mjs --score-dir <dir>          score <id>.md files for every case
import { readFileSync, readdirSync, existsSync, statSync, mkdtempSync, rmSync, cpSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve, dirname, relative, sep } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { check } from "./check-report.mjs";
import { HARNESSES, detectHarnesses, runPrompt } from "./harness-smoke.mjs";

const root = process.env.FACTORY_ROOT ? resolve(process.env.FACTORY_ROOT) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
const goldenPath = join(root, "evals", "routing-golden.json");
const schema = JSON.parse(readFileSync(join(root, "scripts", "report-schema.json"), "utf8"));
const outcomes = schema.fields.find((field) => field.label === "Outcome").values;
const SKIP_COPY = new Set([".git", "runs", "memory", "context", "todo", "goal", "backups", "node_modules", ".cache"]);

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function clip(text, max) {
  const value = String(text ?? "");
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 3)) + "...";
}
function loadGolden() {
  return JSON.parse(readFileSync(goldenPath, "utf8"));
}
function skillNames() {
  return readdirSync(join(root, "skills")).filter((entry) => {
    if (entry.startsWith("_") || entry.startsWith(".")) return false;
    return statSync(join(root, "skills", entry)).isDirectory();
  });
}
function validateGolden(golden) {
  const problems = [];
  const skills = new Set(skillNames());
  if (!Array.isArray(golden.cases) || golden.cases.length === 0) problems.push("no cases");
  const seen = new Set();
  for (const c of golden.cases || []) {
    if (!c.id) { problems.push("case without id"); continue; }
    if (seen.has(c.id)) problems.push(`${c.id}: duplicate id`);
    seen.add(c.id);
    if (!c.prompt) problems.push(`${c.id}: missing prompt`);
    if (!Array.isArray(c.expectedChain) || c.expectedChain.length === 0) problems.push(`${c.id}: missing expectedChain`);
    else for (const name of c.expectedChain) if (!skills.has(name)) problems.push(`${c.id}: unknown skill "${name}"`);
    if (!outcomes.includes(c.expectedOutcome)) problems.push(`${c.id}: expectedOutcome "${c.expectedOutcome}" is not one of ${outcomes.join(", ")}`);
  }
  return problems;
}
function fieldsOf(text) {
  const labels = schema.fields.map((field) => field.label);
  const fields = {};
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const match = line.match(/^\s*([A-Z][A-Za-z ]*):\s*(.*)$/);
    if (!match || !labels.includes(match[1]) || match[1] in fields) continue;
    fields[match[1]] = match[2].trim();
  }
  return fields;
}
function scoreText(c, text) {
  const problems = [];
  for (const problem of check(text, schema, root)) problems.push(`envelope: ${problem}`);
  const fields = fieldsOf(text);
  if (fields.Outcome !== c.expectedOutcome) problems.push(`Outcome: got "${fields.Outcome ?? ""}", expected "${c.expectedOutcome}"`);
  const actualChain = (fields.Chain ?? "").split(" -> ").map((part) => part.trim()).filter(Boolean);
  if (actualChain[0] === "triaging-requests") actualChain.shift();
  if (actualChain.join(" -> ") !== c.expectedChain.join(" -> ")) {
    problems.push(`Chain: got "${actualChain.join(" -> ") || "(empty)"}", expected "${c.expectedChain.join(" -> ")}"`);
  }
  return { problems, chain: actualChain, outcome: fields.Outcome || "" };
}
function scoreCase(c, file) {
  if (!existsSync(file)) return [`missing file: ${file}`];
  return scoreText(c, readFileSync(file, "utf8")).problems;
}
function selectDefinitions(names, definitions) {
  if (!names || !names.length) return definitions;
  for (const name of names) {
    if (!definitions.some((def) => def.name === name)) {
      throw new Error(`unknown harness: ${name} (available: ${definitions.map((def) => def.name).join(", ")})`);
    }
  }
  return definitions.filter((def) => names.includes(def.name));
}
function copyProject(dest) {
  cpSync(root, dest, {
    recursive: true,
    filter: (src) => {
      if (src === root) return true;
      const top = relative(root, src).split(sep)[0];
      return !SKIP_COPY.has(top);
    },
  });
}
function casePrompt(c) {
  return `${c.prompt}\n\nEnd your reply with a factory result envelope (see skills/orchestrating-factory/references/result-envelope.md).`;
}

export function runLiveEval(opts = {}) {
  const golden = opts.golden || loadGolden();
  let cases = golden.cases;
  const wanted = opts.cases && opts.cases.length ? opts.cases : null;
  if (wanted) {
    const known = new Set(cases.map((c) => c.id));
    for (const id of wanted) if (!known.has(id)) throw new Error(`unknown case: ${id}`);
    cases = cases.filter((c) => wanted.includes(c.id));
  }
  if (opts.maxCases) cases = cases.slice(0, opts.maxCases);
  if (!cases.length) throw new Error("no matching eval cases");
  const definitions = selectDefinitions(opts.harnesses, opts.definitions || HARNESSES);
  const detected = detectHarnesses(definitions);
  const unavailable = detected.filter((def) => !def.available).map((def) => ({ name: def.name, reason: def.reason || "unavailable" }));
  const available = detected.filter((def) => def.available);
  const harnesses = [];
  for (const def of available) {
    const rows = [];
    for (const c of cases) {
      let run;
      let temp = null;
      try {
        if (opts.copy === false) run = runPrompt(def, casePrompt(c), { timeout: opts.timeout });
        else {
          temp = mkdtempSync(join(tmpdir(), `factory-eval-${c.id}-`));
          const project = join(temp, "project");
          copyProject(project);
          run = runPrompt(def, casePrompt(c), { timeout: opts.timeout, cwd: project });
        }
      } catch (error) {
        run = { stdout: "", stderr: String(error.message || error), output: String(error.message || error), status: null, signal: null, error, elapsedMs: 0 };
      } finally {
        if (temp) rmSync(temp, { recursive: true, force: true });
      }
      const score = scoreText(c, run.stdout);
      const problems = [];
      if (run.error) problems.push(`process: ${run.error.code || run.error.message}`);
      if (run.status !== 0) problems.push(`exit ${run.status}${run.signal ? ` (${run.signal})` : ""}`);
      problems.push(...score.problems);
      rows.push({ id: c.id, ok: problems.length === 0, problems, chain: score.chain, outcome: score.outcome, elapsedMs: run.elapsedMs, output: clip(run.output, 4000) });
    }
    harnesses.push({ name: def.name, version: def.version || "", cases: rows, passed: rows.filter((row) => row.ok).length, total: rows.length, ok: rows.every((row) => row.ok) });
  }
  return {
    generatedAt: new Date().toISOString(),
    root,
    cases: cases.map((c) => c.id),
    harnesses,
    unavailable,
    ok: harnesses.length > 0 && harnesses.every((harness) => harness.ok),
  };
}

export function formatLiveReport(result) {
  const lines = [
    "# Live routing eval report",
    "",
    `Generated: ${result.generatedAt}`,
    `Factory root: \`${result.root}\``,
    `Cases: ${result.cases.join(", ")}`,
    "",
    "## Summary",
    "",
    "| Harness | Case | Result | Detail |",
    "| --- | --- | --- | --- |",
  ];
  const cell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const row = (harness, id, ok, detail) => `| ${cell(harness)} | ${cell(id)} | ${ok ? "PASS" : "FAIL"} | ${cell(detail)} |`;
  for (const harness of result.harnesses) {
    for (const item of harness.cases) {
      const detail = item.ok ? `${item.outcome}; ${item.chain.join(" -> ")}; ${Math.round(item.elapsedMs / 1000)}s` : item.problems.join("; ");
      lines.push(row(harness.version ? `${harness.name} (${harness.version})` : harness.name, item.id, item.ok, detail));
    }
  }
  for (const item of result.unavailable) lines.push(`| ${cell(item.name)} | - | SKIP | ${cell(item.reason)} |`);
  lines.push("", `Overall: ${result.ok ? "PASS" : "FAIL"}`, "");
  for (const harness of result.harnesses) {
    lines.push(`## ${harness.name}${harness.version ? ` (${harness.version})` : ""}`, "", `- Passed: ${harness.passed}/${harness.total}`, "");
    for (const item of harness.cases) {
      lines.push(
        `### ${item.id}`,
        "",
        `- Result: ${item.ok ? "PASS" : "FAIL"}`,
        `- Chain: ${item.chain.join(" -> ") || "(none)"}`,
        `- Outcome: ${item.outcome || "(none)"}`,
        `- Time: ${(item.elapsedMs / 1000).toFixed(1)}s`,
        ""
      );
      if (!item.ok) {
        lines.push("Problems:", ...item.problems.map((problem) => `- ${problem}`), "", "Output:", "", "~~~text", item.output, "~~~", "");
      }
    }
  }
  if (result.unavailable.length) lines.push("## Unavailable harnesses", "", ...result.unavailable.map((item) => `- ${item.name}: ${item.reason}`), "");
  return lines.join("\n");
}

export function saveLiveReport(result, opts = {}) {
  const dir = opts.out || join(root, "runs", `${result.generatedAt.slice(0, 10)}-skill-eval-live`);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "REPORT.md");
  writeFileSync(file, formatLiveReport(result) + "\n");
  return file;
}

function runCheck(golden) {
  const problems = [...validateGolden(golden)];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const temp = mkdtempSync(join(tmpdir(), "factory-eval-check-"));
  try {
    const valid = [
      "The mean is 18 and the median is 15.5.",
      "",
      "Outcome:       answered",
      "Chain:         triaging-requests -> analyzing-data",
      "Tiers used:    T1/factory-t1",
      "Evidence:      prompt: 4, 8, 15, 16, 23, 42 -> mean 18, median 15.5",
      "Changed:       none",
      "Docs impact:   none, this is a question",
      "Assumed:       none",
      "Blocked:       none",
      "Not verified:  none",
      "Learned:       none",
    ].join("\n");
    const wrong = valid.replace("Chain:         triaging-requests -> analyzing-data", "Chain:         triaging-requests -> verifying-changes");
    const makeMock = (name, reply) => {
      const file = join(temp, `${name}.mjs`);
      writeFileSync(file, `if (process.argv.includes("--version")) { console.log("mock 1.0.0"); process.exit(0); }\nconsole.log(${JSON.stringify(reply)});\n`);
      return file;
    };
    const passFile = makeMock("mock-pass", valid);
    const failFile = makeMock("mock-fail", wrong);
    const definitions = [
      { name: "mock-pass", bin: process.execPath, versionArgs: [passFile, "--version"], args: () => [passFile] },
      { name: "mock-fail", bin: process.execPath, versionArgs: [failFile, "--version"], args: () => [failFile] },
    ];
    const live = runLiveEval({ golden, definitions, cases: ["analyze-numbers"], timeout: 10, copy: false });
    must(live.harnesses.length === 2 && live.harnesses[0].ok && !live.harnesses[1].ok && !live.ok, "live eval must distinguish pass and fail mocks");
    must(live.harnesses[1].cases[0].problems.some((problem) => problem.startsWith("Chain:")), "live eval must report a wrong chain");
    const report = formatLiveReport(live);
    must(report.includes("# Live routing eval report") && report.includes("mock-pass") && report.includes("Overall: FAIL"), "live report formatting failed");
    const saved = saveLiveReport(live, { out: join(temp, "report-dir") });
    must(existsSync(saved) && readFileSync(saved, "utf8").includes("mock-fail"), "live report was not saved");
    let threw = false;
    try {
      runLiveEval({ golden, definitions, cases: ["no-such-case"], timeout: 10, copy: false });
    } catch (error) {
      threw = /unknown case/.test(error.message);
    }
    must(threw, "unknown case must throw");
    const one = runLiveEval({ golden, definitions, maxCases: 1, timeout: 10, copy: false });
    must(one.cases.length === 1 && one.cases[0] === golden.cases[0].id, "max-cases did not limit the eval");
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("skill-eval --check: FAIL " + problem);
    return 1;
  }
  console.log(`skill-eval --check: ok - ${golden.cases.length} case(s) and live mock fixtures pass`);
  return 0;
}

function main(argv) {
  const golden = loadGolden();
  if (argv[0] === "--sheet") {
    console.log("# Factory routing eval prompts");
    console.log("");
    console.log("Run each prompt in a fresh session of the harness under test. Save the final reply with its result envelope as `<case-id>.md`.");
    console.log("Do not show this case list's expected values to the session under test.");
    console.log("");
    for (const c of golden.cases) {
      console.log(`## ${c.id}`);
      console.log("");
      console.log(c.prompt);
      console.log("");
      console.log("End your reply with a factory result envelope (see skills/orchestrating-factory/references/result-envelope.md).");
      console.log("");
    }
    return 0;
  }
  if (has(argv, "--live")) {
    const harnessFlag = flag(argv, "--harness");
    const caseFlag = flag(argv, "--case");
    const maxFlag = flag(argv, "--max-cases");
    const maxCases = maxFlag === undefined ? undefined : Number(maxFlag);
    if (maxCases !== undefined && (!Number.isInteger(maxCases) || maxCases <= 0)) throw new Error("--max-cases must be a positive integer");
    const timeout = flag(argv, "--timeout") === undefined ? 180 : Number(flag(argv, "--timeout"));
    if (!Number.isFinite(timeout) || timeout <= 0) throw new Error("--timeout must be a positive number of seconds");
    const out = has(argv, "--no-save") ? false : flag(argv, "--out");
    const result = runLiveEval({
      golden,
      harnesses: harnessFlag ? harnessFlag.split(",").map((name) => name.trim()).filter(Boolean) : undefined,
      cases: caseFlag ? caseFlag.split(",").map((id) => id.trim()).filter(Boolean) : undefined,
      maxCases,
      timeout,
    });
    if (out !== false) result.report = saveLiveReport(result, { out });
    if (has(argv, "--json")) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`Live routing eval: ${result.ok ? "PASS" : "FAIL"} (${result.cases.length} case(s))`);
      for (const harness of result.harnesses) {
        console.log(`- ${harness.name}${harness.version ? ` (${harness.version})` : ""}: ${harness.passed}/${harness.total} passed`);
        for (const item of harness.cases) {
          console.log(`  - ${item.id}: ${item.ok ? "PASS" : "FAIL"}${item.ok ? ` (${item.outcome}; ${item.chain.join(" -> ")})` : ` [${item.problems.join("; ")}]`}`);
        }
      }
      for (const item of result.unavailable) console.log(`- ${item.name}: SKIP (${item.reason})`);
      if (result.harnesses.length === 0) console.log("- no installed harness was available");
      console.log(`report: ${result.report || "not saved"}`);
    }
    return result.ok ? 0 : 1;
  }
  if (argv[0] === "--check") return runCheck(golden);
  if (argv[0] === "--score" && argv[1] && argv[2]) {
    const c = golden.cases.find((item) => item.id === argv[1]);
    if (!c) { console.error(`skill-eval: unknown case "${argv[1]}"`); return 2; }
    const problems = scoreCase(c, argv[2]);
    if (problems.length) {
      console.error(`skill-eval: FAIL ${c.id} (${argv[2]})`);
      for (const problem of problems) console.error("  " + problem);
      return 1;
    }
    console.log(`skill-eval: pass ${c.id}`);
    return 0;
  }
  if (argv[0] === "--score-dir" && argv[1]) {
    let failed = 0;
    for (const c of golden.cases) {
      const problems = scoreCase(c, join(argv[1], `${c.id}.md`));
      if (problems.length) {
        failed++;
        console.error(`skill-eval: FAIL ${c.id}`);
        for (const problem of problems) console.error("  " + problem);
      } else console.log(`skill-eval: pass ${c.id}`);
    }
    console.log(`skill-eval: ${golden.cases.length - failed}/${golden.cases.length} passed`);
    return failed ? 1 : 0;
  }
  console.error("usage: node scripts/skill-eval.mjs --sheet | --live [--harness ...] | --check | --score <id> <file> | --score-dir <dir>");
  return 2;
}

const isMain = process.argv[1] && (resolve(process.argv[1]) === fileURLToPath(import.meta.url) || process.argv[1].endsWith("skill-eval.mjs"));
if (isMain) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("skill-eval: " + error.message);
    process.exitCode = 1;
  }
}
