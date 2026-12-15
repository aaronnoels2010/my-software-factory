#!/usr/bin/env node
// Cross-platform installer. Places one canonical factory copy per user and
// the skill folders into each detected harness. No shell, no git needed.
// Usage: install.mjs [--home DIR] [--skills-dir DIR] [--link] [--skip-mcp] [--skip-verify]
//        [--uninstall] [--dry-run] [--check]
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, cpSync, mkdtempSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";

const FACTORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = existsSync(join(FACTORY_ROOT, "VERSION")) ? readFileSync(join(FACTORY_ROOT, "VERSION"), "utf8").trim() : "dev";
const CANONICAL_DIRS = ["scripts", "skills", "knowledge"];
const BOOTSTRAP_START = "<!-- factory:start -->";
const BOOTSTRAP_END = "<!-- factory:end -->";

function hasBin(bin) {
  try { return spawnSync(process.platform === "win32" ? "where" : "which", [bin], { encoding: "utf8", timeout: 15000 }).status === 0; } catch { return false; }
}
const HARNESS_SKILLS = [
  { harness: "claude", dir: (h) => join(h, ".claude", "skills"), detect: (h) => existsSync(join(h, ".claude")) || hasBin("claude") },
  { harness: "agents", dir: (h) => join(h, ".agents", "skills"), detect: () => true },
  { harness: "copilot", dir: (h) => join(h, ".copilot", "skills"), detect: (h) => existsSync(join(h, ".copilot")) || hasBin("copilot") },
  { harness: "codex", dir: (h) => join(h, ".codex", "skills"), detect: (h) => existsSync(join(h, ".codex")) || hasBin("codex") },
  { harness: "opencode", dir: (h) => join(h, ".config", "opencode", "skills"), detect: (h) => existsSync(join(h, ".config", "opencode")) || hasBin("opencode") },
  { harness: "cursor", dir: (h) => join(h, ".cursor", "skills"), detect: (h) => existsSync(join(h, ".cursor")) },
  { harness: "gemini", dir: (h) => join(h, ".gemini", "skills"), detect: (h) => existsSync(join(h, ".gemini")) || hasBin("gemini") },
  { harness: "windsurf", dir: (h) => join(h, ".codeium", "windsurf", "skills"), detect: (h) => existsSync(join(h, ".codeium", "windsurf")) },
  { harness: "continue", dir: (h) => join(h, ".continue", "skills"), detect: (h) => existsSync(join(h, ".continue")) },
  { harness: "qwen", dir: (h) => join(h, ".qwen", "skills"), detect: (h) => existsSync(join(h, ".qwen")) },
];
function detectTargets(home) {
  return HARNESS_SKILLS.filter((t) => t.detect(home)).map((t) => ({ harness: t.harness, skillsDir: t.dir(home) }));
}
function instructionFile(harness, home) {
  if (harness === "claude") return join(home, ".claude", "CLAUDE.md");
  if (harness === "codex") return join(home, ".codex", "AGENTS.md");
  if (harness === "gemini") return join(home, ".gemini", "GEMINI.md");
  if (harness === "opencode") return join(home, ".config", "opencode", "AGENTS.md");
  return null;
}
function bootstrapText(canonical) {
  const root = canonical.replace(/\\/g, "/");
  return [
    BOOTSTRAP_START,
    "## Factory work environment",
    "",
    `The factory work environment lives at \`${root}\`.`,
    "Read and follow the skills in its `skills/` folder. Start with `triaging-requests` for every new request.",
    "Use the `factory-knowledge` MCP server when it is available: `map`, `search`, `recall`, `remember`, `context_add`, `context_search`, `context_get`.",
    "If the MCP tools are missing, use the shell fallbacks:",
    `- \`node ${root}/scripts/agents.mjs resolve\` routes a request to skills`,
    `- \`node ${root}/scripts/memory.mjs recall\`, \`remember\`, \`update\`, \`forget\`, \`digest\` keep durable memory; \`${root}/memory/digest.md\` is the synced global digest`,
    `- \`node ${root}/scripts/context.mjs add\`, \`search\`, \`run\`, \`prune\` keep long output out of context`,
    `- \`node ${root}/scripts/doctor.mjs\` checks the installed copy, harnesses, MCP configs and stores`,
    `- Every reply ends with the result envelope in \`scripts/report-schema.json\`; validate it with \`node ${root}/scripts/check-report.mjs\`.`,
    `- \`${root}/knowledge/MAP.md\` is the repo map fallback`,
    "Never store secrets in memory, context or knowledge files.",
    BOOTSTRAP_END,
  ].join("\n");
}
function applyBlock(file, text) {
  const prev = existsSync(file) ? readFileSync(file, "utf8") : "";
  const start = prev.indexOf(BOOTSTRAP_START);
  const end = prev.indexOf(BOOTSTRAP_END);
  const next =
    start >= 0 && end > start
      ? prev.slice(0, start) + text + prev.slice(end + BOOTSTRAP_END.length)
      : (prev.trimEnd() ? prev.trimEnd() + "\n\n" : "") + text + "\n";
  if (next === prev) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next);
}
function removeBlock(file) {
  if (!existsSync(file)) return;
  const prev = readFileSync(file, "utf8");
  const start = prev.indexOf(BOOTSTRAP_START);
  const end = prev.indexOf(BOOTSTRAP_END);
  if (start < 0 || end < 0 || end < start) return;
  const next = (prev.slice(0, start) + prev.slice(end + BOOTSTRAP_END.length)).replace(/\n{3,}/g, "\n\n").trimEnd();
  writeFileSync(file, next ? next + "\n" : "");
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
function mergeJsonMcp(file, server, extra = {}) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  data.mcpServers = data.mcpServers && typeof data.mcpServers === "object" ? data.mcpServers : {};
  data.mcpServers["factory-knowledge"] = { command: "node", args: [server], ...extra };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
function mergeCodexToml(file, server) {
  const prev = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (prev.includes("[mcp_servers.factory-knowledge]")) return;
  const section = `[mcp_servers.factory-knowledge]\ncommand = "node"\nargs = [${JSON.stringify(server)}]\n`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, (prev.trimEnd() ? prev.trimEnd() + "\n\n" : "") + section);
}
function mergeOpencodeMcp(file, server) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  data.mcp = data.mcp && typeof data.mcp === "object" ? data.mcp : {};
  data.mcp.servers = data.mcp.servers && typeof data.mcp.servers === "object" ? data.mcp.servers : {};
  data.mcp.servers["factory-knowledge"] = { type: "local", command: ["node", server], cwd: ".", protocol: "legacy" };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
function removeMcp(file) {
  if (!existsSync(file)) return;
  if (file.endsWith(".toml")) {
    const lines = readFileSync(file, "utf8").split("\n");
    const out = [];
    let skip = false;
    for (const line of lines) {
      if (line.trim() === "[mcp_servers.factory-knowledge]") { skip = true; continue; }
      if (skip && /^\s*\[/.test(line)) skip = false;
      if (!skip) out.push(line);
    }
    writeFileSync(file, out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n");
    return;
  }
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    const hadFlat = data.mcpServers && "factory-knowledge" in data.mcpServers;
    const hadOpencode = data.mcp && data.mcp.servers && "factory-knowledge" in data.mcp.servers;
    if (hadFlat) delete data.mcpServers["factory-knowledge"];
    if (hadOpencode) delete data.mcp.servers["factory-knowledge"];
    if (hadFlat || hadOpencode) writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  } catch { /* unreadable config: remove by hand */ }
}
function registerMcp(canonical, home, noCli = false) {
  const server = join(canonical, "scripts", "knowledge-mcp.mjs");
  const lines = [];
  const files = [];
  const run = (label, bin, args) => {
    if (noCli || !hasBin(bin)) { lines.push(`${label}: skipped (binary absent)`); return; }
    const r = spawnSync(bin, args, { encoding: "utf8", timeout: 60000, maxBuffer: 1024 * 1024 });
    lines.push(r.status === 0 ? `${label}: registered` : `${label}: FAILED (add manually: ${bin} mcp add factory-knowledge -- node ${server})`);
  };
  if (existsSync(join(home, ".config", "opencode")) || hasBin("opencode")) {
    try {
      const file = join(home, ".config", "opencode", "opencode.json");
      mergeOpencodeMcp(file, server);
      lines.push(`opencode: registered in ${file}`);
      files.push(file);
    } catch (e) { lines.push(`opencode: FAILED (${e.message}; add server ${server} by hand)`); }
  }
  if (!noCli && hasBin("claude")) spawnSync("claude", ["mcp", "remove", "factory-knowledge", "--scope", "user"], { encoding: "utf8", timeout: 60000 });
  run("claude", "claude", ["mcp", "add", "factory-knowledge", "--scope", "user", "--", "node", server]);
  const jsonConfigs = [
    { harness: "copilot", dir: join(home, ".copilot"), file: join(home, ".copilot", "mcp-config.json"), extra: { type: "stdio" } },
    { harness: "cursor", dir: join(home, ".cursor"), file: join(home, ".cursor", "mcp.json") },
    { harness: "gemini", dir: join(home, ".gemini"), file: join(home, ".gemini", "settings.json") },
    { harness: "windsurf", dir: join(home, ".codeium", "windsurf"), file: join(home, ".codeium", "windsurf", "mcp_config.json") },
  ];
  for (const cfg of jsonConfigs) {
    if (!existsSync(cfg.dir) && !(cfg.harness === "copilot" && hasBin("copilot"))) continue;
    try {
      mergeJsonMcp(cfg.file, server, cfg.extra);
      lines.push(`${cfg.harness}: registered in ${cfg.file}`);
      files.push(cfg.file);
    } catch (e) { lines.push(`${cfg.harness}: FAILED (${e.message}; add server ${server} by hand)`); }
  }
  if (existsSync(join(home, ".codex")) || hasBin("codex")) {
    try {
      const file = join(home, ".codex", "config.toml");
      mergeCodexToml(file, server);
      lines.push(`codex: registered in ${file}`);
      files.push(file);
    } catch (e) { lines.push(`codex: FAILED (${e.message}; add server ${server} by hand)`); }
  }
  return { lines, files };
}

function runInstall(opts = {}) {
  const home = resolve(opts.home || homedir());
  const canonical = join(home, ".factory");
  const targets = detectTargets(home);
  if (opts.skillsDir) targets.push({ harness: "custom", skillsDir: resolve(opts.skillsDir) });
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
  const instructions = [];
  const bootstrap = bootstrapText(canonical);
  for (const t of targets) {
    const file = instructionFile(t.harness, home);
    if (!file) continue;
    applyBlock(file, bootstrap);
    instructions.push(file);
  }
  const registered = opts.skipMcp ? { lines: ["mcp registration skipped"], files: [] } : registerMcp(canonical, home, !!opts.noCli);
  const mcp = registered.lines;
  const manifestPath = join(canonical, "install-manifest.json");
  writeFileSync(manifestPath, JSON.stringify({ version: VERSION, installedAt: new Date().toISOString(), canonical, source: FACTORY_ROOT, placements, instructions, mcpFiles: registered.files, mcp }, null, 2) + "\n");
  let verifyOk = null;
  if (!opts.skipVerify) {
    const d = spawnSync(process.execPath, [join(canonical, "scripts", "check-skills.mjs")], { encoding: "utf8", timeout: 120000, maxBuffer: 1024 * 1024 });
    verifyOk = d.status === 0;
  }
  return { canonical, targets: targets.map((t) => t.harness), placed, pruned, manifest: manifestPath, mcp, instructions, verifyOk, version: VERSION };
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
    for (const file of m.instructions || []) removeBlock(file);
    for (const file of m.mcpFiles || []) removeMcp(file);
  } catch { /* manifest unreadable: still remove the canonical copy */ }
  if (existsSync(canonical)) {
    const keep = new Set(["memory", "context"]);
    for (const entry of readdirSync(canonical)) {
      if (!keep.has(entry)) rmSync(join(canonical, entry), { recursive: true, force: true });
    }
    if (readdirSync(canonical).length === 0) rmSync(canonical, { recursive: true, force: true });
  }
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
    mkdirSync(join(home, ".cursor"), { recursive: true });
    mkdirSync(join(home, ".codex"), { recursive: true });
    mkdirSync(join(home, ".config", "opencode"), { recursive: true });
    writeFileSync(join(home, ".claude", "CLAUDE.md"), "# My rules\n\nKeep this.\n");
    writeFileSync(join(home, ".codex", "config.toml"), "model = \"x\"\n");
    const custom = join(root, "custom-skills");
    const r1 = runInstall({ home, skillsDir: custom, noCli: true, skipVerify: true });
    check("install places skills for detected harnesses and a custom skills dir", r1.placed > 0 && existsSync(join(home, ".claude", "skills", "triaging-requests", "SKILL.md")) && existsSync(join(home, ".agents", "skills", "triaging-requests", "SKILL.md")) && existsSync(join(custom, "triaging-requests", "SKILL.md")), JSON.stringify(r1.targets));
    check("install adds a managed instruction block and keeps user content", readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("Keep this.") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes(BOOTSTRAP_START) && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("factory-knowledge") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("result envelope") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("digest.md") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("doctor.mjs"), "claude block");
    check("install registers json and toml harness MCP configs", existsSync(join(home, ".cursor", "mcp.json")) && readFileSync(join(home, ".codex", "config.toml"), "utf8").includes("[mcp_servers.factory-knowledge]") && readFileSync(join(home, ".codex", "config.toml"), "utf8").includes("model = \"x\"") && JSON.parse(readFileSync(join(home, ".config", "opencode", "opencode.json"), "utf8")).mcp.servers["factory-knowledge"].protocol === "legacy", "mcp configs");
    check("install writes canonical copy and manifest", existsSync(join(r1.canonical, "scripts", "agents.mjs")) && existsSync(join(r1.canonical, "scripts", "install.mjs")) && existsSync(join(r1.canonical, "scripts", "doctor.mjs")) && existsSync(join(r1.canonical, "skills", "triaging-requests", "SKILL.md")) && existsSync(join(home, ".factory", "install-manifest.json")), r1.canonical);
    const oldSkill = join(home, ".claude", "skills", "old-skill");
    mkdirSync(oldSkill, { recursive: true });
    writeFileSync(join(r1.canonical, "scripts", "old-runner.mjs"), "");
    const m = JSON.parse(readFileSync(r1.manifest, "utf8"));
    m.placements.push({ harness: "claude", from: join(r1.canonical, "skills", "old-skill"), to: oldSkill, kind: "copy" });
    writeFileSync(r1.manifest, JSON.stringify(m));
    const r2 = runInstall({ home, skillsDir: custom, noCli: true, skipVerify: true });
    check("re-install removes a skill and a script the new version no longer ships", r2.pruned === 1 && !existsSync(oldSkill) && !existsSync(join(r1.canonical, "scripts", "old-runner.mjs")), `pruned ${r2.pruned}`);
    check("install is idempotent", r2.placed === r1.placed && existsSync(join(home, ".claude", "skills", "triaging-requests", "SKILL.md")), `${r1.placed} ${r2.placed}`);
    check("re-install keeps one managed block", readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").split(BOOTSTRAP_START).length === 2, "duplicate block");
    const u = runUninstall({ home });
    check("uninstall removes placements and canonical copy", u.removed > 0 && !existsSync(join(home, ".claude", "skills", "triaging-requests")) && !existsSync(join(custom, "triaging-requests")) && !existsSync(join(home, ".factory")), JSON.stringify(u));
    const claudeAfter = readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8");
    const cursorAfter = JSON.parse(readFileSync(join(home, ".cursor", "mcp.json"), "utf8"));
    const opencodeAfter = JSON.parse(readFileSync(join(home, ".config", "opencode", "opencode.json"), "utf8"));
    check("uninstall removes managed instructions and MCP entries, keeps user config", claudeAfter.includes("Keep this.") && !claudeAfter.includes(BOOTSTRAP_START) && !("factory-knowledge" in cursorAfter.mcpServers) && !("factory-knowledge" in opencodeAfter.mcp.servers), "uninstall cleanup");
    mkdirSync(join(home, ".factory", "memory"), { recursive: true });
    writeFileSync(join(home, ".factory", "memory", "memory.jsonl"), "{\"text\":\"keep\"}\n");
    runUninstall({ home });
    check("uninstall keeps memory and context", existsSync(join(home, ".factory", "memory", "memory.jsonl")) && !existsSync(join(home, ".factory", "scripts")), "memory retention");
  } catch (e) {
    problems.push("exception: " + (e.stack || e));
    console.error("install --check: FAIL exception", e);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("install --check: ok - multi-harness install, managed instructions, MCP configs, idempotent re-run, uninstall fixtures pass");
  return problems.length ? 1 : 0;
}

function main(argv) {
  if (argv.includes("--check")) return runFixtures();
  const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const opts = {
    home: flag("--home"),
    skillsDir: flag("--skills-dir"),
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
