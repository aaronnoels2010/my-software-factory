#!/usr/bin/env node
// Store long text outside the context window and retrieve only what is needed.
// Usage:
//   command | node scripts/context.mjs add [--label NAME] [--ttl DAYS]
//   node scripts/context.mjs add --file path [--label NAME] [--ttl DAYS]
//   node scripts/context.mjs search <query> [--id ID] [--limit N]
//   node scripts/context.mjs show <id> [--offset N] [--lines N]
//   node scripts/context.mjs list
//   node scripts/context.mjs run [--label NAME] [--ttl DAYS] -- <command...>
//   node scripts/context.mjs prune [--expired] [--older-than 30d] [--max-bytes 10mb]
//   node scripts/context.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { addContext, searchContext, getContext, listContext, pruneContext } from "./workspace-store.mjs";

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
function parseDays(value, name) {
  if (value === undefined) return undefined;
  const match = String(value).trim().match(/^(\d+(?:\.\d+)?)d?$/i);
  if (!match) throw new Error(`${name} must be a number of days, e.g. 30 or 30d`);
  return Number(match[1]);
}
function parseSize(value, name) {
  if (value === undefined) return undefined;
  const match = String(value).trim().match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/i);
  if (!match) throw new Error(`${name} must be a size like 1048576 or 10mb`);
  const mult = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[(match[2] || "b").toLowerCase()];
  return Math.floor(Number(match[1]) * mult);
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
    const ttlRaw = flag(argv, "--ttl");
    const reply = addContext(text, {
      label: flag(argv, "--label") || "",
      ttlDays: ttlRaw === undefined ? undefined : parseDays(ttlRaw, "--ttl"),
    });
    if (has(argv, "--json")) {
      console.log(JSON.stringify(reply, null, 2));
      return 0;
    }
    console.log(`Stored context ${reply.id}${reply.label ? ` (${reply.label})` : ""}: ${reply.bytes} bytes, ${reply.lines} lines${reply.redacted ? ` (${reply.redacted} secret value(s) redacted)` : ""}`);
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
  if (cmd === "run") {
    const dash = argv.indexOf("--");
    const optionArgs = dash >= 0 ? argv.slice(1, dash) : argv.slice(1);
    const command = dash >= 0 ? argv.slice(dash + 1) : [];
    if (command.length === 0) throw new Error("usage: context.mjs run [--label NAME] -- <command...>");
    const label = flag(optionArgs, "--label") || command.join(" ").slice(0, 80);
    const result = spawnSync(command[0], command.slice(1), {
      encoding: "utf8",
      maxBuffer: 6 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (result.error) throw new Error(`failed to run ${command[0]}: ${result.error.message}`);
    const parts = [];
    if (result.stdout) parts.push(result.stdout.trimEnd());
    if (result.stderr) parts.push((result.stdout ? "--- stderr ---\n" : "") + result.stderr.trimEnd());
    const body = parts.join("\n") || "(no output)";
    const ttlRaw = flag(optionArgs, "--ttl");
    const reply = addContext(body, { label, ttlDays: ttlRaw === undefined ? undefined : parseDays(ttlRaw, "--ttl") });
    const statusText = result.signal ? `signal ${result.signal}` : `exit ${result.status}`;
    if (has(optionArgs, "--json")) console.log(JSON.stringify({ ...reply, exitCode: result.status, signal: result.signal }, null, 2));
    else {
      console.log(`Command ${statusText}; stored context ${reply.id}${reply.label ? ` (${reply.label})` : ""}: ${reply.bytes} bytes, ${reply.lines} lines${reply.redacted ? ` (${reply.redacted} secret value(s) redacted)` : ""}`);
      if (reply.preview) console.log(reply.preview);
      console.log(`hint: ${reply.hint}`);
    }
    return result.status === null ? 1 : result.status;
  }
  if (cmd === "prune") {
    const reply = pruneContext({
      expired: has(argv, "--expired"),
      olderThanDays: parseDays(flag(argv, "--older-than"), "--older-than"),
      maxBytes: parseSize(flag(argv, "--max-bytes"), "--max-bytes"),
    });
    if (has(argv, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Pruned ${reply.removed} context entries (${reply.bytesFreed} bytes freed); ${reply.kept} kept (${reply.keptBytes} bytes)`);
    return 0;
  }
  throw new Error('usage: context.mjs <add|search|show|list|run|prune> ... (or --check)');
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
    const cliRun = run(["run", "--label", "cmd", "--", process.execPath, "-e", "console.log('run failed: boom'); console.error('stderr detail')"]);
    const runId = (cliRun.stdout.match(/stored context (c-[A-Za-z0-9-]+)/) || [])[1];
    check("CLI run stores command output with a summary", cliRun.status === 0 && !!runId && /run failed: boom/.test(cliRun.stdout) && /stderr detail/.test(cliRun.stdout), cliRun.stderr);
    const cliRunExit = run(["run", "--", process.execPath, "-e", "console.log('bad output'); process.exit(3)"]);
    check("CLI run propagates the command exit code", cliRunExit.status === 3 && /stored context c-/.test(cliRunExit.stdout) && /bad output/.test(cliRunExit.stdout), `${cliRunExit.status} ${cliRunExit.stderr}`);
    const cliRunBad = run(["run"]);
    check("CLI run requires a command", cliRunBad.status !== 0);

    const pruneDir = path.join(root, "prune");
    const pruneEnv = { ...env, FACTORY_CONTEXT_DIR: pruneDir };
    const old1 = addContext("old one", { label: "old", env: pruneEnv });
    const old2 = addContext("old two", { label: "old2", env: pruneEnv });
    const fresh = addContext("fresh", { label: "fresh", env: pruneEnv });
    const editEntry = (id, mutate) => {
      const f = path.join(pruneDir, id + ".json");
      const entry = JSON.parse(fs.readFileSync(f, "utf8"));
      mutate(entry);
      fs.writeFileSync(f, JSON.stringify(entry));
    };
    for (const id of [old1.id, old2.id]) editEntry(id, (e) => { e.createdAt = new Date(Date.now() - 40 * 86400000).toISOString(); });
    const prunedOld = pruneContext({ olderThanDays: 30 }, { env: pruneEnv });
    check("prune by age removes old entries", prunedOld.removed === 2 && prunedOld.kept === 1 && listContext({ env: pruneEnv }).entries.length === 1, JSON.stringify(prunedOld));
    const bigA = addContext("a".repeat(200), { label: "a", env: pruneEnv });
    const bigB = addContext("b".repeat(100), { label: "b", env: pruneEnv });
    const now = Date.now();
    editEntry(fresh.id, (e) => { e.createdAt = new Date(now - 20000).toISOString(); });
    editEntry(bigA.id, (e) => { e.createdAt = new Date(now - 10000).toISOString(); });
    editEntry(bigB.id, (e) => { e.createdAt = new Date(now).toISOString(); });
    const prunedSize = pruneContext({ maxBytes: 110 }, { env: pruneEnv });
    check("prune by size cap keeps newest entries within the budget", prunedSize.removed === 1 && prunedSize.kept === 2 && prunedSize.keptBytes <= 110 && !fs.existsSync(path.join(pruneDir, bigA.id + ".json")) && fs.existsSync(path.join(pruneDir, bigB.id + ".json")), JSON.stringify(prunedSize));
    const cliPrune = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "prune", "--max-bytes", "1"], { encoding: "utf8", env: { ...env, FACTORY_CONTEXT_DIR: pruneDir } });
    check("CLI prune accepts --max-bytes", cliPrune.status === 0 && /Pruned 2 context entries/.test(cliPrune.stdout), cliPrune.stderr);
    const cliPruneArgs = run(["prune"]);
    check("CLI prune requires a limit", cliPruneArgs.status !== 0);

    const guardEnvRoot = path.join(root, "guard");
    const guardEnv = { ...env, FACTORY_CONTEXT_DIR: guardEnvRoot };
    const secretText = "request failed password=hunter2 api_key=sk-abcdefghijklmnopqrstuvwxyz123456";
    const guarded = addContext(secretText, { label: "secret-log", env: guardEnv });
    const guardedFile = fs.readFileSync(path.join(guardEnvRoot, guarded.id + ".json"), "utf8");
    check("context add redacts secrets before writing", guarded.redacted === 2 && !guardedFile.includes("hunter2") && !guardedFile.includes("sk-abcdefghijklmnopqrstuvwxyz") && guardedFile.includes("[REDACTED:"), guardedFile);
    const cliRedact = run(["add", "--label", "cli-secret"], "password=hunter2\n");
    check("CLI add reports redaction", cliRedact.status === 0 && /secret value\(s\) redacted/.test(cliRedact.stdout) && !cliRedact.stdout.includes("hunter2"), cliRedact.stdout + cliRedact.stderr);

    const ttlRoot = path.join(root, "ttl");
    const ttlEnv = { ...env, FACTORY_CONTEXT_DIR: ttlRoot };
    const ttlEntry = addContext("expires soon", { label: "ttl", ttlDays: 2, env: ttlEnv });
    check("context add records a TTL expiry", Boolean(ttlEntry.expiresAt) && Date.parse(ttlEntry.expiresAt) > Date.now() + 86400000, JSON.stringify(ttlEntry));
    const envTtl = addContext("env ttl", { label: "env-ttl", env: { ...ttlEnv, FACTORY_CONTEXT_TTL_DAYS: "3" } });
    check("FACTORY_CONTEXT_TTL_DAYS sets the default TTL", Boolean(envTtl.expiresAt) && Date.parse(envTtl.expiresAt) > Date.now() + 2 * 86400000, JSON.stringify(envTtl));
    const ttlFile = path.join(ttlRoot, ttlEntry.id + ".json");
    const ttlRecord = JSON.parse(fs.readFileSync(ttlFile, "utf8"));
    ttlRecord.expiresAt = new Date(Date.now() - 1000).toISOString();
    fs.writeFileSync(ttlFile, JSON.stringify(ttlRecord));
    check("expired context is hidden from list", !listContext({ env: ttlEnv }).entries.some((e) => e.id === ttlEntry.id));
    let expiredShow = false;
    try { getContext({ id: ttlEntry.id }, { env: ttlEnv }); } catch { expiredShow = true; }
    check("expired context is not readable", expiredShow);
    const prunedExpired = pruneContext({ expired: true }, { env: ttlEnv });
    check("prune --expired removes expired context entries", prunedExpired.expiredRemoved === 1 && prunedExpired.removed === 1 && !fs.existsSync(ttlFile), JSON.stringify(prunedExpired));
    const cliTtl = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "prune", "--expired", "--json"], { encoding: "utf8", env: { ...ttlEnv } });
    check("CLI prune accepts --expired", cliTtl.status === 0 && JSON.parse(cliTtl.stdout).expiredRemoved === 0, cliTtl.stdout + cliTtl.stderr);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
    console.error("context --check: FAIL exception", error);
  } finally {
    if (saved.FACTORY_CONTEXT_DIR === undefined) delete process.env.FACTORY_CONTEXT_DIR;
    else process.env.FACTORY_CONTEXT_DIR = saved.FACTORY_CONTEXT_DIR;
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("context --check: ok - add, bounded preview, search, show, list, run, prune, path guard and CLI fixtures pass");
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
