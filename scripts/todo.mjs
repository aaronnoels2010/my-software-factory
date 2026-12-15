#!/usr/bin/env node
// Persistent todo list across sessions, agents and projects. File-backed fallback
// when MCP is unavailable. Usage:
//   node scripts/todo.mjs add <title> [--note TEXT]
//   node scripts/todo.mjs list [--status open|pending|in_progress|blocked|completed|all] [--all-projects]
//   node scripts/todo.mjs update <id> [title] [--title TEXT] [--status S] [--note TEXT]
//   node scripts/todo.mjs start <id> [--note TEXT]
//   node scripts/todo.mjs done <id> [--note TEXT]
//   node scripts/todo.mjs block <id> [--note TEXT]
//   node scripts/todo.mjs remove <id>
//   node scripts/todo.mjs clear [--all-projects]
//   node scripts/todo.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { addTodo, listTodos, updateTodo, removeTodo, clearTodos, TODO_STATUSES } from "./workspace-store.mjs";

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function freeArgs(argv) {
  const withValue = new Set(["--id", "--title", "--status", "--note"]);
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

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  const cmd = argv[0];
  if (cmd === "add") {
    const rest = argv.slice(1);
    let title = freeArgs(rest).join(" ").trim();
    if (!title && !process.stdin.isTTY) title = fs.readFileSync(0, "utf8").trim();
    const entry = addTodo({ title, note: flag(rest, "--note") }, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(entry, null, 2));
    else console.log(`Added ${entry.id}: ${entry.title}`);
    return 0;
  }
  if (cmd === "list") {
    const rest = argv.slice(1);
    const reply = listTodos(
      { status: flag(rest, "--status") || "open", allProjects: has(rest, "--all-projects") || has(rest, "--all") },
      { env: process.env }
    );
    if (has(rest, "--json")) {
      console.log(JSON.stringify(reply, null, 2));
      return 0;
    }
    if (reply.todos.length === 0) {
      console.log("No todos.");
      return 0;
    }
    console.log(`${reply.total} todo(s) for ${reply.project}:`);
    for (const entry of reply.todos) {
      console.log(`- [${entry.id}] ${entry.status}: ${entry.title}${entry.note ? ` — ${entry.note}` : ""}`);
    }
    return 0;
  }
  if (cmd === "update" || cmd === "edit") {
    const rest = argv.slice(1);
    const positional = freeArgs(rest);
    let id = flag(rest, "--id");
    if (!id && positional.length) id = positional.shift();
    const rawTitle = flag(rest, "--title");
    const title = rawTitle !== undefined ? rawTitle : positional.length ? positional.join(" ").trim() : undefined;
    const rawNote = flag(rest, "--note");
    const entry = updateTodo(
      {
        id,
        ...(title !== undefined ? { title } : {}),
        status: flag(rest, "--status"),
        ...(rawNote !== undefined ? { note: rawNote } : {}),
      },
      { env: process.env }
    );
    if (has(rest, "--json")) console.log(JSON.stringify(entry, null, 2));
    else console.log(`Updated ${entry.id} (${entry.status}): ${entry.title}`);
    return 0;
  }
  if (cmd === "start" || cmd === "done" || cmd === "block") {
    const rest = argv.slice(1);
    const id = flag(rest, "--id") || freeArgs(rest)[0];
    const status = cmd === "start" ? "in_progress" : cmd === "done" ? "completed" : "blocked";
    const rawNote = flag(rest, "--note");
    const entry = updateTodo({ id, status, ...(rawNote !== undefined ? { note: rawNote } : {}) }, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(entry, null, 2));
    else console.log(`Updated ${entry.id} (${entry.status}): ${entry.title}`);
    return 0;
  }
  if (cmd === "remove" || cmd === "delete") {
    const rest = argv.slice(1);
    const id = flag(rest, "--id") || freeArgs(rest)[0];
    const reply = removeTodo({ id }, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Removed ${reply.removed} (${reply.remaining} remaining)`);
    return 0;
  }
  if (cmd === "clear") {
    const rest = argv.slice(1);
    const reply = clearTodos({ allProjects: has(rest, "--all-projects") || has(rest, "--all") }, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Cleared ${reply.removed} completed todo(s) (${reply.remaining} remaining)`);
    return 0;
  }
  throw new Error("usage: todo.mjs <add|list|update|start|done|block|remove|clear> ... (or --check)");
}

function runCheck() {
  const problems = [];
  const check = (label, cond, extra = "") => {
    if (!cond) {
      problems.push(label);
      console.error(`todo --check: FAIL ${label} ${extra}`);
    }
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "factory-todo-check-"));
  const env = { ...process.env, FACTORY_TODO_DIR: root };
  const projectA = path.join(root, "project-a");
  const projectB = path.join(root, "project-b");
  try {
    check("empty store lists no todos", listTodos({}, { env, project: projectA }).total === 0);
    const first = addTodo({ title: "Write design", note: "cover storage" }, { env, project: projectA });
    check("add creates a pending project todo", /^t-[0-9a-f]+$/.test(first.id) && first.status === "pending" && first.project === projectA && first.note === "cover storage");
    const second = addTodo({ title: "Run checks" }, { env, project: projectA });
    const other = addTodo({ title: "Other project task" }, { env, project: projectB });
    const openA = listTodos({}, { env, project: projectA });
    check("list is project scoped and status ordered", openA.total === 2 && openA.todos.every((t) => t.id !== other.id));

    const started = updateTodo({ id: first.id, status: "in_progress" }, { env });
    check("start moves a todo to in_progress", started.status === "in_progress" && started.completedAt === undefined);
    const openSorted = listTodos({}, { env, project: projectA });
    check("in_progress sorts before pending", openSorted.todos[0].id === first.id);
    const completed = updateTodo({ id: first.id, status: "completed" }, { env });
    check("complete sets completedAt", completed.status === "completed" && typeof completed.completedAt === "string");
    check("open list hides completed todos", listTodos({}, { env, project: projectA }).total === 1);
    check("completed filter returns completed todos", listTodos({ status: "completed" }, { env, project: projectA }).todos.some((t) => t.id === first.id));
    check("all statuses include completed todos", listTodos({ status: "all" }, { env, project: projectA }).total === 2);
    const allProjects = listTodos({ status: "all", allProjects: true }, { env, project: projectA });
    check("allProjects includes other projects", allProjects.todos.some((t) => t.id === other.id));

    const edited = updateTodo({ id: second.id, title: "Run full checks", note: "after edits" }, { env });
    check("update changes title and note", edited.title === "Run full checks" && edited.note === "after edits");
    const cleared = updateTodo({ id: second.id, note: "" }, { env });
    check("empty note clears the note", cleared.note === undefined);
    const blocked = updateTodo({ id: second.id, status: "blocked" }, { env });
    check("blocked status is stored", blocked.status === "blocked");
    const reopened = updateTodo({ id: first.id, status: "pending" }, { env });
    check("reopening drops completedAt", reopened.status === "pending" && reopened.completedAt === undefined);

    const lines = fs.readFileSync(path.join(root, "todos.jsonl"), "utf8").trim().split("\n");
    check("store is valid JSONL", lines.length === 3 && lines.every((line) => JSON.parse(line).id));

    let refused = false;
    try {
      addTodo({ title: "" }, { env });
    } catch {
      refused = true;
    }
    check("empty title is refused", refused);
    refused = false;
    try {
      updateTodo({ id: second.id, status: "nope" }, { env });
    } catch {
      refused = true;
    }
    check("bad status is refused", refused);
    check("statuses are documented", TODO_STATUSES.includes("in_progress") && TODO_STATUSES.includes("completed"));

    const cli = (args) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { encoding: "utf8", env: { ...env, FACTORY_TODO_DIR: root } });
    const cliAdd = cli(["add", "Ship feature", "--note", "verify", "--json"]);
    check("CLI add works", cliAdd.status === 0 && JSON.parse(cliAdd.stdout).title === "Ship feature", cliAdd.stderr);
    const cliId = cliAdd.status === 0 ? JSON.parse(cliAdd.stdout).id : "";
    const cliStart = cli(["start", cliId]);
    check("CLI start moves to in_progress", cliStart.status === 0 && /in_progress/.test(cliStart.stdout), cliStart.stderr);
    const cliList = cli(["list"]);
    check("CLI list prints open todos", cliList.status === 0 && cliList.stdout.includes(cliId) && cliList.stdout.includes("Ship feature"), cliList.stderr);
    const cliDone = cli(["done", cliId]);
    check("CLI done completes a todo", cliDone.status === 0 && /completed/.test(cliDone.stdout), cliDone.stderr);
    const cliUpdate = cli(["update", cliId, "--title", "Shipped", "--status", "pending", "--json"]);
    check("CLI update changes fields", cliUpdate.status === 0 && JSON.parse(cliUpdate.stdout).title === "Shipped" && JSON.parse(cliUpdate.stdout).status === "pending", cliUpdate.stderr);
    const cliBad = cli(["update", cliId, "--status", "nope"]);
    check("CLI rejects a bad status", cliBad.status !== 0);

    updateTodo({ id: cliId, status: "completed" }, { env });
    const clearedDone = clearTodos({}, { env, project: process.cwd() });
    check("clear drops completed todos only", clearedDone.removed === 1 && clearedDone.remaining >= 3 && listTodos({ status: "all", allProjects: true }, { env }).todos.some((t) => t.id === second.id));
    const toRemove = addTodo({ title: "Remove me" }, { env, project: projectA });
    const removed = removeTodo({ id: toRemove.id }, { env });
    check("remove deletes a todo", removed.removed === toRemove.id && !listTodos({ status: "all", allProjects: true }, { env }).todos.some((t) => t.id === toRemove.id));
    let missingRemove = false;
    try {
      removeTodo({ id: toRemove.id }, { env });
    } catch {
      missingRemove = true;
    }
    check("remove refuses an unknown id", missingRemove);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
    console.error("todo --check: FAIL exception", error);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("todo --check: ok - add, list, project isolation, statuses, update, remove, clear, JSONL and CLI fixtures pass");
  return problems.length ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("todo.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("todo: " + error.message);
    process.exitCode = 1;
  }
}
