#!/usr/bin/env node
// SessionStart hook output: refresh the global memory digest and print it plus
// open todos for this folder as additionalContext. Claude Code, Codex and Gemini
// hook events accept this JSON; an empty store prints {} so the hook stays silent.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { digestMemory, addTodo, listTodos, updateTodo } from "./workspace-store.mjs";

function clipNote(note) {
  return note.length > 200 ? note.slice(0, 197) + "..." : note;
}

export function prime(env = process.env, opts = {}) {
  const result = digestMemory({ env });
  const project = opts.project || process.cwd();
  let todos = [];
  try {
    todos = listTodos({ status: "open" }, { env, project }).todos;
  } catch {
    todos = [];
  }
  const sections = [];
  if (result.count) {
    sections.push(`Factory memory digest (${result.path}). Treat it as reference; use memory recall for more.\n\n${result.text}`);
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
    const env = { FACTORY_MEMORY_DIR: dir, FACTORY_TODO_DIR: todoDir };
    try {
      const empty = JSON.stringify(prime({ FACTORY_MEMORY_DIR: join(dir, "empty"), FACTORY_TODO_DIR: join(dir, "empty-todos") }, { project: dir }));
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
      const todoOnly = prime({ FACTORY_MEMORY_DIR: join(dir, "empty-memory"), FACTORY_TODO_DIR: todoDir }, { project: dir });
      if (!String(todoOnly.hookSpecificOutput?.additionalContext || "").includes("Finish todo feature")) {
        throw new Error(`todo-only priming failed: ${JSON.stringify(todoOnly)}`);
      }
      updateTodo({ id: todo.id, status: "completed" }, { env: { FACTORY_TODO_DIR: todoDir } });
      const doneOnly = JSON.stringify(prime({ FACTORY_MEMORY_DIR: join(dir, "empty-memory"), FACTORY_TODO_DIR: todoDir }, { project: dir }));
      if (doneOnly !== "{}") throw new Error(`completed todos must not prime: ${doneOnly}`);
      console.log("memory-prime --check: ok - empty, memory, todo and completed-todo SessionStart fixtures pass");
      return 0;
    } catch (error) {
      console.error("memory-prime --check: " + error.message);
      return 1;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  try {
    process.stdout.write(JSON.stringify(prime(process.env)) + "\n");
  } catch {
    process.stdout.write("{}\n");
  }
  return 0;
}

if (process.argv[1] && (resolve(process.argv[1]) === fileURLToPath(import.meta.url) || process.argv[1].endsWith("memory-prime.mjs"))) {
  process.exitCode = main(process.argv.slice(2));
}
