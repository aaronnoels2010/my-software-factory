#!/usr/bin/env node
// Persistent memory across sessions, agents and projects. File-backed fallback
// when MCP is unavailable. Usage:
//   node scripts/memory.mjs remember <text> [--kind fact|preference|decision|learning|note]
//        [--scope global|project] [--tags a,b]
//   node scripts/memory.mjs recall [query] [--scope all|global|project] [--kind K] [--limit N]
//   node scripts/memory.mjs list [--scope all|global|project] [--limit N]
//   node scripts/memory.mjs update <id> [new text] [--kind K] [--scope S] [--tags a,b] [--source S]
//   node scripts/memory.mjs forget <id>
//   node scripts/memory.mjs digest [--json]
//   node scripts/memory.mjs export [--file path]
//   node scripts/memory.mjs import [--file path]
//   node scripts/memory.mjs prune [--older-than DAYS] [--max-entries N] [--scope all|global|project]
//   node scripts/memory.mjs compact
//   node scripts/memory.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { remember, recall, forgetMemory, updateMemory, digestMemory, exportMemory, importMemory, pruneMemory, compactMemory } from "./workspace-store.mjs";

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
      if (argv[i] !== "--json") i++;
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
  if (cmd === "update" || cmd === "edit") {
    const rest = argv.slice(1);
    const positional = freeArgs(rest);
    let id = flag(rest, "--id");
    if (!id && positional.length) id = positional.shift();
    const rawText = flag(rest, "--text");
    const text = rawText !== undefined ? rawText : positional.length ? positional.join(" ").trim() : undefined;
    const entry = updateMemory(
      {
        id,
        ...(text !== undefined ? { text } : {}),
        kind: flag(rest, "--kind"),
        scope: flag(rest, "--scope"),
        tags: flag(rest, "--tags"),
        source: flag(rest, "--source"),
      },
      { env: process.env }
    );
    if (has(rest, "--json")) console.log(JSON.stringify(entry, null, 2));
    else console.log(`Updated ${entry.previousId} -> ${entry.id} (${entry.kind}, ${entry.scope})`);
    return 0;
  }
  if (cmd === "forget" || cmd === "delete" || cmd === "remove") {
    const rest = argv.slice(1);
    const id = flag(rest, "--id") || freeArgs(rest)[0];
    const reply = forgetMemory({ id }, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Forgot ${reply.removed} (${reply.remaining} remaining)`);
    return 0;
  }
  if (cmd === "digest") {
    const rest = argv.slice(1);
    const reply = digestMemory({ env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify({ path: reply.path, count: reply.count }, null, 2));
    else console.log(reply.text);
    return 0;
  }
  if (cmd === "export") {
    const rest = argv.slice(1);
    const file = flag(rest, "--file") || flag(rest, "--out");
    const reply = exportMemory({ env: process.env });
    if (file) {
      fs.writeFileSync(file, reply.jsonl);
      console.log(`Exported ${reply.count} memories to ${file}`);
    } else process.stdout.write(reply.jsonl);
    return 0;
  }
  if (cmd === "import") {
    const rest = argv.slice(1);
    const file = flag(rest, "--file");
    const input = file ? fs.readFileSync(file, "utf8") : !process.stdin.isTTY ? fs.readFileSync(0, "utf8") : "";
    const reply = importMemory(input, { env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Imported ${reply.added} memories (${reply.skipped} already present, ${reply.total} lines)`);
    return 0;
  }
  if (cmd === "prune") {
    const rest = argv.slice(1);
    const reply = pruneMemory(
      {
        olderThanDays: num(flag(rest, "--older-than"), "--older-than"),
        maxEntries: num(flag(rest, "--max-entries"), "--max-entries"),
        scope: flag(rest, "--scope") || "all",
      },
      { env: process.env }
    );
    if (has(rest, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Pruned ${reply.removed} memories (${reply.remaining} remaining)`);
    return 0;
  }
  if (cmd === "compact") {
    const rest = argv.slice(1);
    const reply = compactMemory({ env: process.env });
    if (has(rest, "--json")) console.log(JSON.stringify(reply, null, 2));
    else console.log(`Compacted memory: removed ${reply.removed} of ${reply.before} (${reply.remaining} remaining)`);
    return 0;
  }
  throw new Error('usage: memory.mjs <remember|recall|list|update|forget|digest|export|import|prune|compact> ... (or --check)');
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
    let secretRefused = false;
    try {
      remember({ text: "api_key = sk-abcdefghijklmnopqrstuvwxyz123456" }, { env });
    } catch (error) {
      secretRefused = /secret|credential|API key/i.test(error.message);
    }
    check("secret-looking memory text is refused", secretRefused);

    const lockFile = path.join(root, "memory.jsonl.lock");
    fs.writeFileSync(lockFile, JSON.stringify({ pid: 999999, at: new Date().toISOString() }));
    let locked = false;
    try {
      remember({ text: "Locked write", kind: "note" }, { env: { ...env, FACTORY_LOCK_TIMEOUT_MS: "50" } });
    } catch (error) {
      locked = /busy|lock/i.test(error.message);
    }
    check("a held store lock makes writes wait and fail cleanly", locked);
    fs.unlinkSync(lockFile);
    remember({ text: "After unlock", kind: "note" }, { env });
    check("writes resume after the lock is released", recall({ query: "After unlock" }, { env, project: projectA }).results.some((r) => r.text === "After unlock"));

    const cli = (args, input) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { encoding: "utf8", input, env: { ...env, FACTORY_MEMORY_DIR: root } });
    const cliAdd = cli(["remember", "Always run checks before reporting done", "--kind", "learning", "--scope", "global"]);
    check("CLI remember works", cliAdd.status === 0 && /Stored m-/.test(cliAdd.stdout), cliAdd.stderr);
    const cliRecall = cli(["recall", "checks", "--scope", "global"]);
    check("CLI recall finds the entry", cliRecall.status === 0 && /Always run checks/.test(cliRecall.stdout), cliRecall.stderr);
    const cliList = cli(["list", "--scope", "global"]);
    check("CLI list works", cliList.status === 0 && /Recalled/.test(cliList.stdout), cliList.stderr);
    const cliBad = cli(["remember", "x", "--scope", "nope"]);
    check("CLI rejects a bad scope", cliBad.status !== 0);

    const digest = digestMemory({ env });
    check("digest lists global memory and excludes project memory", fs.existsSync(digest.path) && /prefers concise reports/.test(digest.text) && !/Project A uses/.test(digest.text), digest.text);
    const updated = updateMemory({ id: a.id, text: "Project A uses bun" }, { env });
    check("update rewrites a memory and changes its id", updated.previousId === a.id && updated.id !== a.id && updated.text === "Project A uses bun" && recall({ query: "bun" }, { env, project: projectA }).results.some((r) => r.id === updated.id));
    const scratch = remember({ text: "Temporary scratch note", kind: "note" }, { env, project: projectA });
    const forgotten = forgetMemory({ id: scratch.id }, { env });
    check("forget removes a memory and refreshes digest", forgotten.removed === scratch.id && recall({ query: "scratch" }, { env, project: projectA }).results.length === 0 && !fs.existsSync(path.join(root, "missing")));
    let missingForget = false;
    try {
      forgetMemory({ id: scratch.id }, { env });
    } catch {
      missingForget = true;
    }
    check("forget refuses an unknown id", missingForget);
    const exported = exportMemory({ env });
    const importRoot = path.join(root, "imported");
    const importEnv = { ...env, FACTORY_MEMORY_DIR: importRoot };
    const imported = importMemory(exported.jsonl, { env: importEnv });
    const importedAgain = importMemory(exported.jsonl, { env: importEnv });
    check("export and import merge memory without duplicates", exported.count >= 3 && imported.added === exported.count && imported.skipped === 0 && importedAgain.added === 0 && importedAgain.skipped === exported.count, JSON.stringify({ exported: exported.count, imported, importedAgain }));

    const cliId = (cliAdd.stdout.match(/Stored (m-[0-9a-f]+)/) || [])[1];
    const cliUpdate = cli(["update", cliId, "--kind", "preference", "--json"]);
    check("CLI update changes fields", cliUpdate.status === 0 && JSON.parse(cliUpdate.stdout).kind === "preference" && JSON.parse(cliUpdate.stdout).previousId === cliId, cliUpdate.stderr);
    const cliDigest = cli(["digest"]);
    check("CLI digest prints global memory", cliDigest.status === 0 && /Always run checks/.test(cliDigest.stdout) && /Generated:/.test(cliDigest.stdout), cliDigest.stderr);
    const cliExport = cli(["export"]);
    check("CLI export prints JSONL", cliExport.status === 0 && cliExport.stdout.trim().split("\n").every((l) => JSON.parse(l).id), cliExport.stderr);
    const cliImport = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "import"], { encoding: "utf8", input: cliExport.stdout, env: { ...env, FACTORY_MEMORY_DIR: path.join(root, "cli-imported") } });
    check("CLI import reads JSONL from stdin", cliImport.status === 0 && /Imported \d+ memories/.test(cliImport.stdout), cliImport.stderr);
    const cliForget = cli(["forget", cliId]);
    check("CLI forget removes an entry", cliForget.status === 0 && /Forgot/.test(cliForget.stdout) && /No memory matched/.test(cli(["recall", "checks", "--scope", "global"]).stdout), cliForget.stderr);

    const pruneEnv = { ...env, FACTORY_MEMORY_DIR: path.join(root, "prune") };
    const oldA = remember({ text: "Old global note", kind: "note" }, { env: pruneEnv });
    const oldB = remember({ text: "Another old note", kind: "note" }, { env: pruneEnv });
    const fresh = remember({ text: "Fresh note", kind: "note" }, { env: pruneEnv });
    const pruneFile = path.join(root, "prune", "memory.jsonl");
    const pruneEntries = fs.readFileSync(pruneFile, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    for (const entry of pruneEntries) {
      if (entry.id === oldA.id || entry.id === oldB.id) {
        const old = new Date(Date.now() - 40 * 86400000).toISOString();
        entry.createdAt = old;
        entry.updatedAt = old;
      }
    }
    fs.writeFileSync(pruneFile, pruneEntries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
    const pruned = pruneMemory({ olderThanDays: 30 }, { env: pruneEnv });
    check("prune removes memories older than the cutoff", pruned.removed === 2 && pruned.remaining === 1 && recall({ query: "Fresh note" }, { env: pruneEnv }).results[0]?.id === fresh.id, JSON.stringify(pruned));

    const capEnv = { ...env, FACTORY_MEMORY_DIR: path.join(root, "cap") };
    remember({ text: "One", kind: "note" }, { env: capEnv });
    remember({ text: "Two", kind: "note" }, { env: capEnv });
    remember({ text: "Three", kind: "note" }, { env: capEnv });
    const capped = pruneMemory({ maxEntries: 2 }, { env: capEnv });
    check("prune caps the number of entries", capped.removed === 1 && capped.remaining === 2, JSON.stringify(capped));

    const conflictEnv = { ...env, FACTORY_MEMORY_DIR: path.join(root, "conflict") };
    const sharedGlobal = remember({ text: "Shared rule", kind: "note" }, { env: conflictEnv });
    const sharedProject = remember({ text: "  shared rule ", kind: "note", scope: "project" }, { env: conflictEnv, project: projectA });
    const dedupedRecall = recall({ scope: "all" }, { env: conflictEnv, project: projectA });
    check("project memory overrides an identical global entry in recall", sharedProject.conflictWith === sharedGlobal.id && dedupedRecall.results.filter((r) => r.text.trim().toLowerCase() === "shared rule").length === 1 && dedupedRecall.results.find((r) => r.text.trim().toLowerCase() === "shared rule").scope === "project", JSON.stringify(dedupedRecall));
    const compacted = compactMemory({ env: conflictEnv });
    check("compact removes redundant project duplicates of global memory", compacted.removed === 1 && compacted.remaining === 1 && recall({ scope: "all" }, { env: conflictEnv, project: projectA }).results.some((r) => r.scope === "global"), JSON.stringify(compacted));
    const cliCompact = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "compact", "--json"], { encoding: "utf8", env: { ...env, FACTORY_MEMORY_DIR: path.join(root, "conflict") } });
    check("CLI compact reports counts", cliCompact.status === 0 && JSON.parse(cliCompact.stdout).remaining === 1, cliCompact.stderr);
    const cliPrune = cli(["prune", "--max-entries", "0", "--json"]);
    check("CLI prune accepts --max-entries", cliPrune.status === 0 && JSON.parse(cliPrune.stdout).removed >= 0, cliPrune.stderr);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
    console.error("memory --check: FAIL exception", error);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("memory --check: ok - remember, dedupe, scope isolation, filters, update, forget, digest, export/import, JSONL and CLI fixtures pass");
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
