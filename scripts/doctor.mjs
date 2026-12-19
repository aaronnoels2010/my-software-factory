#!/usr/bin/env node
// Health check for the installed factory work environment.
// Usage: doctor.mjs [--home DIR] [--json] [--fix] [--check]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { memoryDir, contextDir, todoDir, goalDir, evidenceDir, contextIndexDir } from "./workspace-store.mjs";
import { ledgerStatus } from "./evidence.mjs";
import { runInstall } from "./install.mjs";

const BOOTSTRAP_START = "<!-- factory:start -->";
const BOOTSTRAP_END = "<!-- factory:end -->";
const REQUIRED_NODE_MAJOR = 24;

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}

function blobHash(buf) {
  return crypto.createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex").slice(0, 12);
}

// git hashes the LF form of a text file; a core.autocrlf checkout holds CRLF. Accept both.
function gitBlobHashes(file) {
  const buf = fs.readFileSync(file);
  const raw = blobHash(buf);
  if (buf.includes(0) || !buf.includes("\r\n")) return [raw];
  return [raw, blobHash(Buffer.from(buf.toString("latin1").replace(/\r\n/g, "\n"), "latin1"))];
}

function listMarkdown(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".md")) out.push(full);
    }
  };
  walk(dir);
  return out;
}

export function scanKnowledge(canonical, source) {
  const refs = [];
  for (const file of listMarkdown(path.join(canonical, "knowledge"))) {
    const text = fs.readFileSync(file, "utf8");
    const pattern = /([A-Za-z0-9_.-][A-Za-z0-9_./-]*)@([0-9a-f]{12})\b/g;
    for (const match of text.matchAll(pattern)) {
      const refPath = match[1].replace(/^\.\//, "");
      if (refPath.split("/").includes("..")) continue;
      let resolved = null;
      for (const base of [canonical, source].filter(Boolean)) {
        const candidate = path.join(base, refPath);
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          resolved = candidate;
          break;
        }
      }
      refs.push({ file: path.relative(canonical, file).replace(/\\/g, "/"), refPath, expected: match[2], resolved });
    }
  }
  const stale = [];
  const staleRefs = [];
  const hashes = new Map();
  let checked = 0;
  let unresolved = 0;
  for (const ref of refs) {
    if (!ref.resolved) {
      unresolved++;
      continue;
    }
    checked++;
    if (!hashes.has(ref.resolved)) hashes.set(ref.resolved, gitBlobHashes(ref.resolved));
    const actual = hashes.get(ref.resolved);
    if (actual.includes(ref.expected)) continue;
    const label = `${ref.file}: ${ref.refPath}@${ref.expected}`;
    staleRefs.push(label);
    stale.push(`${label} is stale (now ${actual[actual.length - 1]})`);
  }
  return { total: refs.length, checked, unresolved, stale, staleRefs };
}

function mcpConfigHasServer(file) {
  try {
    if (file.endsWith(".toml")) return fs.readFileSync(file, "utf8").includes("[mcp_servers.factory-knowledge]");
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const flat = data.mcpServers && data.mcpServers["factory-knowledge"];
    const opencode = data.mcp && data.mcp.servers && data.mcp.servers["factory-knowledge"];
    return Boolean(flat || opencode);
  } catch {
    return false;
  }
}

function hookPresent(entry) {
  try {
    const data = JSON.parse(fs.readFileSync(entry.file, "utf8"));
    const list = entry.kind === "antigravity-hook" ? data[entry.name]?.[entry.hook] : data.hooks?.[entry.hook || "PreToolUse"];
    const hasCmd = (h) => typeof h?.command === "string" && h.command.includes(entry.value);
    return Array.isArray(list) && list.some((item) => (entry.kind !== "hook" && hasCmd(item)) || (Array.isArray(item?.hooks) && item.hooks.some(hasCmd)));
  } catch {
    return false;
  }
}
function primingPresent(entry) {
  try {
    if (entry.kind === "antigravity-hook") return hookPresent(entry);
    if (entry.kind === "instructions") {
      const data = JSON.parse(fs.readFileSync(entry.file, "utf8"));
      return Array.isArray(data.instructions) && data.instructions.includes(entry.value);
    }
    return fs.existsSync(entry.file) && fs.readFileSync(entry.file, "utf8").includes(entry.value);
  } catch {
    return false;
  }
}

export function runDoctor(opts = {}) {
  const home = path.resolve(opts.home || os.homedir());
  const canonical = path.join(home, ".factory");
  const env = { ...(opts.env || process.env), FACTORY_HOME: canonical };
  const checks = [];
  const add = (name, status, detail = "") => checks.push({ name, status, detail });

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  add("node", nodeMajor >= REQUIRED_NODE_MAJOR ? "ok" : "fail", `v${process.versions.node} (requires ${REQUIRED_NODE_MAJOR}+)`);

  const missingDirs = ["scripts", "skills", "knowledge"].filter((dir) => !fs.existsSync(path.join(canonical, dir)));
  add("canonical", missingDirs.length === 0 ? "ok" : "fail", missingDirs.length ? `${canonical} missing ${missingDirs.join(", ")}` : canonical);

  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(canonical, "install-manifest.json"), "utf8"));
    add("manifest", "ok", `version ${manifest.version || "?"} installed ${manifest.installedAt || "?"}`);
  } catch (error) {
    add("manifest", "fail", `cannot read install-manifest.json: ${error.message}`);
  }

  add(
    "knowledge-mcp",
    fs.existsSync(path.join(canonical, "scripts", "knowledge-mcp.mjs")) ? "ok" : "fail",
    path.join(canonical, "scripts", "knowledge-mcp.mjs")
  );

  if (manifest) {
    const placements = Array.isArray(manifest.placements) ? manifest.placements : [];
    const missing = placements.filter((p) => !fs.existsSync(path.join(p.to, "SKILL.md")));
    const harnesses = [...new Set(placements.map((p) => p.harness))];
    add(
      "placements",
      placements.length > 0 && missing.length === 0 ? "ok" : "fail",
      missing.length ? `missing skill folders: ${missing.slice(0, 5).map((p) => p.to).join(", ")}` : `${placements.length} placements across ${harnesses.join(", ") || "none"}`
    );

    const instructionFiles = Array.isArray(manifest.instructions) ? manifest.instructions : [];
    const normalized = canonical.replace(/\\/g, "/");
    const badInstructions = instructionFiles.filter((file) => {
      if (!fs.existsSync(file)) return true;
      const text = fs.readFileSync(file, "utf8");
      return !text.includes(BOOTSTRAP_START) || !text.includes(BOOTSTRAP_END) || !text.includes(normalized);
    });
    if (instructionFiles.length === 0) add("instructions", "warn", "no instruction files registered");
    else add("instructions", badInstructions.length === 0 ? "ok" : "fail", badInstructions.length ? `broken or missing block: ${badInstructions.slice(0, 5).join(", ")}` : `${instructionFiles.length} file(s) with managed block`);

    const mcpFiles = Array.isArray(manifest.mcpFiles) ? manifest.mcpFiles : [];
    const badMcp = mcpFiles.filter((file) => !fs.existsSync(file) || !mcpConfigHasServer(file));
    const failedLines = (Array.isArray(manifest.mcp) ? manifest.mcp : []).filter((line) => /FAILED/i.test(line));
    add(
      "mcp",
      badMcp.length === 0 && failedLines.length === 0 ? "ok" : "fail",
      [...badMcp.map((file) => `missing factory-knowledge in ${file}`), ...failedLines].join("; ") || `${mcpFiles.length} config file(s) with factory-knowledge`
    );

    const addEntries = (name, label, entries, present) => {
      const list = Array.isArray(entries) ? entries : [];
      const bad = list.filter((entry) => !present(entry));
      if (list.length === 0) add(name, "warn", `no ${label} registered; run doctor --fix or reinstall`);
      else add(name, bad.length === 0 ? "ok" : "fail", bad.length ? `missing ${label} in: ${bad.map((entry) => entry.harness).join(", ")}` : `${list.length} ${label} entries configured`);
    };
    addEntries("priming", "memory priming", manifest.priming, primingPresent);
    addEntries("guards", "guard hook", manifest.guards, hookPresent);
    addEntries("finish-gate", "finish gate", manifest.gates, (entry) => (entry.kind === "hook" ? hookPresent(entry) : primingPresent(entry)));

    const knowledge = scanKnowledge(canonical, manifest.source);
    if (knowledge.stale.length > 0) add("knowledge-hashes", "fail", `${knowledge.stale.length} stale: ${knowledge.stale.slice(0, 5).join("; ")}`);
    else if (knowledge.unresolved > 0) add("knowledge-hashes", "warn", `${knowledge.checked} checked, ${knowledge.unresolved} refs could not be resolved (source clone absent)`);
    else add("knowledge-hashes", "ok", `${knowledge.checked} refs match`);
  } else {
    add("placements", "fail", "no manifest to verify placements");
    add("instructions", "fail", "no manifest to verify instructions");
    add("mcp", "fail", "no manifest to verify MCP configs");
    add("priming", "fail", "no manifest to verify memory priming");
    add("guards", "fail", "no manifest to verify guard hooks");
    add("finish-gate", "fail", "no manifest to verify the finish gate");
    add("knowledge-hashes", "fail", "no manifest to locate source for hash checks");
  }

  const storeResults = [
    ["memory", memoryDir(env)],
    ["context", contextDir(env)],
    ["todo", todoDir(env)],
    ["goal", goalDir(env)],
    ["evidence", evidenceDir(env)],
    ["context-index", contextIndexDir(env)],
  ].map(([label, dir]) => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const probe = path.join(dir, `.doctor-probe-${process.pid}`);
      fs.writeFileSync(probe, "ok");
      fs.unlinkSync(probe);
      return { label, ok: true, detail: dir };
    } catch (error) {
      return { label, ok: false, detail: `${dir}: ${error.message}` };
    }
  });
  const badStores = storeResults.filter((s) => !s.ok);
  add("stores", badStores.length === 0 ? "ok" : "fail", badStores.length ? badStores.map((s) => s.detail).join("; ") : storeResults.map((s) => s.detail).join(", "));

  const ledger = ledgerStatus(env);
  if (!ledger.present) add("evidence-ledger", "ok", "no records yet");
  else if (!ledger.valid) add("evidence-ledger", "fail", `${ledger.path}: ${ledger.error}`);
  else add("evidence-ledger", "ok", `${ledger.total} records, ${ledger.outcomes} outcomes`);

  const failed = checks.filter((c) => c.status === "fail");
  const warned = checks.filter((c) => c.status === "warn");
  return { ok: failed.length === 0, canonical, checks, failed: failed.map((c) => c.name), warnings: warned.map((c) => c.name) };
}

export function runDoctorFix(opts = {}) {
  const home = path.resolve(opts.home || os.homedir());
  const canonical = path.join(home, ".factory");
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(canonical, "install-manifest.json"), "utf8")); } catch { /* fresh install below */ }
  const sourceRoot = manifest?.source && fs.existsSync(path.join(manifest.source, "scripts")) ? manifest.source : canonical;
  const install = runInstall({ home, sourceRoot, noCli: opts.noCli, skipVerify: true });
  const result = runDoctor({ ...opts, home });
  return { install, result };
}

function runCheck() {
  const problems = [];
  const check = (label, cond, extra = "") => {
    if (!cond) {
      problems.push(label);
      console.error(`doctor --check: FAIL ${label} ${extra}`);
    }
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "factory-doctor-check-"));
  const home = path.join(root, "home");
  try {
    for (const dir of [".claude", ".cursor", ".codex", ".config/opencode", ".gemini/config"]) fs.mkdirSync(path.join(home, dir), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude", "CLAUDE.md"), "# User rules\n");
    runInstall({ home, noCli: true, skipVerify: true });
    const cleanEnv = { ...process.env, FACTORY_MEMORY_DIR: undefined, FACTORY_CONTEXT_DIR: undefined, FACTORY_TODO_DIR: undefined, FACTORY_GOAL_DIR: undefined };
    for (const key of ["FACTORY_MEMORY_DIR", "FACTORY_CONTEXT_DIR", "FACTORY_TODO_DIR", "FACTORY_GOAL_DIR", "FACTORY_EVIDENCE_DIR", "FACTORY_CONTEXT_INDEX_DIR", "FACTORY_CONTEXT_INDEX_DB"]) delete cleanEnv[key];
    const base = runDoctor({ home, env: cleanEnv });
    check("doctor passes on a fresh install", base.ok === true && base.failed.length === 0, JSON.stringify(base.checks));

    const manifest = JSON.parse(fs.readFileSync(path.join(home, ".factory", "install-manifest.json"), "utf8"));
    const claudeFile = path.join(home, ".claude", "CLAUDE.md");
    const savedClaude = fs.readFileSync(claudeFile, "utf8");
    fs.writeFileSync(claudeFile, "# User rules\n");
    const badInstructions = runDoctor({ home, env: cleanEnv });
    check("doctor reports a missing instruction block", badInstructions.failed.includes("instructions"), JSON.stringify(badInstructions.failed));
    fs.writeFileSync(claudeFile, savedClaude);

    const cursorFile = path.join(home, ".cursor", "mcp.json");
    const savedCursor = fs.readFileSync(cursorFile, "utf8");
    const cursorData = JSON.parse(savedCursor);
    delete cursorData.mcpServers["factory-knowledge"];
    fs.writeFileSync(cursorFile, JSON.stringify(cursorData));
    const badMcp = runDoctor({ home, env: cleanEnv });
    check("doctor reports a missing MCP config entry", badMcp.failed.includes("mcp"), JSON.stringify(badMcp.failed));
    fs.writeFileSync(cursorFile, savedCursor);

    const placement = manifest.placements[0];
    const savedSkill = path.join(home, ".factory", "skills", path.basename(placement.from));
    const backup = path.join(root, "skill-backup");
    fs.cpSync(placement.to, backup, { recursive: true });
    fs.rmSync(placement.to, { recursive: true, force: true });
    const badPlacement = runDoctor({ home, env: cleanEnv });
    check("doctor reports a missing skill placement", badPlacement.failed.includes("placements"), JSON.stringify(badPlacement.failed));
    fs.cpSync(backup, placement.to, { recursive: true });

    const ledgerFile = path.join(home, ".factory", "evidence", "events.jsonl");
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, "{not json\n");
    const badLedger = runDoctor({ home, env: cleanEnv });
    check("doctor reports a corrupt evidence ledger", badLedger.failed.includes("evidence-ledger"), JSON.stringify(badLedger.failed));
    fs.rmSync(ledgerFile, { force: true });

    const staleFile = path.join(home, ".factory", "knowledge", "doctor-stale-test.md");
    fs.writeFileSync(staleFile, "scripts/context.mjs@000000000000\n");
    const badStale = runDoctor({ home, env: cleanEnv });
    check("doctor reports a stale knowledge hash", badStale.failed.includes("knowledge-hashes"), JSON.stringify(badStale.failed));
    fs.rmSync(staleFile, { force: true });

    const scanRoot = path.join(root, "scan");
    fs.mkdirSync(path.join(scanRoot, "knowledge"), { recursive: true });
    fs.writeFileSync(path.join(root, "outside.txt"), "x\n");
    fs.writeFileSync(path.join(scanRoot, "in.txt"), "x\n");
    fs.writeFileSync(path.join(scanRoot, "crlf.txt"), "a\r\nb\r\n");
    fs.writeFileSync(path.join(scanRoot, "knowledge", "p.md"), `Basis: ../outside.txt@000000000000, in.txt@000000000000, crlf.txt@${blobHash(Buffer.from("a\nb\n"))}\n`);
    const scan = scanKnowledge(scanRoot);
    check("the knowledge scan stays inside its folder, accepts the LF hash of a CRLF file and names each stale reference", JSON.stringify(scan.staleRefs) === JSON.stringify(["knowledge/p.md: in.txt@000000000000"]), JSON.stringify(scan));

    const claudeSettingsFile = path.join(home, ".claude", "settings.json");
    const brokenSettings = JSON.parse(fs.readFileSync(claudeSettingsFile, "utf8"));
    brokenSettings.hooks.SessionStart = brokenSettings.hooks.SessionStart.filter((g) => !JSON.stringify(g).includes("memory-prime.mjs"));
    brokenSettings.hooks.PreToolUse = brokenSettings.hooks.PreToolUse.filter((g) => !JSON.stringify(g).includes("guard.mjs"));
    delete brokenSettings.hooks.Stop;
    fs.writeFileSync(claudeSettingsFile, JSON.stringify(brokenSettings, null, 2) + "\n");
    const badPriming = runDoctor({ home, env: cleanEnv });
    check("doctor reports missing memory priming", badPriming.failed.includes("priming"), JSON.stringify(badPriming.failed));
    check("doctor reports missing guard hooks", badPriming.failed.includes("guards"), JSON.stringify(badPriming.failed));
    check("doctor reports a missing finish gate", badPriming.failed.includes("finish-gate"), JSON.stringify(badPriming.failed));
    const fixed = runDoctorFix({ home, env: cleanEnv, noCli: true });
    check("doctor --fix restores installation drift", fixed.result.ok === true && fixed.result.failed.length === 0 && fs.readFileSync(claudeSettingsFile, "utf8").includes("memory-prime.mjs") && fs.readFileSync(claudeSettingsFile, "utf8").includes("guard.mjs"), JSON.stringify(fixed.result.failed));

    const agHooksFile = path.join(home, ".gemini", "config", "hooks.json");
    const agBroken = JSON.parse(fs.readFileSync(agHooksFile, "utf8"));
    delete agBroken["factory-priming"];
    delete agBroken["factory-guard"];
    delete agBroken["factory-finish-gate"];
    fs.writeFileSync(agHooksFile, JSON.stringify(agBroken, null, 2) + "\n");
    const badAg = runDoctor({ home, env: cleanEnv });
    check("doctor reports missing Antigravity hooks", badAg.failed.includes("priming") && badAg.failed.includes("guards") && badAg.failed.includes("finish-gate"), JSON.stringify(badAg.failed));
    const fixedAg = runDoctorFix({ home, env: cleanEnv, noCli: true });
    check("doctor --fix restores Antigravity hooks", fixedAg.result.ok === true && fixedAg.result.failed.length === 0, JSON.stringify(fixedAg.result.failed));

    const jsonOutput = runDoctor({ home, env: cleanEnv });
    check("doctor returns structured checks", jsonOutput.checks.length >= 7 && jsonOutput.checks.every((c) => c.name && c.status && typeof c.detail === "string"), JSON.stringify(jsonOutput.checks));
    void savedSkill;
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
    console.error("doctor --check: FAIL exception", error);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("doctor --check: ok - clean install, instruction, MCP, placement, priming, guard, stale-hash, evidence-ledger and fix fixtures pass");
  return problems.length ? 1 : 0;
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  const home = flag(argv, "--home");
  let result = runDoctor({ home });
  if (has(argv, "--fix") && !result.ok) {
    const fix = runDoctorFix({ home });
    console.log(`fix: re-applied installation from ${fix.install.canonical} and re-checked`);
    result = fix.result;
  }
  if (has(argv, "--json")) console.log(JSON.stringify(result, null, 2));
  else {
    for (const check of result.checks) {
      const prefix = check.status === "ok" ? "ok" : check.status === "warn" ? "warn" : "FAIL";
      console.log(`${prefix}: ${check.name} - ${check.detail}`);
    }
    const okCount = result.checks.filter((c) => c.status === "ok").length;
    console.log(`doctor: ${okCount} ok, ${result.failed.length} failed, ${result.warnings.length} warnings`);
  }
  return result.ok ? 0 : 1;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("doctor.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("doctor: " + error.message);
    process.exitCode = 1;
  }
}
