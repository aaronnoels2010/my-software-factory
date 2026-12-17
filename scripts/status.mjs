#!/usr/bin/env node
// Compact factory status: open goals and todos, memory, recent context, stale
// knowledge and install health. Usage:
//   node scripts/status.mjs [--json] [--project DIR] [--root DIR] [--home DIR]
//        [--no-install] [--no-knowledge]
//   node scripts/status.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readMemoryRaw, memoryDir, contextDir, listContext, listGoals, listTodos, remember, addContext, addTodo, addGoal } from "./workspace-store.mjs";
import { runDoctor, scanKnowledge } from "./doctor.mjs";
import { ledgerStatus, readEvidence, computeRollup, recordEvidence } from "./evidence.mjs";
import { buildIndex, contextIndexStatus } from "./context-index.mjs";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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

export function buildStatus(opts = {}) {
  const env = opts.env || process.env;
  const project = path.resolve(opts.project || process.cwd());
  const root = path.resolve(opts.root || DEFAULT_ROOT);
  const goals = listGoals({ status: "open" }, { env, project }).goals;
  const todos = listTodos({ status: "open" }, { env, project }).todos;
  const memories = readMemoryRaw(env);
  const digestPath = path.join(memoryDir(env), "digest.md");
  const memory = {
    total: memories.length,
    global: memories.filter((entry) => entry.scope === "global").length,
    project: memories.filter((entry) => entry.scope === "project" && entry.project === project).length,
    digest: digestPath,
    digestPresent: fs.existsSync(digestPath),
  };
  let contextTotal = 0;
  try {
    contextTotal = fs.readdirSync(contextDir(env)).filter((name) => name.endsWith(".json")).length;
  } catch {
    contextTotal = 0;
  }
  const recentContext = listContext({ env, limit: 5 }).entries;
  const context = { total: contextTotal, recent: recentContext };
  const evidence = ledgerStatus(env);
  if (evidence.present && evidence.valid) {
    const rollup = computeRollup(readEvidence(env));
    evidence.successRate = rollup.successRate;
    evidence.unknownCostSamples = rollup.unknownCostSamples;
    evidence.unknownTokenSamples = rollup.unknownTokenSamples;
  }
  const contextIndex = contextIndexStatus({ root: project, env });

  let knowledge = { skipped: true };
  if (opts.includeKnowledge !== false) {
    let source = root;
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(root, "install-manifest.json"), "utf8"));
      if (manifest && typeof manifest.source === "string") source = manifest.source;
    } catch {
      // No manifest: the root is the source checkout.
    }
    knowledge = { ...scanKnowledge(root, source), root };
  }

  let install = null;
  if (opts.includeInstall !== false) {
    const report = runDoctor({ home: opts.home, env });
    install = { ok: report.ok, failed: report.failed, warnings: report.warnings, checks: report.checks };
  }

  return {
    project,
    root,
    generatedAt: new Date().toISOString(),
    goals,
    todos,
    memory,
    context,
    evidence,
    contextIndex,
    knowledge,
    install,
  };
}

export function formatStatus(status) {
  const lines = [`Factory status - ${status.project}`, `Generated: ${status.generatedAt}`, ""];
  if (status.goals.length === 0) lines.push("Goals: none open");
  else {
    lines.push(`Goals (${status.goals.length} open)`);
    for (const goal of status.goals) {
      let line = `  - [${goal.id}] (${goal.status}) ${clip(goal.objective, 160)}`;
      if (goal.nextStep) line += `; next: ${clip(goal.nextStep, 100)}`;
      if (goal.exitTest) line += `; exit: ${clip(goal.exitTest, 100)}`;
      lines.push(line);
    }
  }
  if (status.todos.length === 0) lines.push("Todos: none open");
  else {
    lines.push(`Todos (${status.todos.length} open)`);
    for (const todo of status.todos) {
      let line = `  - [${todo.id}] (${todo.status}) ${clip(todo.title, 160)}`;
      if (todo.note) line += `; note: ${clip(todo.note, 100)}`;
      lines.push(line);
    }
  }
  const memory = status.memory;
  lines.push(
    `Memory: ${memory.total} entries (${memory.global} global, ${memory.project} project); digest ${memory.digestPresent ? "present" : "missing"} at ${memory.digest}`
  );
  lines.push(`Context: ${status.context.total} entries`);
  for (const entry of status.context.recent) {
    lines.push(`  - [${entry.id}] ${entry.label || "(no label)"} (${entry.bytes} bytes, ${entry.createdAt || "unknown date"})`);
  }
  const evidence = status.evidence;
  if (!evidence.present) lines.push(`Evidence: none recorded at ${evidence.path}`);
  else if (!evidence.valid) lines.push(`Evidence: INVALID (${evidence.error}) at ${evidence.path}`);
  else {
    const success = evidence.successRate === null || evidence.successRate === undefined ? "unknown" : `${Math.round(evidence.successRate * 100)}%`;
    lines.push(`Evidence: ${evidence.total} records, ${evidence.outcomes} outcomes, success ${success}; unknown cost ${evidence.unknownCostSamples ?? 0}`);
  }
  const index = status.contextIndex;
  if (!index.exists) lines.push(`Context index: not built at ${index.dbPath}`);
  else if (index.error) lines.push(`Context index: ${index.error} at ${index.dbPath}`);
  else lines.push(`Context index: ${index.fresh ? "fresh" : `stale (${index.staleCount} file(s))`}, ${index.files} files, ${index.chunks} chunks; built ${index.builtAt || "unknown"}`);
  if (status.knowledge.skipped) lines.push("Knowledge: skipped");
  else {
    const k = status.knowledge;
    lines.push(`Knowledge: ${k.stale.length} stale, ${k.checked} checked, ${k.unresolved} unresolved (${k.total} refs in ${k.root}/knowledge)`);
    for (const stale of k.stale.slice(0, 5)) lines.push(`  - ${stale}`);
  }
  if (status.install === null) lines.push("Install: skipped");
  else {
    const install = status.install;
    const okCount = install.checks.filter((check) => check.status === "ok").length;
    lines.push(
      `Install: ${install.ok ? "ok" : "FAILED"} (${okCount} ok, ${install.failed.length} failed, ${install.warnings.length} warnings)`
    );
    for (const check of install.checks) {
      if (check.status === "ok") continue;
      lines.push(`  - ${check.status} ${check.name}: ${check.detail}`);
    }
  }
  return lines.join("\n");
}

function runCheck() {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-status-check-"));
  try {
    const project = path.join(temp, "project");
    const other = path.join(temp, "other");
    const root = path.join(temp, "root");
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(path.join(project, "README.md"), "# Project\n\nProject context for status.\n");
    fs.mkdirSync(other, { recursive: true });
    fs.mkdirSync(path.join(root, "knowledge"), { recursive: true });
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "scripts", "a.mjs"), "export const a = 1;\n");
    fs.writeFileSync(path.join(root, "knowledge", "page.md"), "# Page\n\nBasis: scripts/a.mjs@000000000000\n");
    const env = {
      ...process.env,
      FACTORY_HOME: path.join(temp, "factory"),
      FACTORY_MEMORY_DIR: path.join(temp, "memory"),
      FACTORY_CONTEXT_DIR: path.join(temp, "context"),
      FACTORY_TODO_DIR: path.join(temp, "todo"),
      FACTORY_GOAL_DIR: path.join(temp, "goal"),
      FACTORY_EVIDENCE_DIR: path.join(temp, "evidence"),
      FACTORY_CONTEXT_INDEX_DIR: path.join(temp, "context-index"),
    };
    delete env.FACTORY_CONTEXT_INDEX_DB;
    remember({ text: "Status preference", kind: "preference", scope: "global" }, { env });
    remember({ text: "Project fact", kind: "fact", scope: "project", project }, { env });
    const context = addContext("first line\nsecond line\n", { label: "smoke", env });
    const todo = addTodo({ title: "Status todo", note: "finish it" }, { env, project });
    addTodo({ title: "Other project todo" }, { env, project: other });
    const goal = addGoal({ objective: "Status goal", exitTest: "status --check passes", nextStep: "Print the dashboard" }, { env, project });
    recordEvidence({ kind: "outcome", caseId: "status-case", harness: "mock", model: "mock-model", ok: true, cost: 0.01 }, { env });
    const builtIndex = buildIndex({ root: project, env, incremental: false });

    const status = buildStatus({ env, project, root, includeInstall: false });
    must(status.goals.length === 1 && status.goals[0].id === goal.id, `goals: got ${status.goals.length}`);
    must(status.todos.length === 1 && status.todos[0].id === todo.id, `todos: got ${status.todos.length}`);
    must(status.memory.total === 2 && status.memory.global === 1 && status.memory.project === 1, `memory: ${JSON.stringify(status.memory)}`);
    must(status.memory.digestPresent === true, "memory: digest must exist after remember");
    must(status.context.total === 1 && status.context.recent[0]?.id === context.id, `context: ${JSON.stringify(status.context)}`);
    must(status.evidence.present && status.evidence.total === 1 && status.evidence.outcomes === 1 && status.evidence.successRate === 1, `evidence: ${JSON.stringify(status.evidence)}`);
    must(status.contextIndex.exists && status.contextIndex.fresh && status.contextIndex.files === builtIndex.files && status.contextIndex.chunks === builtIndex.chunks, `context index: ${JSON.stringify(status.contextIndex)}`);
    must(status.knowledge.stale.length === 1 && status.knowledge.checked === 1, `knowledge: ${JSON.stringify(status.knowledge)}`);
    must(status.install === null, "install: must be skipped when includeInstall is false");

    const skipped = buildStatus({ env, project, root, includeInstall: false, includeKnowledge: false });
    must(skipped.knowledge.skipped === true, "knowledge: must be skippable");
    const text = formatStatus(status);
    must(text.includes("Factory status -") && text.includes("Goals (1 open)") && text.includes("Status goal") && text.includes("Todos (1 open)") && text.includes("Context: 1 entries") && text.includes("Evidence: 1 records, 1 outcomes") && text.includes("Context index: fresh"), `format: ${text}`);

    const cliJson = spawnSync(
      process.execPath,
      [fileURLToPath(import.meta.url), "--json", "--no-install", "--no-knowledge", "--project", project, "--root", root],
      { encoding: "utf8", env }
    );
    let parsed = null;
    try {
      parsed = JSON.parse(cliJson.stdout);
    } catch {
      // reported below
    }
    must(
      cliJson.status === 0 && parsed && parsed.goals.length === 1 && parsed.todos.length === 1 && parsed.contextIndex?.fresh === true && parsed.contextIndex.files === builtIndex.files && parsed.knowledge.skipped === true && parsed.install === null,
      `cli --json failed: ${cliJson.status} ${cliJson.stdout} ${cliJson.stderr}`
    );
    const cliText = spawnSync(
      process.execPath,
      [fileURLToPath(import.meta.url), "--no-install", "--no-knowledge", "--project", project, "--root", root],
      { encoding: "utf8", env }
    );
    must(cliText.status === 0 && cliText.stdout.includes("Goals (1 open)") && cliText.stdout.includes("Install: skipped"), `cli text failed: ${cliText.status} ${cliText.stdout} ${cliText.stderr}`);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("status --check: FAIL " + problem);
    return 1;
  }
  console.log("status --check: ok - goal, todo, memory, context, evidence, context-index, knowledge and install fixtures pass");
  return 0;
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  if (has(argv, "--help") || has(argv, "-h")) {
    console.log("usage: node scripts/status.mjs [--json] [--project DIR] [--root DIR] [--home DIR] [--no-install] [--no-knowledge] | --check");
    return 0;
  }
  const status = buildStatus({
    project: flag(argv, "--project"),
    root: flag(argv, "--root"),
    home: flag(argv, "--home"),
    includeInstall: !has(argv, "--no-install"),
    includeKnowledge: !has(argv, "--no-knowledge"),
  });
  if (has(argv, "--json")) console.log(JSON.stringify(status, null, 2));
  else console.log(formatStatus(status));
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain || process.argv[1]?.endsWith("status.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("status: " + error.message);
    process.exitCode = 1;
  }
}
