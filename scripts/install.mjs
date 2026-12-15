#!/usr/bin/env node
// Cross-platform installer. Places one canonical factory copy per user and
// the skill folders into each detected harness. No shell, no git needed.
// Usage: install.mjs [--home DIR] [--link] [--skip-mcp] [--skip-verify]
//        [--uninstall] [--dry-run] [--check]
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, cpSync, mkdtempSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";

const FACTORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = existsSync(join(FACTORY_ROOT, "VERSION")) ? readFileSync(join(FACTORY_ROOT, "VERSION"), "utf8").trim() : "dev";
const CANONICAL_DIRS = ["scripts", "skills", "knowledge"];

function hasBin(bin) {
  try { return spawnSync(process.platform === "win32" ? "where" : "which", [bin], { encoding: "utf8", timeout: 15000 }).status === 0; } catch { return false; }
}
function detectTargets(home) {
  const targets = [];
  const isDir = (p) => existsSync(p);
  if (isDir(join(home, ".claude")) || hasBin("claude")) targets.push({ harness: "claude", skillsDir: join(home, ".claude", "skills") });
  if (isDir(join(home, ".agents")) || isDir(join(home, ".config", "opencode")) || hasBin("opencode")) targets.push({ harness: "opencode", skillsDir: join(home, ".agents", "skills") });
  if (isDir(join(home, ".copilot")) || hasBin("copilot")) targets.push({ harness: "copilot", skillsDir: join(home, ".copilot", "skills") });
  return targets;
}

function skillNames() {
  const base = join(FACTORY_ROOT, "skills");
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
    .filter((e) => existsSync(join(base, e.name, "SKILL.md")))
    .map((e) => e.name)
    .sort();
}
function placeSkill(from, to, link) {
  rmSync(to, { recursive: true, force: true });
  if (link) {
    try { mkdirSync(dirname(to), { recursive: true }); spawnSync(process.platform === "win32" ? "cmd" : "ln", process.platform === "win32" ? ["/c", "mklink", "/J", to, from] : ["-s", from, to], { encoding: "utf8", timeout: 30000 }); if (existsSync(join(to, "SKILL.md"))) return "link"; } catch { /* copy below */ }
  }
  cpSync(from, to, { recursive: true });
  return "copy";
}
function registerMcp(canonical, home) {
  const server = join(canonical, "scripts", "knowledge-mcp.mjs");
  const results = [];
  const run = (label, bin, args) => {
    if (!hasBin(bin)) { results.push(`${label}: skipped (binary absent)`); return; }
    const r = spawnSync(bin, args, { encoding: "utf8", timeout: 60000, maxBuffer: 1024 * 1024 });
    results.push(r.status === 0 ? `${label}: registered` : `${label}: FAILED (add manually: ${bin} mcp add factory-knowledge -- node ${server})`);
  };
  run("opencode", "opencode", ["mcp", "add", "factory-knowledge", "--global", "--", "node", server]);
  run("claude", "claude", ["mcp", "add", "factory-knowledge", "--scope", "user", "--", "node", server]);
  const copilotCfg = join(home, ".copilot", "mcp-config.json");
  if (existsSync(join(home, ".copilot")) || hasBin("copilot")) {
    try {
      const data = existsSync(copilotCfg) ? JSON.parse(readFileSync(copilotCfg, "utf8")) : {};
      data.mcpServers = data.mcpServers && typeof data.mcpServers === "object" ? data.mcpServers : {};
      data.mcpServers["factory-knowledge"] = { command: "node", args: [server], type: "stdio" };
      mkdirSync(dirname(copilotCfg), { recursive: true });
      writeFileSync(copilotCfg, JSON.stringify(data, null, 2) + "\n");
      results.push("copilot: registered in ~/.copilot/mcp-config.json");
    } catch (e) { results.push(`copilot: FAILED (${e.message}; add server ${server} by hand)`); }
  }
  return results;
}

function runInstall(opts = {}) {
  const home = resolve(opts.home || homedir());
  const canonical = join(home, ".factory");
  const targets = detectTargets(home);
  const skills = skillNames();
  if (opts.dryRun) return { canonical, targets: targets.map((t) => t.harness), placed: targets.length * skills.length, dryRun: true, verifyOk: null, mcp: [], version: VERSION };
  // Remove what a previous install placed but this version no longer ships.
  const oldManifest = join(canonical, "install-manifest.json");
  let pruned = 0;
  if (existsSync(oldManifest)) {
    try {
      for (const p of JSON.parse(readFileSync(oldManifest, "utf8")).placements || []) {
        const name = p.to.split(/[\\/]/).pop();
        if (!skills.includes(name) && existsSync(p.to)) { rmSync(p.to, { recursive: true, force: true }); pruned++; }
      }
    } catch { /* unreadable manifest: nothing to prune */ }
  }
  for (const dir of CANONICAL_DIRS) {
    const src = join(FACTORY_ROOT, dir);
    rmSync(join(canonical, dir), { recursive: true, force: true });
    if (existsSync(src)) cpSync(src, join(canonical, dir), { recursive: true });
  }
  for (const f of ["VERSION", "opencode.jsonc", ".github", ".claude", ".codex"]) {
    const src = join(FACTORY_ROOT, f);
    if (existsSync(src)) cpSync(src, join(canonical, f), { recursive: true });
  }
  const placements = [];
  let placed = 0;
  for (const t of targets) {
    mkdirSync(t.skillsDir, { recursive: true });
    for (const name of skills) {
      const from = join(canonical, "skills", name);
      const to = join(t.skillsDir, name);
      const kind = placeSkill(from, to, !!opts.link);
      placements.push({ harness: t.harness, from, to, kind });
      placed++;
    }
  }
  const mcp = opts.skipMcp ? ["mcp registration skipped"] : registerMcp(canonical, home);
  const manifestPath = join(canonical, "install-manifest.json");
  writeFileSync(manifestPath, JSON.stringify({ version: VERSION, installedAt: new Date().toISOString(), canonical, source: FACTORY_ROOT, placements, mcp }, null, 2) + "\n");
  let verifyOk = null;
  if (!opts.skipVerify) {
    const d = spawnSync(process.execPath, [join(canonical, "scripts", "check-skills.mjs")], { encoding: "utf8", timeout: 120000, maxBuffer: 1024 * 1024 });
    verifyOk = d.status === 0;
  }
  return { canonical, targets: targets.map((t) => t.harness), placed, pruned, manifest: manifestPath, mcp, verifyOk, version: VERSION };
}
function runUninstall(opts = {}) {
  const home = resolve(opts.home || homedir());
  const canonical = join(home, ".factory");
  const manifestPath = join(canonical, "install-manifest.json");
  if (!existsSync(manifestPath)) return { removed: 0, canonical };
  let removed = 0;
  try {
    const m = JSON.parse(readFileSync(manifestPath, "utf8"));
    for (const p of m.placements || []) { if (existsSync(p.to)) { rmSync(p.to, { recursive: true, force: true }); removed++; } }
  } catch { /* manifest unreadable: still remove the canonical copy */ }
  rmSync(canonical, { recursive: true, force: true });
  return { removed: removed + 1, canonical };
}

// --------------------------------------------------------------- fixtures --
function runFixtures() {
  const problems = [];
  const check = (label, cond, extra = "") => { if (!cond) { problems.push(label); console.error(`install --check: FAIL ${label} ${extra}`); } };
  const root = mkdtempSync(join(tmpdir(), "factory-install-check-"));
  try {
    const home = join(root, "home");
    mkdirSync(join(home, ".claude"), { recursive: true });
    mkdirSync(join(home, ".agents"), { recursive: true });
    const r1 = runInstall({ home, skipMcp: true, skipVerify: true });
    check("install places skills for detected harnesses", r1.placed > 0 && existsSync(join(home, ".claude", "skills", "triaging-requests", "SKILL.md")) && existsSync(join(home, ".agents", "skills", "triaging-requests", "SKILL.md")), JSON.stringify(r1.targets));
    check("install writes canonical copy and manifest", existsSync(join(r1.canonical, "scripts", "agents.mjs")) && existsSync(join(r1.canonical, "scripts", "install.mjs")) && existsSync(join(r1.canonical, "skills", "triaging-requests", "SKILL.md")) && existsSync(join(home, ".factory", "install-manifest.json")), r1.canonical);
    const oldSkill = join(home, ".claude", "skills", "old-skill");
    mkdirSync(oldSkill, { recursive: true });
    writeFileSync(join(r1.canonical, "scripts", "old-runner.mjs"), "");
    const m = JSON.parse(readFileSync(r1.manifest, "utf8"));
    m.placements.push({ harness: "claude", from: join(r1.canonical, "skills", "old-skill"), to: oldSkill, kind: "copy" });
    writeFileSync(r1.manifest, JSON.stringify(m));
    const r2 = runInstall({ home, skipMcp: true, skipVerify: true });
    check("re-install removes a skill and a script the new version no longer ships", r2.pruned === 1 && !existsSync(oldSkill) && !existsSync(join(r1.canonical, "scripts", "old-runner.mjs")), `pruned ${r2.pruned}`);
    check("install is idempotent", r2.placed === r1.placed && existsSync(join(home, ".claude", "skills", "triaging-requests", "SKILL.md")), `${r1.placed} ${r2.placed}`);
    const u = runUninstall({ home });
    check("uninstall removes placements and canonical copy", u.removed > 0 && !existsSync(join(home, ".claude", "skills", "triaging-requests")) && !existsSync(join(home, ".factory")), JSON.stringify(u));
  } catch (e) {
    problems.push("exception: " + (e.stack || e));
    console.error("install --check: FAIL exception", e);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("install --check: ok - install, idempotent re-run, uninstall fixtures pass");
  return problems.length ? 1 : 0;
}

function main(argv) {
  if (argv.includes("--check")) return runFixtures();
  const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const opts = {
    home: flag("--home"),
    link: argv.includes("--link"),
    skipMcp: argv.includes("--skip-mcp"),
    skipVerify: argv.includes("--skip-verify"),
    dryRun: argv.includes("--dry-run"),
  };
  if (argv.includes("--uninstall")) {
    const u = runUninstall(opts);
    console.log(`uninstall: removed ${u.removed} item(s) under ${u.canonical}`);
    return 0;
  }
  const r = runInstall(opts);
  console.log(`install: version ${r.version}`);
  console.log(`install: canonical copy at ${r.canonical}`);
  console.log(`install: harnesses [${r.targets.join(", ") || "none detected"}]; skill placements: ${r.placed}; removed skills: ${r.pruned ?? 0}`);
  for (const line of r.mcp || []) console.log(`install: mcp ${line}`);
  if (r.verifyOk !== null) console.log("install: check-skills " + (r.verifyOk ? "ok" : "FAILED - run node " + join(r.canonical, "scripts", "check-skills.mjs")));
  if (r.dryRun) console.log("install: dry run, nothing written");
  console.log(`install: next: run node "${join(r.canonical, "scripts", "agents.mjs")}" write in each repo that wants the tier agents`);
  return r.verifyOk === false ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("install.mjs")) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error("install: " + (e.stack || e)); process.exitCode = 1; }
}
export { runInstall, runUninstall, detectTargets };
