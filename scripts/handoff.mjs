#!/usr/bin/env node
// Write a session handoff from the live stores: next steps, changed files,
// open goals and todos, recent context, memory digest and verification command.
// Usage:
//   node scripts/handoff.mjs [--project DIR] [--out FILE] [--summary TEXT]
//        [--next TEXT] [--stdout] [--json]
//   node scripts/handoff.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { memoryDir, listGoals, listTodos, listContext, remember, addContext, addTodo, addGoal, redactSecrets } from "./workspace-store.mjs";

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function freeArgs(argv) {
  const withValue = new Set(["--project", "--out", "--summary", "--next", "--verify"]);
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
function clip(text, max) {
  const value = String(text ?? "");
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 3)) + "...";
}
function gitStatus(project) {
  const run = spawnSync("git", ["status", "--short"], { cwd: project, encoding: "utf8", timeout: 15000 });
  if (run.error || run.status !== 0) return null;
  return (run.stdout || "").trim();
}
function verifyLine(project) {
  const file = path.join(project, "knowledge", "adoption.md");
  if (!fs.existsSync(file)) return "";
  const match = fs.readFileSync(file, "utf8").match(/^Verify:\s*(.+)$/m);
  return match ? match[1].trim() : "";
}

export function buildHandoff(opts = {}) {
  const env = opts.env || process.env;
  const project = path.resolve(opts.project || process.cwd());
  const generatedAt = opts.now || new Date().toISOString();
  const goals = listGoals({ status: "open" }, { env, project }).goals;
  const todos = listTodos({ status: "open" }, { env, project }).todos;
  const context = listContext({ env, limit: 8 }).entries;
  const digestPath = path.join(memoryDir(env), "digest.md");
  const digest = fs.existsSync(digestPath) ? fs.readFileSync(digestPath, "utf8").trim() : "";
  let redacted = 0;
  const clean = (text) => {
    const result = redactSecrets(String(text ?? "").trim());
    redacted += result.redacted;
    return result.text;
  };
  const summary = clean(opts.summary || "");
  const next = clean(opts.next || "");
  const verify = clean(opts.verify !== undefined ? opts.verify : verifyLine(project));
  const status = gitStatus(project);

  const lines = [
    "# Session handoff",
    "",
    `Project: \`${project}\``,
    `Generated: ${generatedAt}`,
    "",
    "## Summary",
    "",
    summary || "No summary supplied.",
    "",
    "## Next steps",
    "",
    next || "None recorded.",
    "",
    "## Open goals",
    "",
  ];
  if (goals.length === 0) lines.push("None open.");
  else {
    for (const goal of goals) {
      const parts = [];
      if (goal.nextStep) parts.push(`next: ${goal.nextStep}`);
      if (goal.exitTest) parts.push(`exit: ${goal.exitTest}`);
      if (goal.note) parts.push(`note: ${goal.note}`);
      lines.push(`- [${goal.id}] (${goal.status}): ${goal.objective}${parts.length ? ` — ${parts.join("; ")}` : ""}`);
    }
  }
  lines.push("", "## Open todos", "");
  if (todos.length === 0) lines.push("None open.");
  else {
    for (const todo of todos) {
      lines.push(`- [${todo.id}] (${todo.status}): ${todo.title}${todo.note ? ` — note: ${todo.note}` : ""}`);
    }
  }
  lines.push("", "## Recent context", "");
  if (context.length === 0) lines.push("No context entries.");
  else {
    for (const entry of context) {
      lines.push(`- [${entry.id}] ${entry.label || "(no label)"} (${entry.bytes} bytes, ${entry.createdAt || "unknown date"})`);
    }
  }
  lines.push("", "## Memory digest", "", digest || "No global memory digest yet.", "");
  lines.push("## Changed files", "", "```text", status === null ? "(not a git repository)" : status || "(working tree clean)", "```", "");
  lines.push("## Verification", "", verify || "(no Verify line in knowledge/adoption.md)", "");
  return { path: null, markdown: lines.join("\n"), project, generatedAt, goals, todos, context, verify, redacted };
}

export function writeHandoff(opts = {}) {
  const built = buildHandoff(opts);
  const project = built.project;
  const stamp = (opts.now || built.generatedAt).slice(0, 10).replace(/-/g, "");
  const target = opts.out || path.join("runs", `${stamp}-handoff`, "HANDOFF.md");
  const file = path.isAbsolute(target) ? target : path.join(project, target);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, built.markdown.trimEnd() + "\n");
  return { ...built, path: file };
}

function runCheck() {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-handoff-check-"));
  const env = {
    ...process.env,
    FACTORY_MEMORY_DIR: path.join(temp, "memory"),
    FACTORY_CONTEXT_DIR: path.join(temp, "context"),
    FACTORY_TODO_DIR: path.join(temp, "todo"),
    FACTORY_GOAL_DIR: path.join(temp, "goal"),
  };
  const project = path.join(temp, "project");
  try {
    fs.mkdirSync(path.join(project, "knowledge"), { recursive: true });
    fs.writeFileSync(path.join(project, "knowledge", "adoption.md"), "Repo: fixture\nVerify: node scripts/check-skills.mjs\n");
    remember({ text: "Prefer checked handoffs", kind: "preference", scope: "global" }, { env });
    addContext("recent context body for handoff", { label: "fixture-log", env });
    addTodo({ title: "Finish the handoff", status: "in_progress", note: "owner: sam" }, { env, project });
    addGoal({ objective: "Ship handoff", exitTest: "handoff --check exits 0", nextStep: "Run checks" }, { env, project });

    const built = buildHandoff({ project, env, summary: "Done with the first slice.", next: "Run the final checks." });
    must(built.markdown.includes("# Session handoff"), "markdown title missing");
    must(built.markdown.includes("Done with the first slice."), "summary missing");
    must(built.markdown.includes("Run the final checks."), "next step missing");
    must(built.markdown.includes("Ship handoff") && built.markdown.includes("next: Run checks"), "open goal missing");
    must(built.markdown.includes("Finish the handoff") && built.markdown.includes("owner: sam"), "open todo missing");
    must(built.markdown.includes("fixture-log"), "recent context missing");
    must(built.markdown.includes("Prefer checked handoffs"), "memory digest missing");
    must(built.markdown.includes("(not a git repository)") || built.markdown.includes("working tree clean"), "changed files section missing");
    must(built.markdown.includes("node scripts/check-skills.mjs"), "verification command missing from adoption.md");

    const clean = buildHandoff({ project, env, summary: "api_key=sk-abcdefghijklmnopqrstuvwxyz123456 password=hunter2", next: "Use Bearer abcdefghijklmnopqrstuvwxyz123456" });
    must(clean.redacted === 3 && !clean.markdown.includes("sk-abcdefghijklmnopqrstuvwxyz") && !clean.markdown.includes("hunter2") && !clean.markdown.includes("abcdefghijklmnopqrstuvwxyz123456") && clean.markdown.includes("[REDACTED:"), `handoff did not redact secrets: ${clean.markdown}`);

    const empty = buildHandoff({ project: temp, env: { ...env, FACTORY_MEMORY_DIR: path.join(temp, "empty-memory"), FACTORY_GOAL_DIR: path.join(temp, "empty-goal"), FACTORY_TODO_DIR: path.join(temp, "empty-todo"), FACTORY_CONTEXT_DIR: path.join(temp, "empty-context") }, summary: "", next: "" });
    must(empty.markdown.includes("None open.") && empty.markdown.includes("No summary supplied.") && empty.markdown.includes("(no Verify line in knowledge/adoption.md)"), "empty handoff fallbacks missing");

    const written = writeHandoff({ project, env, summary: "Written handoff", next: "Next action", now: "2026-12-15T12:00:00.000Z" });
    must(written.path === path.join(project, "runs", "20261215-handoff", "HANDOFF.md"), `unexpected default path ${written.path}`);
    must(fs.existsSync(written.path) && fs.readFileSync(written.path, "utf8").includes("Written handoff"), "default handoff file was not written");
    const custom = writeHandoff({ project, env, out: "notes/HANDOFF.md", summary: "Custom path" });
    must(custom.path === path.join(project, "notes", "HANDOFF.md") && fs.existsSync(custom.path), "custom --out path failed");

    const cli = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--project", project, "--summary", "CLI handoff", "--next", "CLI next", "--stdout"], { encoding: "utf8", env, timeout: 20000 });
    must(cli.status === 0 && cli.stdout.includes("CLI handoff") && cli.stdout.includes("Handoff written:"), `CLI handoff failed: ${cli.stdout} ${cli.stderr}`);
    const cliJson = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--project", project, "--summary", "JSON handoff", "--json"], { encoding: "utf8", env, timeout: 20000 });
    must(cliJson.status === 0 && JSON.parse(cliJson.stdout).markdown.includes("JSON handoff"), `CLI --json failed: ${cliJson.stdout} ${cliJson.stderr}`);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("handoff --check: FAIL " + problem);
    return 1;
  }
  console.log("handoff --check: ok - build, empty fallbacks, secret redaction, git/adoption sections, default/custom write, CLI text and JSON fixtures pass");
  return 0;
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  if (has(argv, "--help") || has(argv, "-h")) {
    console.log("usage: node scripts/handoff.mjs [--project DIR] [--out FILE] [--summary TEXT] [--next TEXT] [--verify TEXT] [--stdout] [--json] | --check");
    return 0;
  }
  const summary = flag(argv, "--summary") !== undefined ? flag(argv, "--summary") : freeArgs(argv).join(" ");
  const opts = {
    project: flag(argv, "--project"),
    out: flag(argv, "--out"),
    summary,
    next: flag(argv, "--next"),
    verify: flag(argv, "--verify"),
  };
  const result = writeHandoff(opts);
  if (has(argv, "--json")) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Handoff written: ${result.path} (${result.goals.length} open goal(s), ${result.todos.length} open todo(s))`);
    if (has(argv, "--stdout")) console.log(result.markdown);
  }
  return 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("handoff.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("handoff: " + (error.stack || error));
    process.exitCode = 1;
  }
}
export { runCheck as checkHandoff };
