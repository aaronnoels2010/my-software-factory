#!/usr/bin/env node
// Persistent goals across sessions, agents and projects. File-backed fallback
// when MCP is unavailable. Usage:
//   node scripts/goal.mjs add <objective> [--exit-test TEXT] [--next TEXT] [--note TEXT]
//   node scripts/goal.mjs list [--status open|active|blocked|completed|all] [--all-projects]
//   node scripts/goal.mjs update <id> [objective] [--objective TEXT] [--exit-test TEXT] [--next TEXT] [--note TEXT] [--status S]
//   node scripts/goal.mjs block <id> [--note TEXT]
//   node scripts/goal.mjs reopen <id>
//   node scripts/goal.mjs done <id> [--note TEXT]
//   node scripts/goal.mjs remove <id>
//   node scripts/goal.mjs clear [--all-projects]
//   node scripts/goal.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { addGoal, listGoals, updateGoal, removeGoal, clearGoals, GOAL_STATUSES } from "./workspace-store.mjs";

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function freeArgs(argv) {
  const withValue = new Set(["--id", "--objective", "--exit-test", "--next", "--note", "--status"]);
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
function formatGoal(entry) {
  const parts = [];
  if (entry.nextStep) parts.push(`next: ${entry.nextStep}`);
  if (entry.exitTest) parts.push(`exit: ${entry.exitTest}`);
  if (entry.note) parts.push(`note: ${entry.note}`);
  return `- [${entry.id}] (${entry.status}): ${entry.objective}${parts.length ? ` — ${parts.join("; ")}` : ""}`;
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  const cmd = argv[0];
  if (cmd === "add") {
    const rest = argv.slice(1);
    let objective = freeArgs(rest).join(" ").trim();
    if (!objective && !process.stdin.isTTY) objective = fs.readFileSync(0, "utf8").trim();
    const entry = addGoal(
      {
        objective,
        exitTest: flag(rest, "--exit-test"),
        nextStep: flag(rest, "--next"),
        note: flag(rest, "--note"),
      },
      { env: process.env }
    );
    if (has(rest, "--json")) console.log(JSON.stringify(entry, null, 2));
    else console.log(`Added ${entry.id}: ${entry.objective}`);
    return 0;
  }
  if (cmd === "list") {
    const rest = argv.slice(1);
    const reply = listGoals(
      { status: flag(rest, "--status") || "open", allProjects: has(rest, "--all-projects") || has(rest, "--all") },
      { env: process.env }
    );
    if (has(rest, "--json")) {
      console.log(JSON.stringify(reply, null, 2));
      return 0;
    }
    if (reply.goals.length === 0) {
      console.log("No goals.");
      return 0;
    }
    console.log(`${reply.total} goal(s) for ${reply.project}:`);
    for (const entry of reply.goals) console.log(formatGoal(entry));
    return 0;
  }
  if (cmd === "update" || cmd === "edit") {
    const rest = argv.slice(1);
    const positional = freeArgs(rest);
    let id = flag(rest, "--id");
    if (!id && positional.length) id = positional.shift();
    const rawObjective = flag(rest, "--objective");
    const objective = rawObjective !== undefined ? rawObjective : positional.length ? positional.join(" ").trim() : undefined;
    const rawExit = flag(rest, "--exit-test");
    const rawNext = flag(rest, "--next");
    const rawNote = flag(rest, "--note");
    const entry = updateGoal(
      {
        id,
        ...(objective !== undefined ? { objective } : {}),
        ...(rawExit !== undefined ? { exitTest: rawExit } : {}),
        ...(rawNext !== undefined ? { nextStep: rawNext } : {}),
        ...(rawNote !== undefined ? { note: rawNote } : {}),
        status: flag(rest, "--status"),
      },
      { env: process.env }
    );
    if (has(rest, "--json")) console.log(JSON.stringify(entry, null, 2));
    else console.log(`Updated ${entry.id} (${entry.status}): ${entry.objective}`);
    return 0;
  }
  if (cmd === "block" || cmd === "reopen" || cmd === "done") {
    const rest = argv.slice(1);
    const id = flag(rest, "--id") || freeArgs(rest)[0];
    const status = cmd === "block" ? "blocked" : cmd === "done" ? "completed" : "active";
    const rawNote = flag(rest, "--note");
    const entry = updateGoal({ id, status, ...(rawNote !== undefined ? { note: rawNote } : {}) }, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(entry, null, 2));
    else console.log(`Updated ${entry.id} (${entry.status}): ${entry.objective}`);
    return 0;
  }
  if (cmd === "remove" || cmd === "delete") {
    const rest = argv.slice(1);
    const id = flag(rest, "--id") || freeArgs(rest)[0];
    const reply = removeGoal({ id }, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Removed ${reply.removed} (${reply.remaining} remaining)`);
    return 0;
  }
  if (cmd === "clear") {
    const rest = argv.slice(1);
    const reply = clearGoals({ allProjects: has(rest, "--all-projects") || has(rest, "--all") }, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Cleared ${reply.removed} completed goal(s) (${reply.remaining} remaining)`);
    return 0;
  }
  throw new Error("usage: goal.mjs <add|list|update|block|reopen|done|remove|clear> ... (or --check)");
}

function runCheck() {
  const problems = [];
  const check = (label, cond, extra = "") => {
    if (!cond) {
      problems.push(label);
      console.error(`goal --check: FAIL ${label} ${extra}`);
    }
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "factory-goal-check-"));
  const env = { ...process.env, FACTORY_GOAL_DIR: root };
  const projectA = path.join(root, "project-a");
  const projectB = path.join(root, "project-b");
  try {
    check("empty store lists no goals", listGoals({}, { env, project: projectA }).total === 0);
    const first = addGoal({ objective: "Ship portable goals", exitTest: "goal --check exits 0", nextStep: "Add store", note: "phase 1" }, { env, project: projectA });
    check("add creates an active project goal", /^g-[0-9a-f]+$/.test(first.id) && first.status === "active" && first.project === projectA && first.exitTest === "goal --check exits 0" && first.nextStep === "Add store" && first.note === "phase 1");
    const second = addGoal({ objective: "Second goal" }, { env, project: projectA });
    const other = addGoal({ objective: "Other project goal" }, { env, project: projectB });
    const openA = listGoals({}, { env, project: projectA });
    check("list is project scoped and open by default", openA.total === 2 && openA.goals.every((g) => g.id !== other.id));

    const blocked = updateGoal({ id: first.id, status: "blocked" }, { env });
    check("block moves a goal to blocked", blocked.status === "blocked" && blocked.completedAt === undefined);
    check("blocked goal still lists as open", listGoals({}, { env, project: projectA }).total === 2);
    const completed = updateGoal({ id: first.id, status: "completed" }, { env });
    check("complete sets completedAt", completed.status === "completed" && typeof completed.completedAt === "string");
    check("open list hides completed goals", listGoals({}, { env, project: projectA }).total === 1);
    check("completed filter returns completed goals", listGoals({ status: "completed" }, { env, project: projectA }).goals.some((g) => g.id === first.id));
    check("all statuses include completed goals", listGoals({ status: "all" }, { env, project: projectA }).total === 2);
    const allProjects = listGoals({ status: "all", allProjects: true }, { env, project: projectA });
    check("allProjects includes other projects", allProjects.goals.some((g) => g.id === other.id));

    const edited = updateGoal({ id: second.id, objective: "More portable goals", exitTest: "tests pass", nextStep: "Wire MCP" }, { env });
    check("update changes objective, exit test and next step", edited.objective === "More portable goals" && edited.exitTest === "tests pass" && edited.nextStep === "Wire MCP");
    const clearedExit = updateGoal({ id: second.id, exitTest: "", note: "" }, { env });
    check("empty optional fields clear them", clearedExit.exitTest === undefined && clearedExit.note === undefined);
    const reopened = updateGoal({ id: first.id, status: "active" }, { env });
    check("reopening drops completedAt", reopened.status === "active" && reopened.completedAt === undefined);

    const lines = fs.readFileSync(path.join(root, "goals.jsonl"), "utf8").trim().split("\n");
    check("store is valid JSONL", lines.length === 3 && lines.every((line) => JSON.parse(line).id));

    let refused = false;
    try {
      addGoal({ objective: "" }, { env });
    } catch {
      refused = true;
    }
    check("empty objective is refused", refused);
    refused = false;
    try {
      updateGoal({ id: second.id, status: "nope" }, { env });
    } catch {
      refused = true;
    }
    check("bad status is refused", refused);
    check("statuses are documented", GOAL_STATUSES.includes("active") && GOAL_STATUSES.includes("completed"));

    const cli = (args) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { encoding: "utf8", env: { ...env, FACTORY_GOAL_DIR: root } });
    const cliAdd = cli(["add", "Ship goal CLI", "--exit-test", "CLI done", "--next", "Test CLI", "--json"]);
    check("CLI add works", cliAdd.status === 0 && JSON.parse(cliAdd.stdout).objective === "Ship goal CLI", cliAdd.stderr);
    const cliId = cliAdd.status === 0 ? JSON.parse(cliAdd.stdout).id : "";
    const cliList = cli(["list"]);
    check("CLI list prints open goals", cliList.status === 0 && cliList.stdout.includes(cliId) && cliList.stdout.includes("Ship goal CLI"), cliList.stderr);
    const cliUpdate = cli(["update", cliId, "--next", "Run checks", "--json"]);
    check("CLI update changes next step", cliUpdate.status === 0 && JSON.parse(cliUpdate.stdout).nextStep === "Run checks", cliUpdate.stderr);
    const cliBlock = cli(["block", cliId, "--note", "waiting"]);
    check("CLI block marks blocked", cliBlock.status === 0 && /blocked/.test(cliBlock.stdout), cliBlock.stderr);
    const cliReopen = cli(["reopen", cliId]);
    check("CLI reopen marks active", cliReopen.status === 0 && /active/.test(cliReopen.stdout), cliReopen.stderr);
    const cliDone = cli(["done", cliId]);
    check("CLI done completes a goal", cliDone.status === 0 && /completed/.test(cliDone.stdout), cliDone.stderr);
    const cliBad = cli(["update", cliId, "--status", "nope"]);
    check("CLI rejects a bad status", cliBad.status !== 0);

    const clearedDone = clearGoals({}, { env, project: process.cwd() });
    check("clear drops completed goals only", clearedDone.removed === 1 && listGoals({ status: "all", allProjects: true }, { env }).goals.some((g) => g.id === second.id));
    const toRemove = addGoal({ objective: "Remove me" }, { env, project: projectA });
    const removed = removeGoal({ id: toRemove.id }, { env });
    check("remove deletes a goal", removed.removed === toRemove.id && !listGoals({ status: "all", allProjects: true }, { env }).goals.some((g) => g.id === toRemove.id));
    let missingRemove = false;
    try {
      removeGoal({ id: toRemove.id }, { env });
    } catch {
      missingRemove = true;
    }
    check("remove refuses an unknown id", missingRemove);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
    console.error("goal --check: FAIL exception", error);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("goal --check: ok - add, list, project isolation, statuses, update, remove, clear, JSONL and CLI fixtures pass");
  return problems.length ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("goal.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("goal: " + error.message);
    process.exitCode = 1;
  }
}
