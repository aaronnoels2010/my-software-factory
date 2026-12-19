#!/usr/bin/env node
// SessionStart hook output: refresh the global memory digest and print it plus
// open goals and todos for this folder as additionalContext. Claude Code, Codex and Gemini
// hook events accept this JSON; "copilot" prints the flat Copilot CLI form;
// "antigravity" reads cwd from stdin and prints injectSteps.
// An empty store prints {} so the hook stays silent.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { digestMemory, addGoal, listGoals, updateGoal, addTodo, listTodos, updateTodo } from "./workspace-store.mjs";

function clipNote(note) {
  return note.length > 200 ? note.slice(0, 197) + "..." : note;
}
function clipText(text, max) {
  return text.length > max ? text.slice(0, Math.max(0, max - 35)).trimEnd() + "\n... (trimmed for priming)" : text;
}
function latestHandoff(project) {
  const runs = join(project, "runs");
  if (!existsSync(runs)) return null;
  let entries;
  try {
    entries = readdirSync(runs, { withFileTypes: true });
  } catch {
    return null;
  }
  const dirs = entries
    .filter((entry) => entry.isDirectory() && entry.name.endsWith("-handoff"))
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const name of dirs) {
    const file = join(runs, name, "HANDOFF.md");
    if (!existsSync(file)) continue;
    try {
      return { path: file, text: readFileSync(file, "utf8").trim() };
    } catch {
      return null;
    }
  }
  return null;
}

export function prime(env = process.env, opts = {}) {
  const result = digestMemory({ env });
  const project = opts.project || process.cwd();
  let goals = [];
  try {
    goals = listGoals({ status: "open" }, { env, project }).goals;
  } catch {
    goals = [];
  }
  let todos = [];
  try {
    todos = listTodos({ status: "open" }, { env, project }).todos;
  } catch {
    todos = [];
  }
  const sections = [];
  const handoff = latestHandoff(project);
  if (handoff) {
    sections.push(
      `Factory latest handoff (${handoff.path}). Read it as the starting point for this project; read the file for the full handoff.\n\n${clipText(handoff.text, 2400)}`
    );
  }
  if (result.count) {
    const digest = clipText(result.text, 3000);
    sections.push(`Factory memory digest (${result.path}). Treat it as reference; use memory recall for more.\n\n${digest}`);
  }
  if (goals.length) {
    const shown = goals.slice(0, 20);
    const lines = shown.map((entry) => {
      const parts = [`${entry.objective}`];
      if (entry.nextStep) parts.push(`next: ${clipNote(entry.nextStep)}`);
      if (entry.exitTest) parts.push(`exit: ${clipNote(entry.exitTest)}`);
      if (entry.note) parts.push(`note: ${clipNote(entry.note)}`);
      return `- [${entry.id}] (${entry.status}) ${parts.join(" — ")}`;
    });
    sections.push(
      `Factory goals for ${project} (${goals.length} open). Keep the objective and next step current with goal_update or goal.mjs; mark a goal done only when its exit test is verified.\n\n${lines.join("\n")}${
        goals.length > shown.length ? `\n... and ${goals.length - shown.length} more (goal_list)` : ""
      }`
    );
  }
  if (todos.length) {
    const shown = todos.slice(0, 20);
    const lines = shown.map(
      (entry) => `- [${entry.id}] (${entry.status}) ${entry.title}${entry.note ? ` — ${clipNote(entry.note)}` : ""}`
    );
    sections.push(
      `Factory todos for ${project} (${todos.length} open). Move the item you are working on to in_progress and mark it completed when done with todo_update or todo.mjs.\n\n${lines.join("\n")}${
        todos.length > shown.length ? `\n... and ${todos.length - shown.length} more (todo_list)` : ""
      }`
    );
  }
  if (sections.length === 0) return {};
  return {
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: sections.join("\n\n").slice(0, 9500),
    },
  };
}

function main(argv) {
  if (argv.includes("--check")) {
    const dir = mkdtempSync(join(tmpdir(), "factory-prime-check-"));
    const todoDir = join(dir, "todos");
    const goalDir = join(dir, "goals");
    const env = { FACTORY_MEMORY_DIR: dir, FACTORY_TODO_DIR: todoDir, FACTORY_GOAL_DIR: goalDir };
    try {
      const empty = JSON.stringify(prime({
        FACTORY_MEMORY_DIR: join(dir, "empty"),
        FACTORY_TODO_DIR: join(dir, "empty-todos"),
        FACTORY_GOAL_DIR: join(dir, "empty-goals"),
      }, { project: dir }));
      if (empty !== "{}") throw new Error(`empty store must print {}, got ${empty}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "memory.jsonl"), JSON.stringify({ id: "m-check", scope: "global", kind: "preference", text: "Prefer small checks", createdAt: "2026-01-01T00:00:00.000Z" }) + "\n");
      const out = prime(env, { project: dir });
      const ctx = out.hookSpecificOutput && out.hookSpecificOutput.additionalContext;
      if (out.hookSpecificOutput?.hookEventName !== "SessionStart" || typeof ctx !== "string" || !ctx.includes("Prefer small checks")) {
        throw new Error(`bad hook output: ${JSON.stringify(out)}`);
      }
      const todo = addTodo({ title: "Finish todo feature", note: "verify workflow" }, { env: { FACTORY_TODO_DIR: todoDir }, project: dir });
      const mixed = prime(env, { project: dir });
      const mixedCtx = mixed.hookSpecificOutput && mixed.hookSpecificOutput.additionalContext;
      if (typeof mixedCtx !== "string" || !mixedCtx.includes("Factory todos for") || !mixedCtx.includes("Finish todo feature") || !mixedCtx.includes(todo.id) || !mixedCtx.includes("(pending)")) {
        throw new Error(`prime missed the open todo: ${JSON.stringify(mixed)}`);
      }
      const todoOnly = prime({ FACTORY_MEMORY_DIR: join(dir, "empty-memory"), FACTORY_TODO_DIR: todoDir, FACTORY_GOAL_DIR: join(dir, "empty-goals") }, { project: dir });
      if (!String(todoOnly.hookSpecificOutput?.additionalContext || "").includes("Finish todo feature")) {
        throw new Error(`todo-only priming failed: ${JSON.stringify(todoOnly)}`);
      }
      const goal = addGoal(
        { objective: "Ship portable goals", exitTest: "goal --check exits 0", nextStep: "Wire priming" },
        { env: { FACTORY_GOAL_DIR: goalDir }, project: dir }
      );
      const withGoal = prime(env, { project: dir });
      const goalCtx = withGoal.hookSpecificOutput && withGoal.hookSpecificOutput.additionalContext;
      if (
        typeof goalCtx !== "string" ||
        !goalCtx.includes("Factory goals for") ||
        !goalCtx.includes(goal.id) ||
        !goalCtx.includes("Ship portable goals") ||
        !goalCtx.includes("Wire priming") ||
        !goalCtx.includes("goal --check exits 0")
      ) {
        throw new Error(`prime missed the open goal: ${JSON.stringify(withGoal)}`);
      }
      const goalOnly = prime({ FACTORY_MEMORY_DIR: join(dir, "empty-memory"), FACTORY_TODO_DIR: join(dir, "empty-todos"), FACTORY_GOAL_DIR: goalDir }, { project: dir });
      if (!String(goalOnly.hookSpecificOutput?.additionalContext || "").includes("Ship portable goals")) {
        throw new Error(`goal-only priming failed: ${JSON.stringify(goalOnly)}`);
      }
      const handoffProject = join(dir, "handoff-project");
      mkdirSync(join(handoffProject, "runs", "20261215-handoff"), { recursive: true });
      writeFileSync(join(handoffProject, "runs", "20261215-handoff", "HANDOFF.md"), "# Session handoff\n\nSummary: finished the first API slice\nNext: run the final checks\n");
      const emptyStores = { FACTORY_MEMORY_DIR: join(dir, "empty-memory"), FACTORY_TODO_DIR: join(dir, "empty-todos"), FACTORY_GOAL_DIR: join(dir, "empty-goals") };
      const handoffOut = prime(emptyStores, { project: handoffProject });
      const handoffCtx = handoffOut.hookSpecificOutput && handoffOut.hookSpecificOutput.additionalContext;
      if (typeof handoffCtx !== "string" || !handoffCtx.includes("Factory latest handoff") || !handoffCtx.includes("finished the first API slice") || !handoffCtx.includes("run the final checks") || !handoffCtx.includes("20261215-handoff")) {
        throw new Error(`prime missed the latest handoff: ${JSON.stringify(handoffOut)}`);
      }
      mkdirSync(join(handoffProject, "runs", "20261216-handoff"), { recursive: true });
      writeFileSync(join(handoffProject, "runs", "20261216-handoff", "HANDOFF.md"), "# Session handoff\n\nSummary: newer handoff wins\nNext: verify\n");
      const newer = prime(emptyStores, { project: handoffProject });
      const newerCtx = String(newer.hookSpecificOutput?.additionalContext || "");
      if (!newerCtx.includes("newer handoff wins") || newerCtx.includes("finished the first API slice")) {
        throw new Error(`prime picked the wrong handoff: ${JSON.stringify(newer)}`);
      }
      updateTodo({ id: todo.id, status: "completed" }, { env: { FACTORY_TODO_DIR: todoDir } });
      updateGoal({ id: goal.id, status: "completed" }, { env: { FACTORY_GOAL_DIR: goalDir } });
      const doneOnly = JSON.stringify(prime({ FACTORY_MEMORY_DIR: join(dir, "empty-memory"), FACTORY_TODO_DIR: todoDir, FACTORY_GOAL_DIR: goalDir }, { project: dir }));
      if (doneOnly !== "{}") throw new Error(`completed goals and todos must not prime: ${doneOnly}`);
      const agEmpty = formatOutput("antigravity", {});
      if (JSON.stringify(agEmpty) !== "{}") throw new Error(`antigravity empty output must be {}, got ${JSON.stringify(agEmpty)}`);
      const agOut = formatOutput("antigravity", out);
      if (
        !Array.isArray(agOut.injectSteps) ||
        agOut.injectSteps.length !== 1 ||
        typeof agOut.injectSteps[0]?.systemMessage?.systemMessage !== "string" ||
        !agOut.injectSteps[0].systemMessage.systemMessage.includes("Prefer small checks") ||
        "hookSpecificOutput" in agOut
      ) {
        throw new Error(`bad antigravity output: ${JSON.stringify(agOut)}`);
      }
      console.log("memory-prime --check: ok - empty, memory, goal, todo, handoff, completed and antigravity SessionStart fixtures pass");
      return 0;
    } catch (error) {
      console.error("memory-prime --check: " + error.message);
      return 1;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  try {
    const mode = argv.includes("antigravity") ? "antigravity" : argv.includes("copilot") ? "copilot" : "default";
    let project;
    if (mode === "antigravity") {
      try {
        const raw = readFileSync(0, "utf8");
        const data = raw.trim() ? JSON.parse(raw) : {};
        if (data && typeof data === "object") {
          if (typeof data.cwd === "string" && data.cwd) project = data.cwd;
          else if (Array.isArray(data.workspacePaths) && typeof data.workspacePaths[0] === "string" && data.workspacePaths[0]) project = data.workspacePaths[0];
        }
      } catch {
        // Invalid stdin falls back to process.cwd() in prime().
      }
    }
    const out = prime(process.env, { project });
    process.stdout.write(JSON.stringify(formatOutput(mode, out)) + "\n");
  } catch {
    process.stdout.write("{}\n");
  }
  return 0;
}

export function formatOutput(mode, out) {
  if (!out.hookSpecificOutput) return {};
  const text = out.hookSpecificOutput.additionalContext;
  // Copilot CLI reads additionalContext at the top level, not under hookSpecificOutput.
  if (mode === "copilot") return { additionalContext: text };
  // Antigravity SessionStart expects strict protojson injectSteps.
  if (mode === "antigravity") return { injectSteps: [{ systemMessage: { systemMessage: text } }] };
  return out;
}

if (process.argv[1] && (resolve(process.argv[1]) === fileURLToPath(import.meta.url) || process.argv[1].endsWith("memory-prime.mjs"))) {
  process.exitCode = main(process.argv.slice(2));
}
