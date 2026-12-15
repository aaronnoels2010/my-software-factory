#!/usr/bin/env node
// Store long text outside the context window and retrieve only what is needed.
// Usage:
//   command | node scripts/context.mjs add [--label NAME]
//   node scripts/context.mjs add --file path [--label NAME]
//   node scripts/context.mjs search <query> [--id ID] [--limit N]
//   node scripts/context.mjs show <id> [--offset N] [--lines N]
//   node scripts/context.mjs list
//   node scripts/context.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { addContext, searchContext, getContext, listContext } from "./workspace-store.mjs";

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

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  const cmd = argv[0];
  if (cmd === "add") {
    const file = flag(argv, "--file");
    let text;
    if (file) text = fs.readFileSync(file, "utf8");
    else if (!process.stdin.isTTY) text = fs.readFileSync(0, "utf8");
    if (text === undefined) throw new Error("no input: pipe text, or pass --file <path>");
    const reply = addContext(text, { label: flag(argv, "--label") || "" });
    if (has(argv, "--json")) {
      console.log(JSON.stringify(reply, null, 2));
      return 0;
    }
    console.log(`Stored context ${reply.id}${reply.label ? ` (${reply.label})` : ""}: ${reply.bytes} bytes, ${reply.lines} lines`);
    if (reply.preview) console.log(reply.preview);
    console.log(`hint: ${reply.hint}`);
    return 0;
  }
  if (cmd === "search") {
    const query = argv.slice(1).filter((a, i, arr) => !a.startsWith("--") && !(i > 0 && arr[i - 1].startsWith("--"))).join(" ");
    const reply = searchContext({
      query,
      id: flag(argv, "--id"),
      limit: num(flag(argv, "--limit"), "--limit"),
    });
    if (has(argv, "--json")) {
      console.log(JSON.stringify(reply, null, 2));
      return 0;
    }
    for (const hit of reply.results) console.log(`[${hit.id}:${hit.line}] ${hit.text}`);
    if (reply.hint) console.log(reply.hint);
    return 0;
  }
  if (cmd === "show") {
    const id = argv[1] && !argv[1].startsWith("--") ? argv[1] : flag(argv, "--id");
    const reply = getContext({
      id,
      offset: num(flag(argv, "--offset"), "--offset"),
      lines: num(flag(argv, "--lines"), "--lines"),
    });
    if (has(argv, "--json")) {
      console.log(JSON.stringify(reply, null, 2));
      return 0;
    }
    const lines = reply.text.split(/\r?\n/);
    console.log(`${reply.id} lines ${reply.startLine}-${reply.endLine} of ${reply.totalLines}${reply.truncated ? " (truncated)" : ""}`);
    lines.forEach((line, i) => console.log(`${String(reply.startLine + i).padStart(5)} | ${line}`));
    return 0;
  }
  if (cmd === "list") {
    const reply = listContext({ limit: num(flag(argv, "--limit"), "--limit") });
    if (has(argv, "--json")) {
      console.log(JSON.stringify(reply, null, 2));
      return 0;
    }
    for (const entry of reply.entries) {
      console.log(`${entry.id}  ${String(entry.bytes).padStart(8)}b  ${String(entry.lines).padStart(5)}l  ${entry.label || "-"}`);
    }
    if (reply.entries.length === 0) console.log("No stored context.");
    return 0;
  }
  throw new Error('usage: context.mjs <add|search|show|list> ... (or --check)');
}

function runCheck() {
  const problems = [];
  const check = (label, cond, extra = "") => {
    if (!cond) {
      problems.push(label);
      console.error(`context --check: FAIL ${label} ${extra}`);
    }
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "factory-context-check-"));
  const saved = { FACTORY_CONTEXT_DIR: process.env.FACTORY_CONTEXT_DIR };
  const env = { ...process.env, FACTORY_CONTEXT_DIR: root };
  try {
    const sample = [
      "# Build log",
      "step 1: resolve dependencies",
      "step 2: compile",
      "error: module missing at src/a.ts:10",
      "step 3: run tests",
      "warning: 2 tests skipped",
      ...Array.from({ length: 40 }, (_, i) => `line ${i + 1}: padding text for the slice test`),
      "summary: 0 passed, 1 failed",
    ].join("\n");
    const added = addContext(sample, { label: "build", env });
    check("add returns an id and counts", /^c-/.test(added.id) && added.bytes === Buffer.byteLength(sample) && added.lines === 47, JSON.stringify(added));
    check("preview is bounded and keeps signal lines", added.preview.length <= 1200 && /error: module missing/.test(added.preview) && /summary: 0 passed/.test(added.preview));
    check("preview omits the bulk", added.preview.length < sample.length / 2 && !added.preview.includes("line 8: padding"));

    const found = searchContext({ query: "module missing" }, { env });
    check("search finds a line by query", found.results.length === 1 && found.results[0].line === 4 && /module missing/.test(found.results[0].text), JSON.stringify(found));
    const scoped = searchContext({ query: "module missing", id: added.id }, { env });
    check("search accepts an id", scoped.results.length === 1 && scoped.results[0].id === added.id);
    const empty = searchContext({ query: "zzznotfound" }, { env });
    check("empty search returns a hint", empty.results.length === 0 && /No stored context/.test(empty.hint || ""));

    const slice = getContext({ id: added.id, offset: 3, lines: 3 }, { env });
    check("show returns the requested slice", slice.startLine === 3 && slice.endLine === 5 && /error: module missing/.test(slice.text), JSON.stringify(slice));
    const bounded = getContext({ id: added.id, offset: 1, lines: 200, maxChars: 200 }, { env });
    check("show respects the character cap", bounded.text.length <= 200 && bounded.truncated === true, `${bounded.text.length}`);

    const listed = listContext({ env });
    check("list returns the entry", listed.entries.length === 1 && listed.entries[0].id === added.id);
    let refused = false;
    try {
      getContext({ id: "../memory" }, { env });
    } catch {
      refused = true;
    }
    check("show refuses a path-like id", refused);

    const run = (args, input) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { encoding: "utf8", input, env: { ...env, FACTORY_CONTEXT_DIR: root } });
    const cliAdd = run(["add", "--label", "cli"], "CLI failed here\ngreen line\n");
    const id = (cliAdd.stdout.match(/Stored context (c-[A-Za-z0-9-]+)/) || [])[1];
    check("CLI add reads stdin and prints the id", cliAdd.status === 0 && !!id && /CLI failed here/.test(cliAdd.stdout), cliAdd.stderr);
    const cliSearch = run(["search", "failed", "--id", id]);
    check("CLI search returns the stored line", cliSearch.status === 0 && /CLI failed here/.test(cliSearch.stdout), cliSearch.stderr);
    const cliShow = run(["show", id]);
    check("CLI show prints numbered lines", cliShow.status === 0 && /1 \| CLI failed here/.test(cliShow.stdout), cliShow.stderr);
    const cliMissing = run(["show"]);
    check("CLI fails cleanly without an id", cliMissing.status !== 0);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
    console.error("context --check: FAIL exception", error);
  } finally {
    if (saved.FACTORY_CONTEXT_DIR === undefined) delete process.env.FACTORY_CONTEXT_DIR;
    else process.env.FACTORY_CONTEXT_DIR = saved.FACTORY_CONTEXT_DIR;
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("context --check: ok - add, bounded preview, search, show, list, path guard and CLI fixtures pass");
  return problems.length ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("context.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("context: " + error.message);
    process.exitCode = 1;
  }
}
