#!/usr/bin/env node
// Persistent memory across sessions, agents and projects. File-backed fallback
// when MCP is unavailable. Usage:
//   node scripts/memory.mjs remember <text> [--kind fact|preference|decision|learning|note]
//        [--scope global|project] [--tags a,b]
//   node scripts/memory.mjs recall [query] [--scope all|global|project] [--kind K] [--limit N]
//   node scripts/memory.mjs list [--scope all|global|project] [--limit N]
//   node scripts/memory.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { remember, recall } from "./workspace-store.mjs";

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function num(value, name) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n)) throw new Error(`${name} must be an integer`);
  return n;
}
function freeArgs(argv) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      i++;
      continue;
    }
    out.push(argv[i]);
  }
  return out;
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  const cmd = argv[0];
  if (cmd === "remember" || cmd === "add") {
    const rest = argv.slice(1);
    let text = freeArgs(rest).join(" ").trim();
    if (!text && !process.stdin.isTTY) text = fs.readFileSync(0, "utf8").trim();
    const entry = remember(
      {
        text,
        kind: flag(rest, "--kind") || "note",
        scope: flag(rest, "--scope") || "global",
        tags: flag(rest, "--tags") || "",
      },
      { env: process.env }
    );
    if (has(rest, "--json")) console.log(JSON.stringify(entry, null, 2));
    else console.log(`${entry.duplicate ? "Already stored" : "Stored"} ${entry.id} (${entry.kind}, ${entry.scope})`);
    return 0;
  }
  if (cmd === "recall" || cmd === "search" || cmd === "list") {
    const rest = argv.slice(1);
    const query = cmd === "list" ? "" : freeArgs(rest).join(" ");
    const reply = recall(
      {
        query,
        scope: flag(rest, "--scope") || "all",
        kind: flag(rest, "--kind"),
        limit: num(flag(rest, "--limit"), "--limit"),
      },
      { env: process.env }
    );
    if (has(rest, "--json")) {
      console.log(JSON.stringify(reply, null, 2));
      return 0;
    }
    if (reply.results.length === 0) {
      console.log("No memory matched.");
      return 0;
    }
    console.log(`Recalled ${reply.count} of ${reply.total} (${reply.results.length} shown):`);
    for (const entry of reply.results) {
      const tags = entry.tags.length ? ` #${entry.tags.join(" #")}` : "";
      console.log(`- [${entry.id}] (${entry.kind}, ${entry.scope}) ${entry.text}${tags}`);
    }
    return 0;
  }
  throw new Error('usage: memory.mjs <remember|recall|list> ... (or --check)');
}

function runCheck() {
  const problems = [];
  const check = (label, cond, extra = "") => {
    if (!cond) {
      problems.push(label);
      console.error(`memory --check: FAIL ${label} ${extra}`);
    }
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "factory-memory-check-"));
  const env = { ...process.env, FACTORY_MEMORY_DIR: root };
  const projectA = path.join(root, "project-a");
  const projectB = path.join(root, "project-b");
  try {
    const global = remember({ text: "User prefers concise reports", kind: "preference", tags: ["style"] }, { env, project: projectA });
    check("remember writes a global entry", /^m-/.test(global.id) && global.scope === "global" && global.duplicate === false);
    const duplicate = remember({ text: "  user prefers concise reports ", kind: "preference" }, { env, project: projectB });
    check("identical text deduplicates", duplicate.duplicate === true && duplicate.id === global.id);
    const a = remember({ text: "Project A uses pnpm", kind: "fact", scope: "project" }, { env, project: projectA });
    remember({ text: "Project B uses npm", kind: "fact", scope: "project" }, { env, project: projectB });

    const fromA = recall({ scope: "all" }, { env, project: projectA });
    check("project A sees its own project memory and global memory", fromA.results.some((r) => r.id === a.id) && fromA.results.some((r) => r.id === global.id), JSON.stringify(fromA.results.map((r) => r.text)));
    check("project A does not see project B memory", !fromA.results.some((r) => r.text.includes("Project B")));
    const fromB = recall({ scope: "all" }, { env, project: projectB });
    check("project B does not see project A memory", !fromB.results.some((r) => r.id === a.id));
    const globalOnly = recall({ query: "concise", scope: "global" }, { env, project: projectB });
    check("scope global returns global memory", globalOnly.results.length === 1 && globalOnly.results[0].id === global.id);
    const kindOnly = recall({ kind: "preference" }, { env, project: projectB });
    check("kind filter works", kindOnly.results.length === 1 && kindOnly.results[0].kind === "preference");
    const limited = recall({ scope: "all", limit: 1 }, { env, project: projectA });
    check("limit bounds results", limited.count === 1 && limited.results.length === 1);

    const lines = fs.readFileSync(path.join(root, "memory.jsonl"), "utf8").trim().split("\n");
    check("store is valid JSONL", lines.length === 3 && lines.every((l) => JSON.parse(l).id));
    let refused = false;
    try {
      remember({ text: "" }, { env });
    } catch {
      refused = true;
    }
    check("empty memory text is refused", refused);

    const cli = (args, input) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { encoding: "utf8", input, env: { ...env, FACTORY_MEMORY_DIR: root } });
    const cliAdd = cli(["remember", "Always run checks before reporting done", "--kind", "learning", "--scope", "global"]);
    check("CLI remember works", cliAdd.status === 0 && /Stored m-/.test(cliAdd.stdout), cliAdd.stderr);
    const cliRecall = cli(["recall", "checks", "--scope", "global"]);
    check("CLI recall finds the entry", cliRecall.status === 0 && /Always run checks/.test(cliRecall.stdout), cliRecall.stderr);
    const cliList = cli(["list", "--scope", "global"]);
    check("CLI list works", cliList.status === 0 && /Recalled/.test(cliList.stdout), cliList.stderr);
    const cliBad = cli(["remember", "x", "--scope", "nope"]);
    check("CLI rejects a bad scope", cliBad.status !== 0);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
    console.error("memory --check: FAIL exception", error);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("memory --check: ok - remember, dedupe, scope isolation, filters, JSONL and CLI fixtures pass");
  return problems.length ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("memory.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("memory: " + error.message);
    process.exitCode = 1;
  }
}
