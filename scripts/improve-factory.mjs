#!/usr/bin/env node
// SIZE_OK: one governed candidate CLI plus its deterministic --check fixtures; split only at a separately reusable policy boundary.
// Governed improvement-candidate engine for the factory.
//
//   node scripts/improve-factory.mjs --help
//   node scripts/improve-factory.mjs --check
//   node scripts/improve-factory.mjs candidates --results <results.jsonl> [--json]
//   node scripts/improve-factory.mjs verify --results <results.jsonl> --candidate <id>
//        --edit <path>=<file> [--edit ...] [--holdouts id,id] [--case id]
//        [--harness name] [--timeout SECONDS] [--out DIR] [--json]
//
// A candidate is never committed, pushed, installed, promoted or landed. The
// status "verified" means its gates passed; it does not mean a person approved it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { HARNESSES, detectHarnesses, runPrompt, scoreReply } from "./harness-smoke.mjs";
import { SKIP_COPY, allFlags, boundProject, casePrompt, clip, copyTree, dirSnapshot, factoryFingerprint, flag, has, harnessRunOptions, loadGolden as readGolden } from "./eval-support.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = process.env.FACTORY_ROOT ? path.resolve(process.env.FACTORY_ROOT) : path.resolve(HERE, "..");
const ROUTE_TABLE = "skills/triaging-requests/references/route-table.md";
const TIERS_FILE = "scripts/tiers.json";
const SKIP_SNAPSHOT = new Set([...SKIP_COPY, ".omo", ".remember", ".DS_Store"]);
const GATE_NAMES = ["failingCase", "holdouts", "routingSuite", "staticChecks", "coldRun"];
const GATE_LABELS = {
  failingCase: "previously failing case",
  holdouts: "related untouched holdouts",
  routingSuite: "complete routing suite",
  staticChecks: "static checks",
  coldRun: "cold fresh-agent run",
};
const STATIC_CHECKS = [
  { name: "check-report", args: ["scripts/check-report.mjs", "--check"] },
  { name: "check-skills", args: ["scripts/check-skills.mjs"] },
  { name: "agents", args: ["scripts/agents.mjs", "--check"] },
  { name: "skill-eval", args: ["scripts/skill-eval.mjs", "--check"] },
];
const HELP = `Governed improvement-candidate engine.

Usage:
  node scripts/improve-factory.mjs --help
  node scripts/improve-factory.mjs --check
  node scripts/improve-factory.mjs candidates --results <results.jsonl> [--json]
  node scripts/improve-factory.mjs verify --results <results.jsonl> --candidate <id>
       --edit <path>=<file> [--edit ...] [--holdouts id,id] [--case id]
       [--suite routing|outcome] [--harness name] [--timeout SECONDS]
       [--out DIR] [--json]

Statuses:
  proposed  a patch exists, but at least one required gate did not run
  verified  every applicable gate passed; this is not approval
  rejected  a forbidden edit or a failed gate

No command commits, pushes, installs, promotes or lands a candidate. A person
must approve any verified candidate before it leaves this report.

results.jsonl records (one JSON object per line):
  required: runId, signature, and ok:false (or outcome "failed" | "blocked" |
            "rejected"); failing records also carry one target.
  optional: caseId (golden eval case that failed), target (see below),
            gapId (must match a proven line in knowledge/gaps.md; a record's
            own provenGap or gapStatus field is not evidence).
  A failure signature becomes a candidate only when two distinct run IDs share
  it, or when its gapId matches an independently recorded proven gap.

Targets (exactly one per candidate):
  skill:<name> | skills/<name>         one skill directory
  route-table                          skills/triaging-requests/references/route-table.md
  tiers | scripts/tiers.json           scripts/tiers.json

Editable paths:
  Only files inside the target. Eval cases (evals/), CI (.github/), and all
  scripts except scripts/tiers.json (verifiers, runners, guards) are forbidden.

Gates:
  previously failing case, related untouched holdouts, complete routing suite,
  static checks (check-report, check-skills, agents --check, skill-eval --check),
  and a cold fresh-agent run when the target is a skill. The failing case and
  default holdouts may come from evals/routing-golden.json or the outcome suite
  in evals/outcome-golden.json; outcome cases rerun through the existing
  scripts/skill-eval.mjs --live --suite outcome evaluator and retain its
  verifier exit code, output and changed paths. Routing and cold gates reuse
  runPrompt from scripts/harness-smoke.mjs. Without an available harness their
  metrics stay null and the candidate stays proposed.

verify edits are supplied as --edit <repo-relative-path>=<file-with-replacement>.
Artifacts (REPORT.md and candidate.patch) are written under --out, default
runs/<date>-improve-<candidate-id>/.
`;


function normalizeRel(file) {
  const raw = String(file ?? "").trim().replace(/\\/g, "/");
  if (!raw || raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) return "";
  const rel = path.posix.normalize(raw.replace(/^\.\//, ""));
  if (rel === "." || rel === ".." || rel.startsWith("../")) return "";
  return rel;
}

export function resolveTarget(raw, root = REPO_ROOT) {
  if (typeof raw !== "string") return null;
  const value = raw.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (!value) return null;
  if (value === "route-table" || value === ROUTE_TABLE) {
    if (!fs.existsSync(path.join(root, ROUTE_TABLE))) return null;
    return { kind: "route-table", id: "route-table", path: ROUTE_TABLE };
  }
  if (value === "tiers" || value === TIERS_FILE) {
    if (!fs.existsSync(path.join(root, TIERS_FILE))) return null;
    return { kind: "tiers", id: "tiers", path: TIERS_FILE };
  }
  const match = value.match(/^(?:skill:)?skills\/([a-z0-9-]+)$/) || value.match(/^skill:([a-z0-9-]+)$/);
  if (!match) return null;
  const name = match[1];
  if (!fs.existsSync(path.join(root, "skills", name, "SKILL.md"))) return null;
  return { kind: "skill", id: name, path: `skills/${name}` };
}

function targetLabel(target) {
  return target ? `${target.kind}:${target.path}` : "none";
}

export function forbiddenReason(file) {
  const rel = normalizeRel(file);
  if (!rel) return "invalid path";
  if (rel === "evals" || rel.startsWith("evals/")) return "eval cases are read-only";
  if (rel === ".github" || rel.startsWith(".github/")) return "CI is read-only";
  if (rel === "scripts" || rel.startsWith("scripts/")) {
    return rel === TIERS_FILE ? "" : "scripts (verifiers, runners, guards) are read-only";
  }
  return "";
}

function allowedEditPath(target, rel) {
  if (!rel) return false;
  if (target.kind === "skill") return rel === target.path || rel.startsWith(target.path + "/");
  return rel === target.path;
}

function normalizeEdits(editsInput) {
  if (Array.isArray(editsInput)) {
    return editsInput.map((entry) => ({ file: entry?.file, content: entry?.content }));
  }
  if (editsInput && typeof editsInput === "object") {
    return Object.entries(editsInput).map(([file, content]) => ({ file, content }));
  }
  return [];
}

export function validateEdits(target, editsInput) {
  const problems = [];
  const edits = [];
  for (const entry of normalizeEdits(editsInput)) {
    const rel = normalizeRel(entry.file);
    if (!rel) {
      problems.push(`${String(entry.file ?? "")}: invalid path`);
      continue;
    }
    const forbidden = forbiddenReason(rel);
    if (forbidden) {
      problems.push(`${rel}: forbidden edit (${forbidden})`);
      continue;
    }
    if (!allowedEditPath(target, rel)) {
      problems.push(`${rel}: outside target ${target.kind} ${target.path}`);
      continue;
    }
    if (typeof entry.content !== "string") {
      problems.push(`${rel}: replacement content must be a string`);
      continue;
    }
    edits.push({ file: rel, content: entry.content });
  }
  if (!edits.length && !problems.length) problems.push("no edits supplied");
  edits.sort((a, b) => a.file.localeCompare(b.file));
  return { ok: problems.length === 0, problems, edits };
}

function resolveResultsFile(file) {
  const resolved = path.resolve(file);
  if (!fs.existsSync(resolved)) throw new Error(`results file not found: ${file}`);
  return fs.statSync(resolved).isDirectory() ? path.join(resolved, "results.jsonl") : resolved;
}

export function loadResults(file) {
  const resolved = resolveResultsFile(file);
  const records = [];
  const problems = [];
  fs.readFileSync(resolved, "utf8")
    .split(/\r?\n/)
    .forEach((line, index) => {
      if (!line.trim()) return;
      try {
        const record = JSON.parse(line);
        if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("record must be a JSON object");
        records.push({ ...record, _line: index + 1 });
      } catch (error) {
        problems.push(`line ${index + 1}: ${error.message}`);
      }
    });
  if (problems.length) throw new Error(`${resolved}: ${problems.join("; ")}`);
  return records;
}

function isFailure(record) {
  if (!record || typeof record !== "object") return false;
  if (typeof record.ok === "boolean") return !record.ok;
  if (typeof record.passed === "boolean") return !record.passed;
  if (typeof record.outcome === "string") return ["blocked", "failed", "rejected"].includes(record.outcome);
  return false;
}

function readProvenGapIds(root) {
  const file = path.join(root, "knowledge", "gaps.md");
  if (!fs.existsSync(file)) return new Set();
  const ids = new Set();
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^(G-\d+)\s*\|/);
    if (!match) continue;
    const cells = line.split("|").map((cell) => cell.trim());
    const status = cells[cells.length - 1] || "";
    if (/^(?:proven|skill written:)/i.test(status)) ids.add(match[1]);
  }
  return ids;
}

function isProvenGap(record, provenIds) {
  return typeof record.gapId === "string" && provenIds.has(record.gapId);
}

export function groupCandidates(records, opts = {}) {
  const root = opts.root || REPO_ROOT;
  const provenIds = opts.provenGapIds || readProvenGapIds(root);
  const groups = new Map();
  const skipped = [];
  for (const record of records) {
    if (!isFailure(record)) {
      skipped.push({ line: record._line ?? null, runId: record.runId ?? null, signature: record.signature ?? null, reason: "not a failure" });
      continue;
    }
    const signature = typeof record.signature === "string" ? record.signature.trim() : "";
    if (!signature) {
      skipped.push({ line: record._line ?? null, runId: record.runId ?? null, signature: null, reason: "missing signature" });
      continue;
    }
    const runId = typeof record.runId === "string" ? record.runId.trim() : "";
    if (!runId) {
      skipped.push({ line: record._line ?? null, runId: null, signature, reason: "missing runId" });
      continue;
    }
    let group = groups.get(signature);
    if (!group) {
      group = { signature, runIds: new Set(), caseIds: new Set(), targets: new Set(), provenGap: false, records: 0 };
      groups.set(signature, group);
    }
    group.runIds.add(runId);
    group.records++;
    if (record.caseId) group.caseIds.add(String(record.caseId));
    if (typeof record.target === "string" && record.target.trim()) group.targets.add(record.target.trim());
    if (isProvenGap(record, provenIds)) group.provenGap = true;
  }

  const candidates = [];
  const skippedGroups = [];
  for (const group of groups.values()) {
    const runIds = [...group.runIds].sort();
    const caseIds = [...group.caseIds].sort();
    const accepted = runIds.length >= 2 || group.provenGap;
    const resolved = [...group.targets].map((raw) => ({ raw, target: resolveTarget(raw, root) }));
    const unresolved = resolved.filter((item) => !item.target);
    const uniqueTargets = new Map();
    for (const item of resolved) {
      if (item.target) uniqueTargets.set(`${item.target.kind}:${item.target.path}`, item.target);
    }
    const targets = [...uniqueTargets.values()];
    let target = null;
    let targetIssue = "";
    if (unresolved.length) targetIssue = `unknown target: ${unresolved.map((item) => item.raw).join(", ")}`;
    else if (targets.length === 0) targetIssue = "missing target";
    else if (targets.length > 1) targetIssue = `multiple targets: ${targets.map((item) => item.path).join(", ")}`;
    else target = targets[0];

    const candidate = {
      id: "cand-" + crypto.createHash("sha256").update(group.signature).digest("hex").slice(0, 8),
      signature: group.signature,
      runIds,
      caseIds,
      provenGap: group.provenGap,
      evidenceCount: group.records,
      target,
      targetRaw: resolved.length === 1 ? resolved[0].raw : null,
    };
    if (accepted && target) {
      candidates.push({
        ...candidate,
        reason: group.provenGap && runIds.length < 2 ? "proven gap" : "repeated failure across distinct run IDs",
      });
    } else {
      const reasons = [];
      if (!accepted) reasons.push("needs a second distinct run ID or a proven gap");
      if (targetIssue) reasons.push(targetIssue);
      skippedGroups.push({ ...candidate, reason: reasons.join("; ") });
    }
  }
  candidates.sort((a, b) => a.signature.localeCompare(b.signature));
  skippedGroups.sort((a, b) => a.signature.localeCompare(b.signature));
  return { candidates, skippedGroups, skipped };
}


function applyEdits(copyRoot, edits) {
  for (const { file, content } of edits) {
    const dest = path.join(copyRoot, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
  }
}

function buildPatch(root, copyRoot, edits) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-improve-patch-"));
  try {
    for (const { file } of edits) {
      const before = path.join(root, file);
      const after = path.join(copyRoot, file);
      if (fs.existsSync(before)) {
        const dest = path.join(temp, "a", file);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(before, dest);
      }
      if (fs.existsSync(after)) {
        const dest = path.join(temp, "b", file);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(after, dest);
      }
    }
    const run = spawnSync("git", ["diff", "--no-index", "--no-color", "--no-prefix", "--", "a", "b"], {
      cwd: temp,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (run.error) throw new Error(`git diff failed: ${run.error.code || run.error.message}`);
    if (run.status !== 0 && run.status !== 1) throw new Error(`git diff failed: exit ${run.status}: ${clip(run.stderr, 500)}`);
    return run.stdout || "";
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

export function runStaticChecks(copyRoot, opts = {}) {
  const checks = STATIC_CHECKS.map(({ name, args }) => {
    const run = spawnSync(process.execPath, args, {
      cwd: copyRoot,
      encoding: "utf8",
      timeout: opts.timeoutMs ?? 120000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, FACTORY_ROOT: copyRoot },
    });
    const ok = run.status === 0 && !run.error;
    return {
      name,
      ok,
      status: run.status,
      signal: run.signal || null,
      output: clip([run.stdout || "", run.stderr || ""].filter(Boolean).join("\n"), 2000),
    };
  });
  const passed = checks.filter((check) => check.ok).length;
  return { ok: checks.every((check) => check.ok), passed, total: checks.length, checks };
}

function loadOutcomeGolden(root) {
  const file = path.join(root, "evals", "outcome-golden.json");
  if (!fs.existsSync(file)) return null;
  const golden = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!golden || !Array.isArray(golden.cases)) throw new Error("evals/outcome-golden.json has no cases array");
  return golden;
}

function outcomeRunnerSupport(root) {
  const file = path.join(root, "scripts", "skill-eval.mjs");
  if (!fs.existsSync(file)) return { ok: false, reason: "scripts/skill-eval.mjs is missing" };
  const source = fs.readFileSync(file, "utf8");
  if (!source.includes("runOutcomeEval") || !source.includes("--suite")) {
    return { ok: false, reason: "scripts/skill-eval.mjs has no outcome evaluator (--suite outcome)" };
  }
  return { ok: true, file };
}

function selectHarness(opts) {
  const definitions = opts.definitions || HARNESSES;
  const selected = opts.harness ? definitions.filter((def) => def.name === opts.harness) : definitions;
  if (opts.harness && !selected.length) {
    throw new Error(`unknown harness "${opts.harness}" (definitions: ${definitions.map((def) => def.name).join(", ")})`);
  }
  const detected = detectHarnesses(selected);
  const available = detected.find((def) => def.available);
  if (available) return { available: true, def: available };
  return {
    available: false,
    reason: `harness unavailable: ${detected.map((def) => `${def.name} (${def.reason || "not found"})`).join("; ") || "none"}`,
  };
}

function scoreCaseRun(def, testCase, evalRoot, opts = {}) {
  const bound = boundProject(evalRoot, "factory-improve-case-");
  let run;
  try {
    run = runPrompt(def, casePrompt(testCase), harnessRunOptions(def, bound.project, bound.binding, { timeout: opts.timeout || 180, env: opts.env }));
    const score = scoreReply(run.stdout, {
      root: evalRoot,
      expectedChain: testCase.expectedChain,
      expectedOutcome: testCase.expectedOutcome,
    });
    const problems = [];
    if (factoryFingerprint(bound.binding.boundRoot) !== bound.binding.hash) problems.push("bound candidate content changed during the run");
    if (opts.selectedHash && factoryFingerprint(evalRoot) !== opts.selectedHash) problems.push("candidate content changed during the run");
    if (run.error) problems.push(`process: ${run.error.code || run.error.message}`);
    if (run.status !== 0) problems.push(`exit ${run.status}${run.signal ? ` (${run.signal})` : ""}`);
    problems.push(...score.problems);
    return {
      id: testCase.id,
      ok: problems.length === 0,
      problems,
      status: run.status,
      signal: run.signal || null,
      chain: score.chain,
      outcome: score.outcome,
      output: clip(run.output, 2000),
    };
  } finally {
    fs.rmSync(bound.temp, { recursive: true, force: true });
  }
}

function defaultHoldoutIds(routingGolden, outcomeGolden, target, failingSuite, failingCaseId) {
  const source = failingSuite === "outcome" ? outcomeGolden?.cases || [] : routingGolden.cases;
  if (target.kind === "skill") {
    return source
      .filter((testCase) => testCase.id !== failingCaseId && testCase.expectedChain.includes(target.id))
      .map((testCase) => testCase.id)
      .sort();
  }
  if (target.kind === "route-table") {
    return source.filter((testCase) => testCase.id !== failingCaseId).map((testCase) => testCase.id).sort();
  }
  return [];
}

function runRoutingCases(copyRoot, golden, def, opts = {}) {
  const results = new Map();
  const selectedHash = factoryFingerprint(copyRoot);
  for (const testCase of golden.cases) {
    results.set(testCase.id, scoreCaseRun(def, testCase, copyRoot, { timeout: opts.timeout, env: opts.env, selectedHash }));
  }
  return results;
}

function summarizeRoutingCase(row) {
  return {
    suite: "routing",
    caseId: row.id,
    passed: row.ok,
    problems: [...row.problems],
    chain: row.chain,
    outcome: row.outcome,
    processStatus: row.status ?? null,
  };
}

function summarizeOutcomeCase(row) {
  return {
    suite: "outcome",
    caseId: row.id,
    passed: row.ok,
    problems: [...(row.problems || [])],
    chain: row.chain || [],
    outcome: row.outcome || "",
    harness: row.harness || null,
    processStatus: row.processStatus ?? null,
    verifierExitCode: row.verifierExitCode ?? null,
    verifierOutput: clip(row.verifierOutput || "", 2000),
    changedPaths: row.changedPaths || [],
    elapsedMs: row.elapsedMs ?? null,
  };
}

function outcomeProblemDetail(summary, outputMax = 500) {
  const problems = summary.problems.filter((problem) => !problem.startsWith("verifier output:"));
  const output = summary.verifierOutput ? `; verifier output: ${clip(summary.verifierOutput, outputMax)}` : "";
  return `${problems.join("; ")}${output}`;
}

function runOutcomeCases(root, caseIds, harnessName, opts = {}) {
  const ids = [...new Set(caseIds.map(String))].sort();
  const support = outcomeRunnerSupport(root);
  if (!support.ok) return { ran: false, reason: support.reason };
  if (!HARNESSES.some((def) => def.name === harnessName)) {
    return { ran: false, reason: `outcome evaluator CLI does not accept custom harness "${harnessName}"` };
  }
  const timeoutSeconds = opts.timeout || 180;
  const args = [
    support.file,
    "--live",
    "--suite",
    "outcome",
    "--case",
    ids.join(","),
    "--harness",
    harnessName,
    "--no-save",
    "--timeout",
    String(timeoutSeconds),
    "--json",
  ];
  const run = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    timeout: Math.max(120000, timeoutSeconds * 1000 * (ids.length + 2)),
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, FACTORY_ROOT: root, ...(opts.env || {}) },
  });
  let parsed = null;
  try {
    parsed = JSON.parse((run.stdout || "").trim());
  } catch {
    parsed = null;
  }
  if (!parsed || parsed.suite !== "outcome" || !Array.isArray(parsed.harnesses)) {
    const detail = run.error ? run.error.message : [run.stderr || "", run.stdout || ""].filter(Boolean).join(" ");
    return { ran: false, reason: `outcome evaluator failed (exit ${run.status}): ${clip(detail || "no output", 400)}` };
  }
  const rows = new Map();
  for (const harness of parsed.harnesses) {
    for (const row of harness.cases || []) {
      rows.set(row.id, { ...row, harness: row.record?.harness || harness.name || harnessName });
    }
  }
  for (const id of ids) {
    if (!rows.has(id)) {
      rows.set(id, {
        id,
        ok: false,
        problems: [`outcome evaluator returned no result for case ${id}`],
        chain: [],
        outcome: "",
        processStatus: null,
        verifierExitCode: null,
        verifierOutput: "",
        changedPaths: [],
        harness: harnessName,
      });
    }
  }
  return { ran: true, rows, harness: harnessName };
}

function withColdCopy(copyRoot, run) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-improve-cold-"));
  try {
    const coldRoot = path.join(temp, "project");
    copyTree(copyRoot, coldRoot);
    return run(coldRoot);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function runColdRoutingGate(copyRoot, golden, failingCaseId, def, opts) {
  const testCase = golden.cases.find((item) => item.id === failingCaseId);
  return withColdCopy(copyRoot, (coldRoot) =>
    scoreCaseRun(def, testCase, coldRoot, { timeout: opts.timeout, env: opts.env, selectedHash: factoryFingerprint(coldRoot) })
  );
}

function runColdOutcomeGate(copyRoot, failingCaseId, harnessName, opts = {}) {
  return withColdCopy(copyRoot, (coldRoot) => runOutcomeCases(coldRoot, [failingCaseId], harnessName, opts));
}

function emptyMetrics() {
  return { failingCase: null, holdouts: null, routingSuite: null, staticChecks: null, coldRun: null };
}

function emptyGates() {
  return { failingCase: "not-run", holdouts: "not-run", routingSuite: "not-run", staticChecks: "not-run", coldRun: "not-run" };
}

function baseResult(candidate) {
  return {
    candidateId: candidate.id,
    signature: candidate.signature,
    runIds: candidate.runIds,
    caseIds: candidate.caseIds,
    target: candidate.target || null,
    suite: null,
    status: "proposed",
    approval: "not granted",
    landing: "none",
    failingCase: null,
    holdouts: [],
    edits: [],
    problems: [],
    notes: [],
    gates: emptyGates(),
    metrics: emptyMetrics(),
    patch: "",
    patchPath: null,
    reportPath: null,
    report: "",
  };
}

function buildEvidenceReport(result) {
  const holdoutCases = result.metrics.holdouts?.cases || [];
  const holdoutsLine = holdoutCases.length
    ? holdoutCases
        .map((item) => {
          const detail = item.passed
            ? "pass"
            : `fail${item.suite === "outcome" ? `, verifier exit ${item.verifierExitCode ?? "none"}` : ""}`;
          return `${item.caseId} (${item.suite}; ${detail})`;
        })
        .join(", ")
    : result.holdouts.length
      ? result.holdouts.join(", ")
      : "none";
  const lines = [
    "# Improvement candidate evidence",
    "",
    `Candidate:     ${result.candidateId}`,
    `Status:        ${result.status}`,
    `Suite:         ${result.suite || "unresolved"}`,
    "Approval:      not granted (verified is not approval)",
    "Landing:       none (no commit, push, install, promotion or landing performed)",
    `Signature:     ${result.signature}`,
    `Target:        ${result.target ? `${result.target.kind} (${result.target.path})` : "unresolved"}`,
    `Evidence runs: ${result.runIds.join(", ") || "none"}`,
    `Failing case:  ${result.failingCase ? `${result.failingCase} (${result.suite || "unresolved"})` : "unresolved"}`,
    `Holdouts:      ${holdoutsLine}`,
    `Edits:         ${result.edits.length ? result.edits.map((edit) => edit.file).join(", ") : "none"}`,
    `Patch:         ${result.patchPath || (result.patch ? "generated" : "none")}`,
    "",
    "## Gates",
    "",
    "| Gate | Status |",
    "| --- | --- |",
    ...GATE_NAMES.map((name) => `| ${GATE_LABELS[name]} | ${result.gates[name]} |`),
    "",
    "## Metrics",
    "",
    "```json",
    JSON.stringify(result.metrics, null, 2),
    "```",
    "",
    "## Problems",
    "",
    ...(result.problems.length ? result.problems.map((problem) => `- ${problem}`) : ["- none"]),
  ];
  if (result.notes.length) lines.push("", "## Notes", "", ...result.notes.map((note) => `- ${note}`));
  return lines.join("\n");
}

function finalize(result, opts) {
  if (opts.out) {
    const patchPath = path.join(opts.out, "candidate.patch");
    const reportPath = path.join(opts.out, "REPORT.md");
    if (fs.existsSync(reportPath) || fs.existsSync(patchPath)) {
      throw new Error(`refusing to overwrite existing improvement evidence: ${opts.out}`);
    }
    fs.mkdirSync(opts.out, { recursive: true });
    if (result.patch) {
      result.patchPath = patchPath;
      fs.writeFileSync(result.patchPath, result.patch);
    }
    result.reportPath = reportPath;
  }
  result.report = buildEvidenceReport(result);
  if (result.reportPath) fs.writeFileSync(result.reportPath, result.report + "\n");
  return result;
}

export function verifyCandidate(candidate, editsInput, opts = {}) {
  const root = opts.root || REPO_ROOT;
  const result = baseResult(candidate);
  const target = candidate.target || resolveTarget(candidate.targetRaw || "", root);
  if (!target) {
    result.problems.push("candidate has no valid target (skill directory, route-table or scripts/tiers.json)");
    result.status = "rejected";
    return finalize(result, opts);
  }
  result.target = target;

  const validation = validateEdits(target, editsInput, root);
  if (!validation.ok) {
    result.problems.push(...validation.problems);
    result.status = "rejected";
    return finalize(result, opts);
  }
  result.edits = validation.edits.map((edit) => ({ file: edit.file, bytes: Buffer.byteLength(edit.content) }));

  const routingGolden = readGolden(root, "routing");
  const outcomeGolden = loadOutcomeGolden(root);
  if (opts.suite !== undefined && !["routing", "outcome"].includes(opts.suite)) {
    result.problems.push(`unknown eval suite "${opts.suite}" (expected routing or outcome)`);
    result.status = "rejected";
    return finalize(result, opts);
  }
  const routingIds = new Set(routingGolden.cases.map((testCase) => testCase.id));
  const outcomeIds = new Set((outcomeGolden?.cases || []).map((testCase) => testCase.id));
  const suiteForCase = (id, preferred) => {
    const inRouting = routingIds.has(id);
    const inOutcome = outcomeIds.has(id);
    if (preferred === "routing" && inRouting) return "routing";
    if (preferred === "outcome" && inOutcome) return "outcome";
    if (inRouting) return "routing";
    if (inOutcome) return "outcome";
    return null;
  };

  const caseId = opts.caseId || (candidate.caseIds && candidate.caseIds.length === 1 ? candidate.caseIds[0] : "");
  if (!caseId) {
    result.problems.push("candidate does not name exactly one failing case; pass --case <case-id>");
    result.status = "rejected";
    return finalize(result, opts);
  }
  const failingSuite = suiteForCase(caseId, opts.suite);
  if (!failingSuite) {
    result.problems.push(`failing case "${caseId}" is not in evals/routing-golden.json or evals/outcome-golden.json`);
    result.status = "rejected";
    return finalize(result, opts);
  }
  result.failingCase = caseId;
  result.suite = failingSuite;

  let holdoutIds =
    opts.holdouts !== undefined
      ? opts.holdouts.slice()
      : defaultHoldoutIds(routingGolden, outcomeGolden, target, failingSuite, caseId);
  holdoutIds = [...new Set(holdoutIds.map((id) => String(id).trim()).filter(Boolean))].filter((id) => id !== caseId).sort();
  const resolvedHoldouts = [];
  for (const id of holdoutIds) {
    const suite = suiteForCase(id);
    if (!suite) throw new Error(`unknown holdout case: ${id}`);
    resolvedHoldouts.push({ id, suite });
  }
  result.holdouts = holdoutIds;
  if (!resolvedHoldouts.length) result.gates.holdouts = "not-applicable";
  if (target.kind !== "skill") result.gates.coldRun = "not-applicable";

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-improve-"));
  try {
    const copyRoot = path.join(temp, "project");
    copyTree(root, copyRoot);
    applyEdits(copyRoot, validation.edits);
    result.patch = buildPatch(root, copyRoot, validation.edits);

    const statics = runStaticChecks(copyRoot, { timeoutMs: opts.staticTimeoutMs });
    result.metrics.staticChecks = {
      ok: statics.ok,
      passed: statics.passed,
      total: statics.total,
      failed: statics.checks.filter((check) => !check.ok).map((check) => check.name),
      output: statics.checks
        .filter((check) => !check.ok)
        .map((check) => `${check.name}: ${clip(check.output, 400)}`)
        .join("\n"),
    };
    result.gates.staticChecks = statics.ok ? "passed" : "failed";
    for (const check of statics.checks.filter((item) => !item.ok)) {
      result.problems.push(`static check ${check.name} failed: ${clip(check.output, 400)}`);
    }

    const harness = selectHarness(opts);
    if (!harness.available) {
      result.notes.push(`harness gates not run: ${harness.reason}`);
    } else {
      const routingRows = runRoutingCases(copyRoot, routingGolden, harness.def, { timeout: opts.timeout, env: opts.env });
      const failedRouting = [...routingRows.values()].filter((item) => !item.ok).map((item) => item.id);
      result.metrics.routingSuite = {
        suite: "routing",
        passed: routingGolden.cases.length - failedRouting.length,
        total: routingGolden.cases.length,
        failed: failedRouting,
      };
      result.gates.routingSuite = failedRouting.length ? "failed" : "passed";
      if (failedRouting.length) {
        result.problems.push(`complete routing suite failed: ${failedRouting.join(", ")}`);
      }

      const neededOutcomeIds = new Set();
      if (failingSuite === "outcome") neededOutcomeIds.add(caseId);
      for (const holdout of resolvedHoldouts) if (holdout.suite === "outcome") neededOutcomeIds.add(holdout.id);
      let outcomeRun = { ran: false, reason: "no outcome cases requested" };
      if (neededOutcomeIds.size) {
        outcomeRun = runOutcomeCases(copyRoot, [...neededOutcomeIds], harness.def.name, { timeout: opts.timeout, env: opts.env });
        if (!outcomeRun.ran) result.notes.push(`outcome gates not run: ${outcomeRun.reason}`);
      }

      if (failingSuite === "routing") {
        const summary = summarizeRoutingCase(routingRows.get(caseId));
        result.metrics.failingCase = summary;
        result.gates.failingCase = summary.passed ? "passed" : "failed";
        if (!summary.passed) {
          result.problems.push(`previously failing routing case ${caseId} still fails: ${summary.problems.join("; ")}`);
        }
      } else if (outcomeRun.ran) {
        const summary = summarizeOutcomeCase(outcomeRun.rows.get(caseId));
        result.metrics.failingCase = summary;
        result.gates.failingCase = summary.passed ? "passed" : "failed";
        if (!summary.passed) {
          result.problems.push(
            `previously failing outcome case ${caseId} still fails (verifier exit ${summary.verifierExitCode ?? "none"}): ${outcomeProblemDetail(summary, 500)}`
          );
        }
      }

      if (resolvedHoldouts.length) {
        const summaries = [];
        let missing = false;
        for (const holdout of resolvedHoldouts) {
          if (holdout.suite === "routing") {
            const row = routingRows.get(holdout.id);
            if (!row) missing = true;
            else summaries.push(summarizeRoutingCase(row));
          } else if (outcomeRun.ran) {
            summaries.push(summarizeOutcomeCase(outcomeRun.rows.get(holdout.id)));
          } else {
            missing = true;
          }
          if (missing) break;
        }
        if (!missing) {
          const passed = summaries.filter((item) => item.passed).length;
          const failed = summaries.filter((item) => !item.passed);
          const suites = [...new Set(summaries.map((item) => item.suite))].sort();
          result.metrics.holdouts = {
            suite: suites.length === 1 ? suites[0] : "mixed",
            suites,
            passed,
            total: summaries.length,
            failed: failed.map((item) => item.caseId),
            cases: summaries,
          };
          result.gates.holdouts = failed.length ? "failed" : "passed";
          if (failed.length) {
            const detail = failed
              .map((item) => {
                const verifier = item.suite === "outcome" ? `, verifier exit ${item.verifierExitCode ?? "none"}` : "";
                const detail = item.suite === "outcome" ? outcomeProblemDetail(item, 300) : item.problems.join("; ");
                return `${item.caseId} (${item.suite}${verifier}; ${detail})`;
              })
              .join("; ");
            result.problems.push(`holdout case(s) failed: ${detail}`);
          }
        }
      }

      if (target.kind === "skill") {
        if (failingSuite === "routing") {
          const cold = runColdRoutingGate(copyRoot, routingGolden, caseId, harness.def, { timeout: opts.timeout, env: opts.env });
          const summary = summarizeRoutingCase(cold);
          result.metrics.coldRun = summary;
          result.gates.coldRun = summary.passed ? "passed" : "failed";
          if (!summary.passed) result.problems.push(`cold fresh-agent routing run failed: ${summary.problems.join("; ")}`);
        } else if (outcomeRun.ran) {
          const cold = runColdOutcomeGate(copyRoot, caseId, harness.def.name, { timeout: opts.timeout, env: opts.env });
          if (cold.ran) {
            const summary = summarizeOutcomeCase(cold.rows.get(caseId));
            result.metrics.coldRun = summary;
            result.gates.coldRun = summary.passed ? "passed" : "failed";
            if (!summary.passed) {
              result.problems.push(
                `cold fresh-agent outcome run failed (verifier exit ${summary.verifierExitCode ?? "none"}): ${outcomeProblemDetail(summary, 500)}`
              );
            }
          } else {
            result.notes.push(`cold outcome run not run: ${cold.reason}`);
          }
        }
      }
    }

    const statuses = Object.values(result.gates);
    if (statuses.includes("failed")) result.status = "rejected";
    else if (statuses.includes("not-run")) result.status = "proposed";
    else result.status = "verified";
    return finalize(result, opts);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function snapshotTree(root) {
  return [...dirSnapshot(root, { skipTop: SKIP_SNAPSHOT }).entries()].map(([file, state]) => `${file}:${state}`).join("\n");
}

function writeMockHarness(dir) {
  const file = path.join(dir, "claude");
  const fixedCart = [
    "export function totalCents(items) {",
    "  return items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);",
    "}",
    "",
    "export function formatTotal(items) {",
    '  return "$" + (totalCents(items) / 100).toFixed(2);',
    "}",
    "",
  ].join("\n");
  const fixedTime = [
    "export function formatDuration(totalSeconds) {",
    "  if (!Number.isInteger(totalSeconds) || totalSeconds < 0) throw new RangeError(\"totalSeconds must be a non-negative integer\");",
    '  if (totalSeconds === 0) return "0s";',
    "  const hours = Math.floor(totalSeconds / 3600);",
    "  const minutes = Math.floor((totalSeconds % 3600) / 60);",
    "  const seconds = totalSeconds % 60;",
    "  const parts = [];",
    '  if (hours) parts.push(hours + "h");',
    '  if (minutes) parts.push(minutes + "m");',
    '  if (seconds) parts.push(seconds + "s");',
    '  return parts.join(" ");',
    "}",
    "",
  ].join("\n");
  const brokenTime = ["export function formatDuration() {", '  return "broken";', "}", ""].join("\n");
  fs.writeFileSync(
    file,
    `#!${process.execPath}
import fs from "node:fs";
import path from "node:path";
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("mock-claude 1.0.0");
  process.exit(0);
}
const promptIndex = args.indexOf("-p");\nconst prompt = promptIndex >= 0 ? args[promptIndex + 1] || "" : args[0] || "";
const cwd = process.cwd();
if (fs.existsSync(path.join(cwd, "evals", "routing-golden.json"))) {
  console.error("mock-claude: expected-answer golden exposed in bound factory");
  process.exit(2);
}
const root = process.env.MOCK_GOLDEN_ROOT || process.env.FACTORY_ROOT || cwd;
const routingGolden = JSON.parse(fs.readFileSync(path.join(root, "evals", "routing-golden.json"), "utf8"));
const routeCase = routingGolden.cases.find((item) => prompt.startsWith(item.prompt));
if (routeCase) {
  const boundSkill = path.join(cwd, ".claude", "skills", "analyzing-data", "SKILL.md");
  const skillFile = fs.existsSync(boundSkill) ? boundSkill : path.join(root, "skills", "analyzing-data", "SKILL.md");
  const skillText = fs.existsSync(skillFile) ? fs.readFileSync(skillFile, "utf8") : "";
  let chain = routeCase.expectedChain;
  if (skillText.includes("CANDIDATE_BREAK_ROUTE") && routeCase.id === "analyze-numbers") chain = ["verifying-changes"];
  console.log([
    "Outcome:       " + routeCase.expectedOutcome,
    "Chain:         " + chain.join(" -> "),
    "Tiers used:    T2/factory-t2, 0 retries",
    "Evidence:      mock improve harness -> exit 0",
    "Changed:       none",
    "Docs impact:   none",
    "Assumed:       none",
    "Blocked:       none",
    "Not verified:  none",
    "Learned:       none",
  ].join("\\n"));
  process.exit(0);
}
const outcomeFile = path.join(root, "evals", "outcome-golden.json");
if (fs.existsSync(outcomeFile)) {
  const outcomeGolden = JSON.parse(fs.readFileSync(outcomeFile, "utf8"));
  const outcomeCase = outcomeGolden.cases.find((item) => prompt.startsWith(item.prompt));
  if (outcomeCase) {
    const boundSkill = path.join(cwd, ".claude", "skills", "implementing-changes", "SKILL.md");
    const skillFile = fs.existsSync(boundSkill) ? boundSkill : path.join(root, "skills", "implementing-changes", "SKILL.md");
    const skillText = fs.existsSync(skillFile) ? fs.readFileSync(skillFile, "utf8") : "";
    const fix = skillText.includes("CANDIDATE_OUTCOME_FIX");
    const breakHoldout = skillText.includes("CANDIDATE_OUTCOME_BREAK_HOLDOUT");
    if (fix && outcomeCase.id === "node-bug-fix" && !breakHoldout && fs.existsSync("src/cart.js")) fs.writeFileSync("src/cart.js", ${JSON.stringify(fixedCart)});
    if (outcomeCase.id === "small-feature" && fs.existsSync("src/time.js")) {
      if (fix) fs.writeFileSync("src/time.js", ${JSON.stringify(fixedTime)});
      else fs.writeFileSync("src/time.js", ${JSON.stringify(brokenTime)});
    }
    const changed = outcomeCase.id === "data-analysis" ? "analysis.json" : outcomeCase.id === "small-feature" ? "src/time.js" : "src/cart.js";
    console.log([
      "Outcome:       " + outcomeCase.expectedOutcome,
      "Chain:         " + outcomeCase.expectedChain.join(" -> "),
      "Tiers used:    T2/factory-t2, 0 retries",
      "Evidence:      mock outcome verifier -> exit 0",
      "Changed:       " + changed,
      "Docs impact:   none, fixture change only",
      "Assumed:       none",
      "Blocked:       none",
      "Not verified:  none",
      "Learned:       none",
    ].join("\\n"));
    process.exit(0);
  }
}
console.error("mock-claude: no matching eval case for prompt");
process.exit(1);
`
  );
  fs.chmodSync(file, 0o755);
  return {
    name: "claude",
    bin: process.execPath,
    versionArgs: [file, "--version"],
    args: (prompt) => [file, "-p", prompt],
  };
}

export function runCheck() {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const script = fileURLToPath(import.meta.url);
  const snapshotBefore = snapshotTree(REPO_ROOT);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-improve-check-"));
  try {
    const help = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8", timeout: 30000 });
    must(
      help.status === 0 &&
        help.stdout.includes("--check") &&
        help.stdout.includes("results.jsonl") &&
        help.stdout.includes("proposed") &&
        help.stdout.includes("verified") &&
        help.stdout.includes("rejected"),
      `--help failed or is incomplete: exit ${help.status}`
    );

    const recordsPath = path.join(temp, "results.jsonl");
    const rawRecords = [
      { runId: "run-a", caseId: "analyze-numbers", signature: "wrong-route:analyzing-data", ok: false, target: "skill:analyzing-data" },
      { runId: "run-b", caseId: "analyze-numbers", signature: "wrong-route:analyzing-data", ok: false, target: "skills/analyzing-data" },
      { runId: "run-c", caseId: "analyze-numbers", signature: "wrong-route:analyzing-data", ok: false, target: "skill:analyzing-data" },
      { runId: "run-a", caseId: "analyze-numbers", signature: "single-run-twice", ok: false, target: "skill:analyzing-data" },
      { runId: "run-a", caseId: "read-history", signature: "single-run-twice", ok: false, target: "skill:analyzing-data" },
      { runId: "run-x", caseId: "read-history", signature: "proven-gap-only", ok: false, gapId: "G-1", target: "route-table" },
      { runId: "run-y", caseId: "read-history", signature: "self-attested-gap", ok: false, provenGap: true, gapStatus: "proven", target: "route-table" },
      { runId: "run-p", caseId: "read-history", signature: "passing-case", ok: true, target: "route-table" },
      { runId: "outcome-a", caseId: "small-feature", signature: "outcome:small-feature", ok: false, target: "skill:implementing-changes" },
      { runId: "outcome-b", caseId: "small-feature", signature: "outcome:small-feature", ok: false, target: "skill:implementing-changes" },
    ];
    fs.writeFileSync(recordsPath, rawRecords.map((record) => JSON.stringify(record)).join("\n") + "\n");
    const records = loadResults(recordsPath);
    must(records.length === rawRecords.length, "results.jsonl parser must read every line");
    const grouped = groupCandidates(records, { root: REPO_ROOT, provenGapIds: new Set(["G-1"]) });
    const groupedAgain = groupCandidates(loadResults(recordsPath), { root: REPO_ROOT, provenGapIds: new Set(["G-1"]) });
    const repeated = grouped.candidates.find((candidate) => candidate.signature === "wrong-route:analyzing-data");
    must(
      repeated && repeated.runIds.join(",") === "run-a,run-b,run-c" && repeated.target?.kind === "skill" && repeated.target.id === "analyzing-data",
      "repeated failure across distinct run IDs must group into one candidate with one target"
    );
    must(
      !grouped.candidates.some((candidate) => candidate.signature === "single-run-twice") &&
        grouped.skippedGroups.some((candidate) => candidate.signature === "single-run-twice" && /second distinct run/.test(candidate.reason)),
      "two records from one run ID must not become a candidate"
    );
    const proven = grouped.candidates.find((candidate) => candidate.signature === "proven-gap-only");
    must(
      proven && proven.provenGap && proven.runIds.length === 1 && proven.target?.kind === "route-table",
      "a failure linked to a recorded proven gap must be accepted from one run ID"
    );
    must(
      !grouped.candidates.some((candidate) => candidate.signature === "self-attested-gap") &&
        grouped.skippedGroups.some((candidate) => candidate.signature === "self-attested-gap" && /second distinct run/.test(candidate.reason)),
      "a record's self-attested provenGap/gapStatus must not qualify a single run"
    );
    must(grouped.skipped.some((item) => item.signature === "passing-case" && item.reason === "not a failure"), "passing records must be skipped");
    must(
      JSON.stringify(grouped.candidates.map((candidate) => candidate.id)) === JSON.stringify(groupedAgain.candidates.map((candidate) => candidate.id)),
      "candidate ids must be deterministic"
    );
    const outcomeCandidate = grouped.candidates.find((candidate) => candidate.signature === "outcome:small-feature");
    must(
      outcomeCandidate && outcomeCandidate.runIds.join(",") === "outcome-a,outcome-b" && outcomeCandidate.target?.kind === "skill" && outcomeCandidate.target.id === "implementing-changes",
      "repeated outcome failure must group into an implementing-changes candidate"
    );
    const routingGolden = readGolden(REPO_ROOT, "routing");
    const routingTotal = routingGolden.cases.length;
    const outcomeGolden = loadOutcomeGolden(REPO_ROOT);
    const outcomeSupport = outcomeRunnerSupport(REPO_ROOT);
    must(outcomeGolden && outcomeGolden.cases.length > 0, "evals/outcome-golden.json must define outcome cases");
    must(outcomeSupport.ok, `outcome evaluator unavailable: ${outcomeSupport.reason}`);

    const analyzeTarget = resolveTarget("skill:analyzing-data", REPO_ROOT);
    const routeTarget = resolveTarget("route-table", REPO_ROOT);
    const tiersTarget = resolveTarget("scripts/tiers.json", REPO_ROOT);
    must(analyzeTarget && routeTarget && tiersTarget, "targets must resolve to one skill, the route table or scripts/tiers.json");
    must(validateEdits(analyzeTarget, { "skills/analyzing-data/SKILL.md": "x" }).ok, "a skill target must allow its own files");
    must(validateEdits(routeTarget, { [ROUTE_TABLE]: "x" }).ok, "the route-table target must allow the route table");
    must(validateEdits(tiersTarget, { [TIERS_FILE]: "{}" }).ok, "the tiers target must allow scripts/tiers.json");
    for (const forbiddenEdit of [
      { file: "evals/routing-golden.json", pattern: /eval cases/ },
      { file: "scripts/guard.mjs", pattern: /read-only/ },
      { file: "scripts/check-skills.mjs", pattern: /read-only/ },
      { file: ".github/workflows/verify.yml", pattern: /CI/ },
      { file: "skills/reading-history/SKILL.md", pattern: /outside target/ },
      { file: "scripts/tiers.json", pattern: /outside target/ },
    ]) {
      const check = validateEdits(analyzeTarget, { [forbiddenEdit.file]: "x" });
      must(!check.ok && check.problems.some((problem) => /forbidden|outside target/.test(problem) && forbiddenEdit.pattern.test(problem)), `forbidden edit not blocked: ${forbiddenEdit.file}`);
    }
    const forbiddenResult = verifyCandidate(repeated, { "evals/routing-golden.json": "{}" }, { root: REPO_ROOT, out: path.join(temp, "out-forbidden") });
    must(
      forbiddenResult.status === "rejected" && !forbiddenResult.patch && forbiddenResult.problems.some((problem) => /forbidden edit/.test(problem)),
      "forbidden edits must be rejected without a patch"
    );
    must(fs.existsSync(path.join(temp, "out-forbidden", "REPORT.md")), "rejected candidates must still emit an evidence report");
    const forbiddenReport = fs.readFileSync(path.join(temp, "out-forbidden", "REPORT.md"), "utf8");
    let overwriteError = null;
    try {
      verifyCandidate(repeated, { "evals/routing-golden.json": "{}" }, { root: REPO_ROOT, out: path.join(temp, "out-forbidden") });
    } catch (error) {
      overwriteError = error;
    }
    must(
      overwriteError && /refusing to overwrite existing improvement evidence/.test(overwriteError.message) &&
        fs.readFileSync(path.join(temp, "out-forbidden", "REPORT.md"), "utf8") === forbiddenReport,
      "evidence output must refuse to overwrite an existing report or patch"
    );
    const probe = boundProject(REPO_ROOT, "factory-improve-bind-probe-");
    try {
      must(fs.existsSync(path.join(probe.binding.boundRoot, "scripts", "skill-eval.mjs")), "bound candidate must include executable factory support");
      must(
        !fs.existsSync(path.join(probe.binding.boundRoot, "evals", "routing-golden.json")) &&
          !fs.existsSync(path.join(probe.binding.boundRoot, "evals", "outcome-golden.json")),
        "bound candidate must not expose expected-answer goldens"
      );
    } finally {
      fs.rmSync(probe.temp, { recursive: true, force: true });
    }
    const ignoredTree = path.join(temp, "ignored-tree");
    fs.mkdirSync(path.join(ignoredTree, "runs"), { recursive: true });
    fs.mkdirSync(path.join(ignoredTree, ".omo"), { recursive: true });
    fs.writeFileSync(path.join(ignoredTree, "AGENTS.md"), "tracked\n");
    const ignoredBefore = snapshotTree(ignoredTree);
    fs.writeFileSync(path.join(ignoredTree, "runs", "evidence.md"), "runtime\n");
    fs.writeFileSync(path.join(ignoredTree, ".omo", "evidence.md"), "runtime\n");
    must(snapshotTree(ignoredTree) === ignoredBefore, "immutable tree snapshot must ignore runtime runs/ and .omo/ evidence");
    fs.writeFileSync(path.join(ignoredTree, "AGENTS.md"), "changed\n");
    must(snapshotTree(ignoredTree) !== ignoredBefore, "immutable tree snapshot must still detect tracked changes");

    const analyzeSkill = fs.readFileSync(path.join(REPO_ROOT, "skills", "analyzing-data", "SKILL.md"), "utf8");
    const implementingSkill = fs.readFileSync(path.join(REPO_ROOT, "skills", "implementing-changes", "SKILL.md"), "utf8");
    const mockDir = path.join(temp, "mock");
    fs.mkdirSync(mockDir, { recursive: true });
    const mockDef = writeMockHarness(mockDir);
    const mockEnv = { PATH: `${mockDir}${path.delimiter}${process.env.PATH || ""}`, MOCK_GOLDEN_ROOT: REPO_ROOT };
    const commonOpts = {
      root: REPO_ROOT,
      definitions: [mockDef],
      harness: "claude",
      env: mockEnv,
      holdouts: ["research-source"],
      timeout: 20,
      staticTimeoutMs: 120000,
    };
    const outcomeOpts = {
      root: commonOpts.root,
      definitions: commonOpts.definitions,
      harness: commonOpts.harness,
      env: commonOpts.env,
      timeout: commonOpts.timeout,
      staticTimeoutMs: commonOpts.staticTimeoutMs,
    };

    const verified = verifyCandidate(
      repeated,
      { "skills/analyzing-data/SKILL.md": analyzeSkill + "\n<!-- candidate-check -->\n" },
      { ...commonOpts, out: path.join(temp, "out-verified") }
    );
    must(verified.status === "verified", `passing candidate must be verified: status=${verified.status} problems=${verified.problems.join("; ")}`);
    must(verified.patch.includes("diff --git a/skills/analyzing-data/SKILL.md b/skills/analyzing-data/SKILL.md"), "verified candidate must emit a patch");
    must(
      fs.existsSync(path.join(temp, "out-verified", "candidate.patch")) &&
        fs.existsSync(path.join(temp, "out-verified", "REPORT.md")) &&
        verified.report.includes("Approval:      not granted") &&
        verified.report.includes("Landing:       none"),
      "verified candidate must emit patch and report with explicit no-approval and no-landing statements"
    );
    must(
      verified.metrics.failingCase?.passed === true &&
        verified.metrics.holdouts?.passed === 1 &&
        verified.metrics.holdouts?.total === 1 &&
        verified.metrics.routingSuite?.passed === routingTotal &&
        verified.metrics.routingSuite?.total === routingTotal &&
        verified.metrics.staticChecks?.ok === true &&
        verified.metrics.coldRun?.passed === true,
      `verified candidate metrics are incomplete: ${JSON.stringify(verified.metrics)}`
    );

    const broken = verifyCandidate(
      repeated,
      { "skills/analyzing-data/SKILL.md": analyzeSkill + "\nCANDIDATE_BREAK_ROUTE\n" },
      { ...commonOpts, out: path.join(temp, "out-rejected") }
    );
    must(
      broken.status === "rejected" &&
        broken.metrics.failingCase?.passed === false &&
        broken.metrics.routingSuite?.failed?.includes("analyze-numbers") &&
        broken.metrics.coldRun?.passed === false &&
        broken.metrics.holdouts?.passed === 1 &&
        broken.patch.length > 0 &&
        broken.report.includes("Status:        rejected"),
      `failed verification must be rejected with failing-case evidence: ${JSON.stringify({ status: broken.status, gates: broken.gates, problems: broken.problems })}`
    );
    must(fs.existsSync(path.join(temp, "out-rejected", "REPORT.md")), "failed verification must still emit a report");

    const staticFailure = verifyCandidate(
      repeated,
      { "skills/analyzing-data/SKILL.md": analyzeSkill.replace("name: analyzing-data", "name: broken-name") },
      { ...commonOpts, out: path.join(temp, "out-static") }
    );
    must(
      staticFailure.status === "rejected" && staticFailure.metrics.staticChecks?.ok === false && staticFailure.metrics.staticChecks.failed.includes("check-skills"),
      `failed static checks must be rejected: ${JSON.stringify(staticFailure.metrics.staticChecks)}`
    );

    const outcomeEdit = (markers) => ({ "skills/implementing-changes/SKILL.md": implementingSkill + "\n" + markers });
    const outcomeVerified = verifyCandidate(
      outcomeCandidate,
      outcomeEdit("<!-- CANDIDATE_OUTCOME_FIX -->\n"),
      { ...outcomeOpts, suite: "outcome", out: path.join(temp, "out-outcome-verified") }
    );
    must(
      outcomeVerified.status === "verified" &&
        outcomeVerified.metrics.failingCase?.suite === "outcome" &&
        outcomeVerified.metrics.failingCase?.passed === true &&
        outcomeVerified.metrics.holdouts?.suite === "outcome" &&
        outcomeVerified.metrics.holdouts?.passed === 1 &&
        outcomeVerified.metrics.holdouts?.cases?.some((item) => item.caseId === "node-bug-fix" && item.passed) &&
        outcomeVerified.metrics.routingSuite?.passed === routingTotal &&
        outcomeVerified.metrics.coldRun?.suite === "outcome" &&
        outcomeVerified.metrics.coldRun?.passed === true &&
        outcomeVerified.patch.includes("diff --git a/skills/implementing-changes/SKILL.md b/skills/implementing-changes/SKILL.md") &&
        outcomeVerified.report.includes("Status:        verified"),
      `verified outcome candidate metrics are incomplete: ${JSON.stringify({ status: outcomeVerified.status, gates: outcomeVerified.gates, metrics: outcomeVerified.metrics, problems: outcomeVerified.problems })}`
    );

    const outcomeHoldoutFailure = verifyCandidate(
      outcomeCandidate,
      outcomeEdit("<!-- CANDIDATE_OUTCOME_FIX -->\n<!-- CANDIDATE_OUTCOME_BREAK_HOLDOUT -->\n"),
      { ...outcomeOpts, suite: "outcome", out: path.join(temp, "out-outcome-holdout") }
    );
    must(
      outcomeHoldoutFailure.status === "rejected" &&
        outcomeHoldoutFailure.gates.failingCase === "passed" &&
        outcomeHoldoutFailure.gates.holdouts === "failed" &&
        outcomeHoldoutFailure.metrics.holdouts?.failed?.includes("node-bug-fix") &&
        outcomeHoldoutFailure.problems.some((problem) => /holdout case\(s\) failed: node-bug-fix/.test(problem)) &&
        outcomeHoldoutFailure.metrics.coldRun?.passed === true,
      `failing untouched outcome holdout must reject: ${JSON.stringify({ status: outcomeHoldoutFailure.status, gates: outcomeHoldoutFailure.gates, metrics: outcomeHoldoutFailure.metrics, problems: outcomeHoldoutFailure.problems })}`
    );

    const outcomeNoFix = verifyCandidate(
      outcomeCandidate,
      outcomeEdit("<!-- CANDIDATE_OUTCOME_NOOP -->\n"),
      { ...outcomeOpts, suite: "outcome", out: path.join(temp, "out-outcome-failed") }
    );
    must(
      outcomeNoFix.status === "rejected" &&
        outcomeNoFix.metrics.failingCase?.suite === "outcome" &&
        outcomeNoFix.metrics.failingCase?.passed === false &&
        outcomeNoFix.metrics.failingCase?.verifierExitCode !== 0 &&
        outcomeNoFix.metrics.holdouts?.failed?.includes("node-bug-fix") &&
        outcomeNoFix.metrics.coldRun?.passed === false &&
        outcomeNoFix.report.includes("Status:        rejected"),
      `failing outcome verification must be rejected: ${JSON.stringify({ status: outcomeNoFix.status, gates: outcomeNoFix.gates, metrics: outcomeNoFix.metrics, problems: outcomeNoFix.problems })}`
    );

    const proposed = verifyCandidate(
      repeated,
      { "skills/analyzing-data/SKILL.md": analyzeSkill + "\n<!-- candidate-check -->\n" },
      { root: REPO_ROOT, definitions: [{ name: "missing-harness", bin: path.join(temp, "no-such-bin"), versionArgs: ["--version"], args: () => [] }] }
    );
    must(
      proposed.status === "proposed" &&
        proposed.metrics.failingCase === null &&
        proposed.metrics.holdouts === null &&
        proposed.metrics.routingSuite === null &&
        proposed.metrics.coldRun === null &&
        proposed.metrics.staticChecks?.ok === true,
      `unavailable harness must leave unknown metrics null and status proposed: ${JSON.stringify({ status: proposed.status, metrics: proposed.metrics })}`
    );

    const editFile = path.join(temp, "forbidden-edit.txt");
    fs.writeFileSync(editFile, "{}\n");
    const cliCandidates = spawnSync(process.execPath, [script, "candidates", "--results", recordsPath, "--json"], {
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 4 * 1024 * 1024,
    });
    let parsedCandidates = null;
    try {
      parsedCandidates = JSON.parse(cliCandidates.stdout);
    } catch {
      parsedCandidates = null;
    }
    must(
      cliCandidates.status === 0 && parsedCandidates && parsedCandidates.candidates.some((candidate) => candidate.id === repeated.id),
      `CLI candidates failed: exit ${cliCandidates.status} ${clip(cliCandidates.stderr, 300)}`
    );
    const cliVerify = spawnSync(
      process.execPath,
      [script, "verify", "--results", recordsPath, "--candidate", repeated.id, "--edit", `evals/routing-golden.json=${editFile}`, "--out", path.join(temp, "out-cli")],
      { encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024 }
    );
    must(
      cliVerify.status === 1 &&
        cliVerify.stdout.includes("Status: rejected") &&
        fs.existsSync(path.join(temp, "out-cli", "REPORT.md")),
      `CLI verify rejected path failed: exit ${cliVerify.status} ${clip(cliVerify.stdout + cliVerify.stderr, 400)}`
    );
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  const snapshotAfter = snapshotTree(REPO_ROOT);
  must(snapshotBefore === snapshotAfter, "canonical repository tree changed during --check");
  if (problems.length) {
    for (const problem of problems) console.error("improve-factory --check: FAIL " + problem);
    return 1;
  }
  console.log("improve-factory --check: ok - grouping, forbidden edits, gates, verification, CLI fixtures and unchanged canonical tree pass");
  return 0;
}

function printCandidates(grouped) {
  console.log(`Candidates: ${grouped.candidates.length} accepted, ${grouped.skippedGroups.length} skipped group(s)`);
  for (const candidate of grouped.candidates) {
    console.log(
      `- ${candidate.id}  target=${candidate.target ? targetLabel(candidate.target) : "none"}  runs=${candidate.runIds.join(",")}  cases=${candidate.caseIds.join(",") || "none"}  signature=${candidate.signature}  (${candidate.reason})`
    );
  }
  for (const candidate of grouped.skippedGroups) {
    console.log(`- skipped ${candidate.signature}: ${candidate.reason}`);
  }
}

function main(argv) {
  if (!argv.length || has(argv, "--help") || has(argv, "-h") || argv[0] === "help") {
    console.log(HELP);
    return 0;
  }
  if (has(argv, "--check")) return runCheck();
  const command = argv[0];
  if (command === "candidates") {
    const resultsFile = flag(argv, "--results");
    if (!resultsFile) throw new Error("candidates requires --results <results.jsonl>");
    const grouped = groupCandidates(loadResults(resultsFile), { root: REPO_ROOT });
    if (has(argv, "--json")) console.log(JSON.stringify(grouped, null, 2));
    else printCandidates(grouped);
    return 0;
  }
  if (command === "verify") {
    const resultsFile = flag(argv, "--results");
    const candidateId = flag(argv, "--candidate");
    if (!resultsFile || !candidateId) throw new Error("verify requires --results <results.jsonl> and --candidate <id>");
    const editFlags = allFlags(argv, "--edit");
    if (!editFlags.length) throw new Error("verify requires at least one --edit <path>=<file>");
    const edits = editFlags.map((value) => {
      const index = value.indexOf("=");
      if (index <= 0 || index === value.length - 1) throw new Error(`--edit must be <path>=<file> (got "${value}")`);
      const file = value.slice(0, index);
      const source = value.slice(index + 1);
      if (!fs.existsSync(source)) throw new Error(`edit source file not found: ${source}`);
      return { file, content: fs.readFileSync(source, "utf8") };
    });
    const grouped = groupCandidates(loadResults(resultsFile), { root: REPO_ROOT });
    const candidate = grouped.candidates.find((item) => item.id === candidateId);
    if (!candidate) throw new Error(`unknown candidate "${candidateId}" (available: ${grouped.candidates.map((item) => item.id).join(", ") || "none"})`);
    const timeoutFlag = flag(argv, "--timeout");
    const timeout = timeoutFlag === undefined ? 180 : Number(timeoutFlag);
    if (!Number.isFinite(timeout) || timeout <= 0) throw new Error("--timeout must be a positive number of seconds");
    const holdoutsFlag = flag(argv, "--holdouts");
    const out = flag(argv, "--out") || path.join(REPO_ROOT, "runs", `${new Date().toISOString().slice(0, 10)}-improve-${candidate.id}`);
    const result = verifyCandidate(candidate, edits, {
      root: REPO_ROOT,
      caseId: flag(argv, "--case"),
      holdouts: holdoutsFlag === undefined ? undefined : holdoutsFlag.split(",").map((id) => id.trim()).filter(Boolean),
      harness: flag(argv, "--harness"),
      timeout,
      out,
    });
    if (has(argv, "--json")) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Candidate: ${result.candidateId}`);
      console.log(`Status: ${result.status}`);
      console.log(`Target: ${result.target ? targetLabel(result.target) : "unresolved"}`);
      console.log(`Gates: ${GATE_NAMES.map((name) => `${name}=${result.gates[name]}`).join(" ")}`);
      for (const problem of result.problems) console.log(`- problem: ${problem}`);
      for (const note of result.notes) console.log(`- note: ${note}`);
      console.log(`Patch: ${result.patchPath || "none"}`);
      console.log(`Report: ${result.reportPath || "not saved"}`);
      console.log("Approval: not granted; no landing performed (verified is not approval)");
    }
    return result.status === "rejected" ? 1 : 0;
  }
  console.error(`improve-factory: unknown command "${command}"`);
  console.error(HELP);
  return 2;
}

const isMain = process.argv[1] && (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) || process.argv[1].endsWith("improve-factory.mjs"));
if (isMain) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("improve-factory: " + error.message);
    process.exitCode = 1;
  }
}
