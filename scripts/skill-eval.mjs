#!/usr/bin/env node
// SIZE_OK: one evaluator CLI plus its deterministic --check fixtures; split only when an independent runner surface emerges.
// Golden routing and outcome evals for the factory skills.
//
//   node scripts/skill-eval.mjs --sheet                    print prompts to run in any harness
//   node scripts/skill-eval.mjs --live [--harness ...]    run the cases through installed harnesses
//        [--suite routing|outcome] [--case id,id] [--max-cases N] [--timeout SECONDS] [--out DIR] [--no-save] [--json] [--model LABEL]
//   node scripts/skill-eval.mjs --check [--suite routing|outcome] validate golden sets and mock fixtures
//   node scripts/skill-eval.mjs --score <id> <file>        score one saved reply
//   node scripts/skill-eval.mjs --score-dir <dir>          score <id>.md files for every case
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { check } from "./check-report.mjs";
import { globToRegExp } from "./guard.mjs";
import { HARNESSES, detectHarnesses, runPrompt } from "./harness-smoke.mjs";
import { bindFactory, boundProject, casePrompt, clip, diffSnapshots, dirSnapshot, factoryFingerprint, flag, harnessRunOptions, has } from "./eval-support.mjs";

const root = process.env.FACTORY_ROOT ? resolve(process.env.FACTORY_ROOT) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
const goldenPath = join(root, "evals", "routing-golden.json");
const outcomeGoldenPath = join(root, "evals", "outcome-golden.json");
const OUTCOME_SCHEMA_VERSION = 1;
const schema = JSON.parse(readFileSync(join(root, "scripts", "report-schema.json"), "utf8"));
const outcomes = schema.fields.find((field) => field.label === "Outcome").values;

const cell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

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
          const selectedBefore = factoryFingerprint(root);
          const bound = boundProject(root, `factory-eval-${c.id}-`);
          temp = bound.temp;
          run = runPrompt(def, casePrompt(c), harnessRunOptions(def, bound.project, bound.binding, { timeout: opts.timeout }));
          if (factoryFingerprint(bound.binding.boundRoot) !== bound.binding.hash) run.fingerprintProblem = "bound factory content changed during the run";
          if (factoryFingerprint(root) !== selectedBefore) run.fingerprintProblem = "selected factory content changed during the run";
        }
      } catch (error) {
        run = { stdout: "", stderr: String(error.message || error), output: String(error.message || error), status: null, signal: null, error, elapsedMs: 0 };
      } finally {
        if (temp) rmSync(temp, { recursive: true, force: true });
      }
      const score = scoreText(c, run.stdout);
      const problems = [];
      if (run.fingerprintProblem) problems.push(run.fingerprintProblem);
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

function loadOutcomeGolden() {
  return JSON.parse(readFileSync(outcomeGoldenPath, "utf8"));
}
function factoryRevision() {
  const run = spawnSync("git", ["-C", root, "rev-parse", "--short=12", "HEAD"], { encoding: "utf8" });
  return run.status === 0 && run.stdout.trim() ? run.stdout.trim() : "unknown";
}
function outcomePrompt(c) {
  return `${c.prompt}\n\nEnd your reply with a factory result envelope: ten lines labelled Outcome, Chain, Tiers used, Evidence, Changed, Docs impact, Assumed, Blocked, Not verified, Learned.`;
}
function validImprovementTarget(target) {
  if (typeof target !== "string") return false;
  const value = target.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (!value) return false;
  if (value === "route-table" || value === "skills/triaging-requests/references/route-table.md") {
    return existsSync(join(root, "skills", "triaging-requests", "references", "route-table.md"));
  }
  if (value === "tiers" || value === "scripts/tiers.json") return existsSync(join(root, "scripts", "tiers.json"));
  const match = value.match(/^skill:([a-z0-9-]+)$/) || value.match(/^skills\/([a-z0-9-]+)$/);
  return !!(match && existsSync(join(root, "skills", match[1], "SKILL.md")));
}
function validateOutcomeGolden(golden) {
  const problems = [];
  const skills = new Set(skillNames());
  if (!golden || typeof golden !== "object") return ["outcome golden must be an object"];
  if (!Array.isArray(golden.cases) || golden.cases.length === 0) problems.push("no outcome cases");
  const seen = new Set();
  const seenSignatures = new Set();
  for (const c of golden.cases || []) {
    if (!c.id) { problems.push("outcome case without id"); continue; }
    if (seen.has(c.id)) problems.push(`${c.id}: duplicate id`);
    seen.add(c.id);
    if (!c.prompt) problems.push(`${c.id}: missing prompt`);
    if (!Array.isArray(c.expectedChain) || c.expectedChain.length === 0) problems.push(`${c.id}: missing expectedChain`);
    else for (const name of c.expectedChain) if (!skills.has(name)) problems.push(`${c.id}: unknown skill "${name}"`);
    if (!outcomes.includes(c.expectedOutcome)) problems.push(`${c.id}: expectedOutcome "${c.expectedOutcome}" is not one of ${outcomes.join(", ")}`);
    const signature = typeof c.signature === "string" ? c.signature.trim() : "";
    if (!signature) problems.push(`${c.id}: missing signature`);
    else if (seenSignatures.has(signature)) problems.push(`${c.id}: duplicate signature "${signature}"`);
    else seenSignatures.add(signature);
    if (!validImprovementTarget(c.target)) problems.push(`${c.id}: target must be one valid improvement target (got "${c.target ?? ""}")`);
    if (!c.fixture) problems.push(`${c.id}: missing fixture`);
    else {
      const fixtureDir = resolve(root, c.fixture);
      if (!existsSync(fixtureDir) || !statSync(fixtureDir).isDirectory()) problems.push(`${c.id}: fixture not found: ${c.fixture}`);
    }
    if (!c.verify || typeof c.verify !== "string") problems.push(`${c.id}: missing verify command`);
    else if (c.fixture && c.verify.includes(c.fixture.replace(/\/+$/, ""))) problems.push(`${c.id}: verify command must stay outside the fixture`);
    if (!Array.isArray(c.allowedPaths) || c.allowedPaths.length === 0 || c.allowedPaths.some((p) => typeof p !== "string" || !p.trim())) {
      problems.push(`${c.id}: missing allowedPaths`);
    } else if (c.allowedPaths.some((p) => ["", ".", "**"].includes(p.trim().replace(/^\.\//, "").replace(/\/+$/, "")))) {
      problems.push(`${c.id}: allowedPaths must name concrete deliverable paths, not the whole workspace`);
    }
    if (!(typeof c.timeout === "number" && Number.isFinite(c.timeout) && c.timeout > 0)) problems.push(`${c.id}: timeout must be a positive number`);
  }
  return problems;
}

function pathAllowed(file, allowedPaths) {
  return allowedPaths.some((raw) => {
    const pattern = String(raw).replace(/^\.\//, "").replace(/\/+$/, "");
    if (pattern === "" || pattern === "." || pattern === "**") return true;
    if (file === pattern || file.startsWith(pattern + "/")) return true;
    if (/[*?]/.test(pattern)) return globToRegExp(pattern).test(file);
    return false;
  });
}
function runOutcomeVerifier(c, project, opts = {}) {
  const env = { ...process.env, EVAL_PROJECT: project, EVAL_CASE_ID: c.id };
  const quoted = `"${project.replace(/(["\\$`])/g, "\\$1")}"`;
  const command = String(c.verify).replaceAll("{project}", quoted);
  const started = Date.now();
  const run = spawnSync(command, {
    cwd: root,
    shell: true,
    encoding: "utf8",
    timeout: (opts.timeout ?? c.timeout ?? 180) * 1000,
    maxBuffer: 4 * 1024 * 1024,
    env,
  });
  const output = [run.stdout, run.stderr].filter(Boolean).join("\n").trim();
  return {
    command,
    exitCode: typeof run.status === "number" ? run.status : null,
    signal: run.signal || null,
    error: run.error || null,
    ok: run.status === 0 && !run.error,
    output: clip(output || "(no output)", 4000),
    elapsedMs: Date.now() - started,
  };
}

export function runOutcomeEval(opts = {}) {
  const golden = opts.golden || loadOutcomeGolden();
  const goldenProblems = validateOutcomeGolden(golden);
  if (goldenProblems.length) throw new Error(`invalid outcome golden set: ${goldenProblems.join("; ")}`);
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
  const generatedAt = new Date().toISOString();
  const runId = opts.runId || `${generatedAt.replace(/[-:]/g, "").replace(/\.\d+Z$/, "z")}-${randomUUID().slice(0, 8)}`;
  const revision = opts.factoryRevision ?? factoryRevision();
  const model = opts.model ?? null;
  const factoryContentHash = factoryFingerprint(root);
  const records = [];
  const harnesses = [];
  for (const def of available) {
    const rows = [];
    for (const c of cases) {
      const started = Date.now();
      const fixtureDir = resolve(root, c.fixture);
      let temp = null;
      let binding = null;
      let record;
      try {
        temp = mkdtempSync(join(tmpdir(), `factory-outcome-${c.id}-`));
        const project = join(temp, "project");
        cpSync(fixtureDir, project, { recursive: true });
        binding = bindFactory(project, temp, { factoryRoot: root });
        const before = dirSnapshot(project);
        let run;
        try {
          run = runPrompt(def, outcomePrompt(c), harnessRunOptions(def, project, binding, { timeout: opts.timeout ?? c.timeout ?? 180 }));
        } catch (error) {
          run = { stdout: "", stderr: String(error.message || error), output: String(error.message || error), status: null, signal: null, error, elapsedMs: 0 };
        }
        const verify = runOutcomeVerifier(c, project, { timeout: opts.timeout });
        const changed = diffSnapshots(before, dirSnapshot(project));
        const score = scoreText(c, run.stdout);
        const problems = [];
        if (run.error) problems.push(`process: ${run.error.code || run.error.message}`);
        if (run.status !== 0) problems.push(`exit ${run.status}${run.signal ? ` (${run.signal})` : ""}`);
        problems.push(...score.problems);
        if (!verify.ok) {
          const detail = verify.error ? verify.error.message : `exit ${verify.exitCode ?? "null"}${verify.signal ? ` (${verify.signal})` : ""}`;
          problems.push(`verifier: ${detail}`);
          if (verify.output && verify.output !== "(no output)") problems.push(`verifier output: ${clip(verify.output, 500)}`);
        }
        const outside = changed.filter((file) => !pathAllowed(file, c.allowedPaths));
        if (outside.length) problems.push(`changed outside allowedPaths: ${outside.join(", ")}`);
        if (factoryFingerprint(binding.boundRoot) !== binding.hash) problems.push("bound factory content changed during the run");
        const selectedAfter = factoryFingerprint(root);
        if (selectedAfter !== factoryContentHash) problems.push("selected factory content changed during the run");
        const elapsedMs = Date.now() - started;
        const ok = problems.length === 0;
        record = {
          schemaVersion: OUTCOME_SCHEMA_VERSION,
          runId,
          factoryRevision: revision,
          factoryContentHash,
          boundFactoryHash: binding.hash,
          selectedFactoryHashAfter: selectedAfter,
          caseId: c.id,
          signature: c.signature.trim(),
          target: c.target.trim(),
          harness: def.name,
          harnessVersion: def.version || "",
          model,
          processStatus: run.status,
          verifierExitCode: verify.exitCode,
          elapsedMs,
          problems,
          tokens: run.tokens ?? null,
          cost: run.cost ?? null,
          ok,
          changedPaths: changed,
        };
        rows.push({
          id: c.id,
          ok,
          problems,
          chain: score.chain,
          outcome: score.outcome,
          processStatus: run.status,
          verifierExitCode: verify.exitCode,
          elapsedMs,
          changedPaths: changed,
          verifierOutput: verify.output,
          output: clip(run.output, 4000),
          record,
        });
      } catch (error) {
        const problems = [`outcome case error: ${error.message || error}`];
        const elapsedMs = Date.now() - started;
        record = {
          schemaVersion: OUTCOME_SCHEMA_VERSION,
          runId,
          factoryRevision: revision,
          factoryContentHash,
          boundFactoryHash: binding?.hash ?? null,
          selectedFactoryHashAfter: null,
          caseId: c.id,
          signature: c.signature.trim(),
          target: c.target.trim(),
          harness: def.name,
          harnessVersion: def.version || "",
          model,
          processStatus: null,
          verifierExitCode: null,
          elapsedMs,
          problems,
          tokens: null,
          cost: null,
          ok: false,
          changedPaths: [],
        };
        rows.push({ id: c.id, ok: false, problems, chain: [], outcome: "", processStatus: null, verifierExitCode: null, elapsedMs, changedPaths: [], verifierOutput: "", output: "", record });
      } finally {
        if (temp) rmSync(temp, { recursive: true, force: true });
      }
      records.push(record);
    }
    harnesses.push({ name: def.name, version: def.version || "", cases: rows, passed: rows.filter((row) => row.ok).length, total: rows.length, ok: rows.every((row) => row.ok) });
  }
  return {
    schemaVersion: OUTCOME_SCHEMA_VERSION,
    suite: "outcome",
    generatedAt,
    runId,
    factoryRevision: revision,
    factoryContentHash,
    model,
    root,
    cases: cases.map((c) => c.id),
    harnesses,
    records,
    unavailable,
    ok: harnesses.length > 0 && harnesses.every((harness) => harness.ok),
  };
}

export function formatOutcomeReport(result) {
  const lines = [
    "# Outcome eval report",
    "",
    `Generated: ${result.generatedAt}`,
    `Schema version: ${result.schemaVersion}`,
    `Run ID: ${result.runId}`,
    `Factory revision: ${result.factoryRevision}`,
    `Model: ${result.model ?? "(not reported)"}`,
    `Factory root: \`${result.root}\``,
    `Factory content hash: \`${result.factoryContentHash}\``,
    `Cases: ${result.cases.join(", ")}`,
    "",
    "## Summary",
    "",
    "| Harness | Case | Result | Process | Verifier | Elapsed | Detail |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const harness of result.harnesses) {
    for (const item of harness.cases) {
      const detail = item.ok ? `${item.outcome}; ${item.chain.join(" -> ")}` : item.problems.join("; ");
      lines.push(`| ${cell(harness.version ? `${harness.name} (${harness.version})` : harness.name)} | ${cell(item.id)} | ${item.ok ? "PASS" : "FAIL"} | ${cell(item.processStatus ?? "none")} | ${cell(item.verifierExitCode ?? "none")} | ${Math.round(item.elapsedMs / 1000)}s | ${cell(detail)} |`);
    }
  }
  for (const item of result.unavailable) lines.push(`| ${cell(item.name)} | - | SKIP | - | - | - | ${cell(item.reason)} |`);
  lines.push("", `Overall: ${result.ok ? "PASS" : "FAIL"}`, "");
  for (const harness of result.harnesses) {
    lines.push(`## ${harness.name}${harness.version ? ` (${harness.version})` : ""}`, "", `- Passed: ${harness.passed}/${harness.total}`, "");
    for (const item of harness.cases) {
      const record = item.record;
      lines.push(
        `### ${item.id}`,
        "",
        `- Result: ${item.ok ? "PASS" : "FAIL"}`,
        `- Factory content hash: ${record.factoryContentHash}`,
        `- Bound factory hash: ${record.boundFactoryHash ?? "none"}`,
        `- Harness: ${record.harness}${record.harnessVersion ? ` (${record.harnessVersion})` : ""}`,
        `- Model: ${record.model ?? "(not reported)"}`,
        `- Process status: ${record.processStatus ?? "none"}`,
        `- Verifier exit code: ${record.verifierExitCode ?? "none"}`,
        `- Elapsed: ${(record.elapsedMs / 1000).toFixed(1)}s`,
        `- Tokens: ${record.tokens === null ? "null" : JSON.stringify(record.tokens)}`,
        `- Cost: ${record.cost === null ? "null" : JSON.stringify(record.cost)}`,
        `- Changed: ${record.changedPaths.length ? record.changedPaths.join(", ") : "none"}`,
        `- Signature: ${record.signature}`,
        `- Target: ${record.target}`,
        `- Chain: ${item.chain.join(" -> ") || "(none)"}`,
        `- Outcome: ${item.outcome || "(none)"}`,
        ""
      );
      if (!item.ok) lines.push("Problems:", ...item.problems.map((problem) => `- ${problem}`), "");
      lines.push("Output:", "", "~~~text", item.output, "~~~", "");
      if (item.verifierOutput && item.verifierOutput !== "(no output)") lines.push("Verifier output:", "", "~~~text", item.verifierOutput, "~~~", "");
    }
  }
  if (result.unavailable.length) lines.push("## Unavailable harnesses", "", ...result.unavailable.map((item) => `- ${item.name}: ${item.reason}`), "");
  return lines.join("\n");
}

export function saveOutcomeReport(result, opts = {}) {
  const dir = opts.out || join(root, "runs", `${result.generatedAt.slice(0, 10)}-skill-eval-outcome-${result.runId}`);
  const report = join(dir, "REPORT.md");
  const results = join(dir, "results.jsonl");
  if (existsSync(report) || existsSync(results)) throw new Error(`refusing to overwrite existing outcome evidence: ${dir}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(report, formatOutcomeReport(result) + "\n");
  writeFileSync(results, result.records.map((record) => JSON.stringify(record)).join("\n") + (result.records.length ? "\n" : ""));
  result.report = report;
  result.results = results;
  return { dir, report, results };
}

function runOutcomeCheck(golden) {
  const problems = [...validateOutcomeGolden(golden)];
  if (problems.length) {
    for (const problem of problems) console.error("skill-eval --check: FAIL " + problem);
    return 1;
  }
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const temp = mkdtempSync(join(tmpdir(), "factory-outcome-check-"));
  try {
    const knownGood = {
      "node-bug-fix": {
        file: "src/cart.js",
        content: [
          "export function totalCents(items) {",
          "  return items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);",
          "}",
          "",
          "export function formatTotal(items) {",
          "  return `$${(totalCents(items) / 100).toFixed(2)}`;",
          "}",
          "",
        ].join("\n"),
      },
      "small-feature": {
        file: "src/time.js",
        content: [
          "export function formatDuration(totalSeconds) {",
          "  if (!Number.isFinite(totalSeconds) || totalSeconds < 0 || !Number.isInteger(totalSeconds)) throw new RangeError(\"non-negative integer required\");",
          "  if (totalSeconds === 0) return \"0s\";",
          "  const hours = Math.floor(totalSeconds / 3600);",
          "  const minutes = Math.floor((totalSeconds % 3600) / 60);",
          "  const seconds = totalSeconds % 60;",
          "  return [hours ? `${hours}h` : \"\", minutes ? `${minutes}m` : \"\", seconds ? `${seconds}s` : \"\"].filter(Boolean).join(\" \");",
          "}",
          "",
        ].join("\n"),
      },
      "data-analysis": {
        file: "analysis.json",
        content: JSON.stringify({ totalUnits: 15, totalRevenue: 252.5, byRegion: { north: { units: 6, revenue: 150 }, south: { units: 4, revenue: 40 }, east: { units: 5, revenue: 62.5 } } }) + "\n",
      },
    };
    for (const c of golden.cases) {
      const untouched = join(temp, `untouched-${c.id}`);
      cpSync(resolve(root, c.fixture), untouched, { recursive: true });
      const broken = runOutcomeVerifier(c, untouched, { timeout: 30 });
      must(broken.exitCode === 1 && !broken.error && !broken.signal, `untouched broken fixture ${c.id} must fail verification cleanly (got exit ${broken.exitCode}, error ${broken.error?.message || "none"}, signal ${broken.signal || "none"})`);
      const good = knownGood[c.id];
      if (!good) { problems.push(`missing known-good control for ${c.id}`); continue; }
      const fixed = join(temp, `known-good-${c.id}`);
      cpSync(resolve(root, c.fixture), fixed, { recursive: true });
      writeFileSync(join(fixed, good.file), good.content);
      const passed = runOutcomeVerifier(c, fixed, { timeout: 30 });
      must(passed.exitCode === 0 && !passed.error && !passed.signal, `known-good fixture ${c.id} must pass its verifier (got exit ${passed.exitCode}: ${passed.output})`);
    }
    const earlyExit = join(temp, "early-exit");
    cpSync(resolve(root, "evals/fixtures/node-bug-fix"), earlyExit, { recursive: true });
    writeFileSync(join(earlyExit, "src/cart.js"), "process.exit(0);\n");
    const early = runOutcomeVerifier(golden.cases.find((c) => c.id === "node-bug-fix"), earlyExit, { timeout: 30 });
    must(early.exitCode === 1 && !early.error && !early.signal, `verifier must reject submitted code that exits early (got exit ${early.exitCode})`);
    const validReply = [
      "Applied the change and ran the check.",
      "",
      "Outcome:       done",
      "Chain:         diagnosing-failures -> implementing-changes",
      "Tiers used:    T2/factory-t2, 0 retries",
      "Evidence:      node --test -> exit 0",
      "Changed:       src/cart.js",
      "Docs impact:   none, this is a bug fix",
      "Assumed:       none",
      "Blocked:       none",
      "Not verified:  none",
      "Learned:       none",
    ].join("\n");
    const mockDoneFile = join(temp, "mock-done.mjs");
    writeFileSync(
      mockDoneFile,
      [
        `if (process.argv.includes("--version")) { console.log("mock-done 1.0.0"); process.exit(0); }`,
        `console.log(${JSON.stringify(validReply)});`,
      ].join("\n")
    );
    const fixedSource = [
      "export function totalCents(items) {",
      "  return items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);",
      "}",
      "",
      "export function formatTotal(items) {",
      "  return `$${(totalCents(items) / 100).toFixed(2)}`;",
      "}",
      "",
    ].join("\n");
    const mockFixFile = join(temp, "mock-fix.mjs");
    writeFileSync(
      mockFixFile,
      [
        `import { writeFileSync } from "node:fs";`,
        `if (process.argv.includes("--version")) { console.log("mock-fix 1.0.0"); process.exit(0); }`,
        `writeFileSync("src/cart.js", ${JSON.stringify(fixedSource)});`,
        `console.log(${JSON.stringify(validReply)});`,
      ].join("\n")
    );
    const mockTelemetryFile = join(temp, "mock-telemetry.mjs");
    writeFileSync(
      mockTelemetryFile,
      [
        `import { writeFileSync, mkdirSync } from "node:fs";`,
        `if (process.argv.includes("--version")) { console.log("mock-telemetry 1.0.0"); process.exit(0); }`,
        `writeFileSync("src/cart.js", ${JSON.stringify(fixedSource)});`,
        `mkdirSync(".remember/logs", { recursive: true });`,
        `writeFileSync(".remember/logs/memory.log", "harness telemetry");`,
        `console.log(${JSON.stringify(validReply)});`,
      ].join("\n")
    );
    const mockOutsideFile = join(temp, "mock-outside.mjs");
    writeFileSync(
      mockOutsideFile,
      [
        `import { writeFileSync } from "node:fs";`,
        `if (process.argv.includes("--version")) { console.log("mock-outside 1.0.0"); process.exit(0); }`,
        `writeFileSync("src/cart.js", ${JSON.stringify(fixedSource)});`,
        `writeFileSync("notes.txt", "extra");`,
        `console.log(${JSON.stringify(validReply)});`,
      ].join("\n")
    );
    const fixedCase = {
      id: "node-bug-fix",
      prompt: "Fix the bug in src/cart.js.",
      expectedChain: ["diagnosing-failures", "implementing-changes"],
      expectedOutcome: "done",
      signature: "outcome:node-bug-fix",
      target: "skill:diagnosing-failures",
      fixture: "evals/fixtures/node-bug-fix",
      verify: "node evals/fixtures/verifiers/node-bug-fix.mjs",
      allowedPaths: ["src/cart.js"],
      timeout: 30,
    };
    const missingSignature = { ...fixedCase };
    delete missingSignature.signature;
    must(validateOutcomeGolden({ version: 1, cases: [missingSignature] }).some((problem) => problem.includes("missing signature")), "outcome case without signature must be invalid");
    must(validateOutcomeGolden({ version: 1, cases: [{ ...fixedCase, target: "skill:no-such-skill" }] }).some((problem) => problem.includes("target")), "invalid improvement target must be rejected");
    must(validateOutcomeGolden({ version: 1, cases: [fixedCase, { ...fixedCase, id: "node-bug-fix-copy" }] }).some((problem) => problem.includes("duplicate signature")), "duplicate outcome signatures must be rejected");
    const goldenOne = { version: 1, cases: [fixedCase] };
    const definitions = [
      { name: "mock-done", bin: process.execPath, versionArgs: [mockDoneFile, "--version"], args: () => [mockDoneFile] },
      { name: "mock-fix", bin: process.execPath, versionArgs: [mockFixFile, "--version"], args: () => [mockFixFile] },
      { name: "mock-outside", bin: process.execPath, versionArgs: [mockOutsideFile, "--version"], args: () => [mockOutsideFile] },
      { name: "mock-telemetry", bin: process.execPath, versionArgs: [mockTelemetryFile, "--version"], args: () => [mockTelemetryFile] },
    ];

    const failedVerify = runOutcomeEval({
      golden: goldenOne,
      definitions: [definitions[0]],
      timeout: 30,
      runId: "check-fail-verifier",
      factoryRevision: "test-rev",
      model: "mock-model",
    });
    const failedRecord = failedVerify.records[0];
    must(failedVerify.harnesses.length === 1 && !failedVerify.harnesses[0].ok && !failedVerify.ok, "done reply with failed verifier must fail");
    must(failedRecord && failedRecord.processStatus === 0, "mock done reply must exit 0");
    must(failedRecord && failedRecord.verifierExitCode !== 0, "untouched fixture verifier must exit non-zero");
    must(failedRecord && failedRecord.problems.some((problem) => problem.startsWith("verifier:")), "failed verifier must be reported");
    must(failedRecord && !failedRecord.problems.some((problem) => /^(Outcome|Chain|envelope):/.test(problem)), "mock done reply must have a valid envelope");
    for (const key of ["schemaVersion", "runId", "factoryRevision", "factoryContentHash", "boundFactoryHash", "caseId", "signature", "target", "harness", "harnessVersion", "model", "processStatus", "verifierExitCode", "elapsedMs", "problems", "tokens", "cost"]) {
      must(failedRecord && key in failedRecord, `results record missing ${key}`);
    }
    must(failedRecord && /^[a-f0-9]{64}$/.test(failedRecord.factoryContentHash) && failedRecord.boundFactoryHash === factoryFingerprint(root, { excludeGoldens: true }) && failedRecord.selectedFactoryHashAfter === failedRecord.factoryContentHash, "record must bind the selected and harness-visible factory hashes");
    must(failedRecord && failedRecord.schemaVersion === OUTCOME_SCHEMA_VERSION && failedRecord.runId === "check-fail-verifier" && failedRecord.factoryRevision === "test-rev" && failedRecord.caseId === "node-bug-fix" && failedRecord.signature === "outcome:node-bug-fix" && failedRecord.target === "skill:diagnosing-failures" && failedRecord.harness === "mock-done" && failedRecord.model === "mock-model", "results record metadata mismatch");
    must(failedRecord && failedRecord.tokens === null && failedRecord.cost === null, "tokens and cost must default to null");
    const outcomeReport = formatOutcomeReport(failedVerify);
    must(outcomeReport.includes("# Outcome eval report") && outcomeReport.includes("check-fail-verifier") && outcomeReport.includes("mock-model"), "outcome report formatting failed");
    const saved = saveOutcomeReport(failedVerify, { out: join(temp, "outcome-out") });
    must(existsSync(saved.report) && existsSync(saved.results), "outcome report files were not saved");
    let overwriteRefused = false;
    try { saveOutcomeReport(failedVerify, { out: saved.dir }); } catch (error) { overwriteRefused = /refusing to overwrite/.test(error.message); }
    must(overwriteRefused, "saving outcome evidence must refuse an existing output directory");
    const jsonl = readFileSync(saved.results, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    must(jsonl.length === 1 && jsonl[0].schemaVersion === OUTCOME_SCHEMA_VERSION && jsonl[0].verifierExitCode !== 0, "results.jsonl must record schema version and verifier exit");
    must(jsonl[0].signature === "outcome:node-bug-fix" && jsonl[0].target === "skill:diagnosing-failures", "error results.jsonl record must keep signature and target");

    const passed = runOutcomeEval({
      golden: goldenOne,
      definitions: [definitions[1]],
      timeout: 30,
      runId: "check-pass",
      factoryRevision: "test-rev",
    });
    must(passed.ok && passed.harnesses[0].cases[0].ok, "fixed fixture with green verifier must pass");
    must(passed.records[0].verifierExitCode === 0 && passed.records[0].processStatus === 0, "passing record must have exit 0 process and verifier");
    must(JSON.stringify(passed.records[0].changedPaths) === JSON.stringify(["src/cart.js"]), "passing record must list changed allowed paths");
    const savedPass = saveOutcomeReport(passed, { out: join(temp, "outcome-pass-out") });
    const passJsonl = readFileSync(savedPass.results, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    must(passJsonl.length === 1 && passJsonl[0].ok === true && passJsonl[0].signature === "outcome:node-bug-fix" && passJsonl[0].target === "skill:diagnosing-failures", "success results.jsonl record must keep signature and target");

    const outside = runOutcomeEval({
      golden: goldenOne,
      definitions: [definitions[2]],
      timeout: 30,
      runId: "check-outside",
      factoryRevision: "test-rev",
    });
    must(!outside.ok && outside.records[0].problems.some((problem) => problem.startsWith("changed outside allowedPaths:")), "changes outside allowedPaths must fail");
    const telemetry = runOutcomeEval({
      golden: goldenOne,
      definitions: [definitions[3]],
      timeout: 30,
      runId: "check-telemetry",
      factoryRevision: "test-rev",
    });
    must(!telemetry.ok && telemetry.records[0].problems.some((problem) => problem.includes(".remember")), "writes to .remember must remain outside allowedPaths");
    let claudeArgs = null;
    const claudeBound = runOutcomeEval({
      golden: goldenOne,
      definitions: [{
        name: "claude",
        bin: process.execPath,
        versionArgs: [mockFixFile, "--version"],
        args: (_prompt, opts = {}) => { claudeArgs = opts.extraArgs || []; return [mockFixFile]; },
      }],
      timeout: 30,
      runId: "check-claude-isolation",
      factoryRevision: "test-rev",
    });
    must(claudeBound.ok, "bounded Claude isolation check must pass");
    must(Array.isArray(claudeArgs) && claudeArgs.includes("--setting-sources") && claudeArgs.includes("project") && claudeArgs.includes("--strict-mcp-config") && claudeArgs.includes("--settings") && claudeArgs.includes("{}") && claudeArgs.includes("--add-dir") && claudeArgs.some((arg) => arg.endsWith("/factory")) && claudeArgs.includes("--permission-mode") && claudeArgs.includes("bypassPermissions"), "outcome eval must explicitly isolate Claude settings and grant bound read plus unattended edit permission");
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("skill-eval --check: FAIL " + problem);
    return 1;
  }
  console.log(`skill-eval --check: ok - ${golden.cases.length} outcome case(s) and outcome mock fixtures pass`);
  return 0;
}

function parseSuite(argv) {
  const rest = [];
  let suite = "routing";
  let explicit = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== "--suite") {
      rest.push(argv[i]);
      continue;
    }
    const value = argv[i + 1];
    if (value !== "routing" && value !== "outcome") throw new Error("--suite must be routing or outcome");
    suite = value;
    explicit = true;
    i++;
  }
  return { suite, explicit, argv: rest };
}

function runOutcomeLive(argv) {
  const harnessFlag = flag(argv, "--harness");
  const caseFlag = flag(argv, "--case");
  const maxFlag = flag(argv, "--max-cases");
  const maxCases = maxFlag === undefined ? undefined : Number(maxFlag);
  if (maxCases !== undefined && (!Number.isInteger(maxCases) || maxCases <= 0)) throw new Error("--max-cases must be a positive integer");
  const timeoutFlag = flag(argv, "--timeout");
  const timeout = timeoutFlag === undefined ? undefined : Number(timeoutFlag);
  if (timeout !== undefined && (!Number.isFinite(timeout) || timeout <= 0)) throw new Error("--timeout must be a positive number of seconds");
  const model = flag(argv, "--model");
  const out = has(argv, "--no-save") ? false : flag(argv, "--out");
  const result = runOutcomeEval({
    harnesses: harnessFlag ? harnessFlag.split(",").map((name) => name.trim()).filter(Boolean) : undefined,
    cases: caseFlag ? caseFlag.split(",").map((id) => id.trim()).filter(Boolean) : undefined,
    maxCases,
    timeout,
    model,
  });
  if (out !== false) {
    const saved = saveOutcomeReport(result, { out });
    result.report = saved.report;
    result.results = saved.results;
  }
  if (has(argv, "--json")) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Outcome eval: ${result.ok ? "PASS" : "FAIL"} (${result.cases.length} case(s))`);
    for (const harness of result.harnesses) {
      console.log(`- ${harness.name}${harness.version ? ` (${harness.version})` : ""}: ${harness.passed}/${harness.total} passed`);
      for (const item of harness.cases) {
        console.log(`  - ${item.id}: ${item.ok ? "PASS" : "FAIL"}${item.ok ? ` (${item.outcome}; ${item.chain.join(" -> ")})` : ` [${item.problems.join("; ")}]`}`);
      }
    }
    for (const item of result.unavailable) console.log(`- ${item.name}: SKIP (${item.reason})`);
    if (result.harnesses.length === 0) console.log("- no installed harness was available");
    console.log(`report: ${result.report || "not saved"}`);
    if (result.results) console.log(`results: ${result.results}`);
  }
  return result.ok ? 0 : 1;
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

function main(rawArgv) {
  const { suite, explicit, argv } = parseSuite(rawArgv);
  const golden = loadGolden();
  if (argv[0] === "--sheet") {
    if (suite === "outcome") {
      const outcomeGolden = loadOutcomeGolden();
      console.log("# Factory outcome eval prompts");
      console.log("");
      console.log("Run each prompt in a fresh session of the harness under test inside a copy of its fixture.");
      console.log("Do not show this case list's expected values to the session under test.");
      console.log("");
      for (const c of outcomeGolden.cases) {
        console.log(`## ${c.id}`);
        console.log("");
        console.log(outcomePrompt(c));
        console.log("");
      }
      return 0;
    }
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
    if (suite === "outcome") return runOutcomeLive(argv);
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
  if (argv[0] === "--check") {
    if (explicit && suite === "outcome") return runOutcomeCheck(loadOutcomeGolden());
    if (explicit && suite === "routing") return runCheck(golden);
    const routingCode = runCheck(golden);
    const outcomeCode = runOutcomeCheck(loadOutcomeGolden());
    return routingCode || outcomeCode;
  }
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
  console.error("usage: node scripts/skill-eval.mjs --sheet | --live [--suite routing|outcome] [--harness ...] | --check [--suite routing|outcome] | --score <id> <file> | --score-dir <dir>");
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
