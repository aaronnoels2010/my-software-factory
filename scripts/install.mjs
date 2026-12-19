#!/usr/bin/env node
// Cross-platform installer. Places one canonical factory copy per user and
// the skill folders into each detected harness. No shell, no git needed.
// Usage: install.mjs [--home DIR] [--skills-dir DIR] [--link] [--skip-mcp] [--skip-verify]
//        [--uninstall] [--update] [--dry-run] [--check]
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, cpSync, mkdtempSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { digestMemory } from "./workspace-store.mjs";

const FACTORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const versionOf = (root) => existsSync(join(root, "VERSION")) ? readFileSync(join(root, "VERSION"), "utf8").trim() : "dev";
const CANONICAL_DIRS = ["scripts", "skills", "knowledge", "evals", "docs"];
const STORE_DIRS = ["memory", "context", "todo", "goal", "evidence", "context-index"];
const BOOTSTRAP_START = "<!-- factory:start -->";
const BOOTSTRAP_END = "<!-- factory:end -->";

function hasBin(bin) {
  try { return spawnSync(process.platform === "win32" ? "where" : "which", [bin], { encoding: "utf8", timeout: 15000 }).status === 0; } catch { return false; }
}
function detectAntigravity(home) {
  return (
    existsSync(join(home, ".gemini", "config")) ||
    existsSync(join(home, ".gemini", "antigravity")) ||
    existsSync(join(home, ".gemini", "antigravity-cli")) ||
    existsSync(join(home, ".gemini", "antigravity-ide")) ||
    hasBin("agy")
  );
}
const HARNESS_SKILLS = [
  { harness: "claude", dir: (h) => join(h, ".claude", "skills"), detect: (h) => existsSync(join(h, ".claude")) || hasBin("claude") },
  { harness: "agents", dir: (h) => join(h, ".agents", "skills"), detect: () => true },
  { harness: "copilot", dir: (h) => join(h, ".copilot", "skills"), detect: (h) => existsSync(join(h, ".copilot")) || hasBin("copilot") },
  { harness: "codex", dir: (h) => join(h, ".codex", "skills"), detect: (h) => existsSync(join(h, ".codex")) || hasBin("codex") },
  { harness: "opencode", dir: (h) => join(h, ".config", "opencode", "skills"), detect: (h) => existsSync(join(h, ".config", "opencode")) || hasBin("opencode") },
  { harness: "cursor", dir: (h) => join(h, ".cursor", "skills"), detect: (h) => existsSync(join(h, ".cursor")) },
  { harness: "gemini", dir: (h) => join(h, ".gemini", "skills"), detect: (h) => existsSync(join(h, ".gemini")) || hasBin("gemini") },
  { harness: "antigravity", dir: (h) => join(h, ".gemini", "config", "skills"), detect: detectAntigravity },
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
  if (harness === "gemini" || harness === "antigravity") return join(home, ".gemini", "GEMINI.md");
  if (harness === "opencode") return join(home, ".config", "opencode", "AGENTS.md");
  if (harness === "copilot") return join(home, ".copilot", "copilot-instructions.md");
  if (harness === "windsurf") return join(home, ".codeium", "windsurf", "memories", "global_rules.md");
  return null;
}
function bootstrapText(canonical) {
  const root = canonical.replace(/\\/g, "/");
  return [
    BOOTSTRAP_START,
    "## Factory work environment",
    "",
    `The factory work environment lives at \`${root}\`.`,
    "Read and follow the skills in its `skills/` folder. Start every request with `orchestrating-factory`: it triages the request with `triaging-requests` and its route table, sizes the work, and puts the matching row's chain in the result envelope.",
    `When the current git repository has no \`knowledge/adoption.md\` and no session hook adopted it, run \`node ${root}/scripts/adopt-repo.mjs\` there first and tell the user; skip a temporary folder, the home folder and a repository with \`git config factory.adopt false\`.`,
    "Use the `factory-knowledge` MCP server when it is available: `map`, `search`, `status`, `recall`, `remember`, `context_add`, `context_search`, `context_get`, `todo_add`, `todo_list`, `todo_update`, `todo_remove`, `goal_add`, `goal_list`, `goal_update`, `goal_done`, `goal_remove`, `evidence_add`, `evidence_list`, `evidence_rollup`, `evidence_advice`, `context_index_build`, `context_index_status`, `context_index_search`, `context_pack`, `context_impact`.",
    "If the MCP tools are missing, use the shell fallbacks:",
    `- \`node ${root}/scripts/agents.mjs resolve\` routes a request to skills`,
    `- \`node ${root}/scripts/memory.mjs recall\`, \`remember\`, \`update\`, \`forget\`, \`digest\`, \`prune\`, \`compact\` keep durable memory; the global digest at \`${root}/memory/digest.md\` is injected at session start where supported, otherwise read it at session start`,
    `- \`node ${root}/scripts/context.mjs add\`, \`search\`, \`run\`, \`prune\` keep long output out of context; \`--ttl DAYS\` expires entries and secrets are redacted`,
    `- \`node ${root}/scripts/todo.mjs list\`, \`add\`, \`update\`, \`start\`, \`done\`, \`block\`, \`remove\`, \`clear\` track work across sessions; open todos for the current folder are injected at session start where supported`,
    `- \`node ${root}/scripts/goal.mjs list\`, \`add\`, \`update\`, \`block\`, \`reopen\`, \`done\`, \`remove\`, \`clear\` keep durable project goals across sessions; open goals for the current folder are injected at session start where supported`,
    `- \`node ${root}/scripts/status.mjs\` shows open goals and todos, memory, context, evidence, context index, knowledge staleness and install health; the same data is the \`status\` MCP tool`,
    `- \`node ${root}/scripts/evidence.mjs add|import|list|rollup|advice\` records secret-redacted local evidence, rolls up outcome success/cost/latency and prints non-mutating route advice`,
    `- \`node ${root}/scripts/context-index.mjs build|status|search|pack|impact\` builds a rebuildable local SQLite/FTS index, reports freshness, produces cited context packs under a token budget and traces impact`,
    `- \`node ${root}/scripts/harness-smoke.mjs\` runs a noninteractive conformance smoke through installed harnesses and writes a report`,
    `- \`node ${root}/scripts/skill-eval.mjs --live\` runs the routing golden prompts through installed harness CLIs and writes a report`,
    `- \`node ${root}/scripts/handoff.mjs --summary ... --next ...\` writes a session handoff with goals, todos, context, digest, changed files and verification command; secrets are redacted and the latest handoff is injected at session start where supported`,
    `- \`node ${root}/scripts/adopt-repo.mjs [project]\` adopts a repository: detect stack and verify command, a Level and Protected paths, write knowledge/adoption.md, MAP.md, journal.md and starter .repo-map.jsonc`,
    `- \`node ${root}/scripts/guard.mjs [--level L0|L1|L2] -- <command>\` or \`--path FILE\` blocks acts above the level, protected paths and secret-looking arguments (exit 2), and its hook stops the first \`git commit\` of code one time for a \`simplifying-code\` pass, while in OpenCode the finish gate asks for that pass after the commit (\`FACTORY_SIMPLIFY_NUDGE=off\` switches both off); Claude Code, Codex, Gemini, Antigravity and Copilot receive PreToolUse/BeforeTool hook entries, and \`adopt-repo.mjs\` installs git pre-commit and pre-push guards`,
    `- \`node ${root}/scripts/run-record.mjs new|slice|status|log|report|check\` creates and checks runs/<id>/RUN.md for unattended work`,
    `- \`node ${root}/scripts/doctor.mjs\` checks the installed copy, harnesses, MCP configs and stores`,
    `- Every reply ends with the result envelope in \`scripts/report-schema.json\`; validate it with \`node ${root}/scripts/check-report.mjs\`.`,
    `- \`${root}/knowledge/MAP.md\` is the repo map fallback`,
    "Never store secrets in memory, context, todos, goals or knowledge files; stores refuse or redact them and guard.mjs blocks them in commands.",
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

function skillNames(root = FACTORY_ROOT) {
  const base = join(root, "skills");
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
function mergeHookJson(file, event, group, marker) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  data.hooks = data.hooks && typeof data.hooks === "object" ? data.hooks : {};
  data.hooks[event] = Array.isArray(data.hooks[event]) ? data.hooks[event] : [];
  const has = data.hooks[event].some((g) => Array.isArray(g.hooks) && g.hooks.some((h) => typeof h.command === "string" && h.command.includes(marker)));
  if (!has) data.hooks[event].push(group);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
function removeHookJson(file, event, marker) {
  if (!existsSync(file)) return;
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (!data.hooks || !Array.isArray(data.hooks[event])) return;
    data.hooks[event] = data.hooks[event].map((g) => {
      if (!Array.isArray(g.hooks)) return g;
      return { ...g, hooks: g.hooks.filter((h) => !(typeof h.command === "string" && h.command.includes(marker))) };
    }).filter((g) => !Array.isArray(g.hooks) || g.hooks.length > 0);
    if (data.hooks[event].length === 0) delete data.hooks[event];
    if (Object.keys(data.hooks).length === 0) delete data.hooks;
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  } catch { /* unreadable config: remove by hand */ }
}
// Copilot CLI reads flat entries from its own hook file: { version: 1, hooks: { Event: [entry] } }.
function mergeCopilotHook(file, event, entry, marker) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  data.version = 1;
  data.hooks = data.hooks && typeof data.hooks === "object" ? data.hooks : {};
  const list = Array.isArray(data.hooks[event]) ? data.hooks[event] : [];
  data.hooks[event] = [...list.filter((e) => !(typeof e.command === "string" && e.command.includes(marker))), entry];
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
function removeCopilotHook(file, event, marker) {
  if (!existsSync(file)) return;
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (!data.hooks || !Array.isArray(data.hooks[event])) return;
    data.hooks[event] = data.hooks[event].filter((e) => !(typeof e.command === "string" && e.command.includes(marker)));
    if (data.hooks[event].length === 0) delete data.hooks[event];
    if (Object.keys(data.hooks).length === 0) rmSync(file, { force: true });
    else writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  } catch { /* unreadable config: remove by hand */ }
}
// Antigravity reads named hook objects from ~/.gemini/config/hooks.json.
function mergeAntigravityHook(file, name, event, list) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  data[name] = data[name] && typeof data[name] === "object" ? data[name] : {};
  data[name][event] = list;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
function removeAntigravityHook(file, name, event) {
  if (!existsSync(file)) return;
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (!data[name] || typeof data[name] !== "object") return;
    delete data[name][event];
    if (Object.keys(data[name]).length === 0) delete data[name];
    if (Object.keys(data).length === 0) rmSync(file, { force: true });
    else writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  } catch { /* unreadable config: remove by hand */ }
}
function mergeOpencodeInstructions(file, digestFile) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const list = Array.isArray(data.instructions) ? data.instructions : [];
  if (!list.includes(digestFile)) list.push(digestFile);
  data.instructions = list;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
function removeOpencodeInstructions(file, digestFile) {
  if (!existsSync(file)) return;
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(data.instructions)) return;
    data.instructions = data.instructions.filter((entry) => entry !== digestFile);
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  } catch { /* unreadable config: remove by hand */ }
}
function registerPriming(canonical, home, targets) {
  const configured = new Set(targets.map((t) => t.harness));
  const script = join(canonical, "scripts", "memory-prime.mjs").replace(/\\/g, "/");
  const lines = [];
  const entries = [];
  try { digestMemory({ env: { FACTORY_HOME: canonical } }); } catch { /* digest refreshes on next write */ }
  const addHook = (harness, file, event, group, note = "") => {
    try {
      mergeHookJson(file, event, group, script);
      lines.push(`${harness}: digest hook in ${file}${note}`);
      entries.push({ harness, file, kind: "hook", hook: event, value: script });
    } catch (e) { lines.push(`${harness}: priming FAILED (${e.message})`); }
  };
  const addCopilot = (event, entry) => {
    const file = join(home, ".copilot", "hooks", "factory.json");
    try {
      mergeCopilotHook(file, event, entry, script);
      lines.push(`copilot: digest hook in ${file}`);
      entries.push({ harness: "copilot", file, kind: "copilot-hook", hook: event, value: script });
    } catch (e) { lines.push(`copilot: priming FAILED (${e.message})`); }
  };
  if (configured.has("claude")) {
    addHook("claude", join(home, ".claude", "settings.json"), "SessionStart", { hooks: [{ type: "command", command: `node "${script}" claude`, timeout: 10 }] });
  }
  if (configured.has("copilot")) {
    addCopilot("SessionStart", { type: "command", command: `node "${script}" copilot`, timeoutSec: 10 });
  }
  if (configured.has("codex")) {
    addHook("codex", join(home, ".codex", "hooks.json"), "SessionStart", { matcher: "startup|resume|clear|compact|fork", hooks: [{ type: "command", command: `node "${script}" codex`, timeout: 10 }] }, " (trust it once with /hooks)");
  }
  if (configured.has("gemini")) {
    addHook("gemini", join(home, ".gemini", "settings.json"), "SessionStart", { hooks: [{ type: "command", command: `node "${script}" gemini`, timeout: 10000 }] });
  }
  if (configured.has("antigravity")) {
    const file = join(home, ".gemini", "config", "hooks.json");
    try {
      mergeAntigravityHook(file, "factory-priming", "SessionStart", [{ type: "command", command: `node "${script}" antigravity`, timeout: 10 }]);
      lines.push(`antigravity: digest hook in ${file}`);
      entries.push({ harness: "antigravity", file, kind: "antigravity-hook", name: "factory-priming", hook: "SessionStart", value: script });
    } catch (e) { lines.push(`antigravity: priming FAILED (${e.message})`); }
  }
  if (configured.has("opencode")) {
    try {
      const file = join(home, ".config", "opencode", "opencode.json");
      const digestFile = join(canonical, "memory", "digest.md").replace(/\\/g, "/");
      mergeOpencodeInstructions(file, digestFile);
      lines.push(`opencode: digest instruction in ${file}`);
      entries.push({ harness: "opencode", file, kind: "instructions", value: digestFile });
    } catch (e) { lines.push(`opencode: priming FAILED (${e.message})`); }
  }
  return { lines, entries };
}
function registerGuard(canonical, home, targets) {
  const configured = new Set(targets.map((t) => t.harness));
  const script = join(canonical, "scripts", "guard.mjs").replace(/\\/g, "/");
  const lines = [];
  const entries = [];
  const addHook = (harness, file, event, group) => {
    try {
      mergeHookJson(file, event, group, script);
      lines.push(`${harness}: guard hook (${event}) in ${file}`);
      entries.push({ harness, file, kind: "hook", hook: event, value: script });
    } catch (e) { lines.push(`${harness}: guard FAILED (${e.message})`); }
  };
  if (configured.has("claude")) {
    addHook("claude", join(home, ".claude", "settings.json"), "PreToolUse", { matcher: "Bash|Write|Edit|MultiEdit|NotebookEdit", hooks: [{ type: "command", command: `node "${script}" --hook`, timeout: 10 }] });
  }
  if (configured.has("copilot")) {
    const file = join(home, ".copilot", "hooks", "factory.json");
    try {
      mergeCopilotHook(file, "PreToolUse", { type: "command", matcher: "Bash|Write|Edit", command: `node "${script}" --hook`, timeoutSec: 10 }, script);
      lines.push(`copilot: guard hook (PreToolUse) in ${file}`);
      entries.push({ harness: "copilot", file, kind: "copilot-hook", hook: "PreToolUse", value: script });
    } catch (e) { lines.push(`copilot: guard FAILED (${e.message})`); }
  }
  if (configured.has("codex")) {
    addHook("codex", join(home, ".codex", "hooks.json"), "PreToolUse", { matcher: "Bash|apply_patch", hooks: [{ type: "command", command: `node "${script}" --hook`, timeout: 10 }] });
  }
  if (configured.has("gemini")) {
    addHook("gemini", join(home, ".gemini", "settings.json"), "BeforeTool", { matcher: "run_shell_command|write_file|replace|edit_file|write_to_file", hooks: [{ type: "command", name: "factory-guard", command: `node "${script}" --hook`, timeout: 10000 }] });
  }
  if (configured.has("antigravity")) {
    const file = join(home, ".gemini", "config", "hooks.json");
    try {
      mergeAntigravityHook(file, "factory-guard", "PreToolUse", [{ matcher: "run_command|write_file|edit_file|write_to_file|replace", hooks: [{ type: "command", command: `node "${script}" --hook antigravity`, timeout: 10 }] }]);
      lines.push(`antigravity: guard hook (PreToolUse) in ${file}`);
      entries.push({ harness: "antigravity", file, kind: "antigravity-hook", name: "factory-guard", hook: "PreToolUse", value: script });
    } catch (e) { lines.push(`antigravity: guard FAILED (${e.message})`); }
  }
  return { lines, entries };
}
function registerGate(canonical, home, targets) {
  const configured = new Set(targets.map((t) => t.harness));
  const script = join(canonical, "scripts", "finish-gate.mjs").replace(/\\/g, "/");
  const lines = [];
  const entries = [];
  const command = (mode, harness) => `node "${script}" ${mode} ${harness}`;
  const add = (harness, file, entry, write) => {
    try {
      mkdirSync(dirname(file), { recursive: true });
      write();
      lines.push(`${harness}: finish gate in ${file}`);
      entries.push({ harness, file, ...entry });
    } catch (e) { lines.push(`${harness}: finish gate FAILED (${e.message})`); }
  };
  const addHook = (harness, file, event, mode, matcher) => add(harness, file, { kind: "hook", hook: event, value: script }, () => mergeHookJson(file, event, { ...matcher, hooks: [{ type: "command", command: command(mode, harness), timeout: 10 }] }, script));
  if (configured.has("claude")) {
    const file = join(home, ".claude", "settings.json");
    addHook("claude", file, "SessionStart", "--start");
    addHook("claude", file, "Stop", "--end");
  }
  if (configured.has("codex")) {
    const file = join(home, ".codex", "hooks.json");
    addHook("codex", file, "SessionStart", "--start", { matcher: "startup|resume|clear|compact|fork" });
    addHook("codex", file, "Stop", "--end");
  }
  if (configured.has("copilot")) {
    const file = join(home, ".copilot", "hooks", "factory-finish-gate.json");
    const hook = (mode) => [{ type: "command", bash: command(mode, "copilot"), powershell: command(mode, "copilot"), timeoutSec: 10 }];
    add("copilot", file, { kind: "file", value: script }, () => writeFileSync(file, JSON.stringify({ version: 1, hooks: { sessionStart: hook("--start"), agentStop: hook("--end") } }, null, 2) + "\n"));
  }
  if (configured.has("opencode")) {
    const file = join(home, ".config", "opencode", "plugins", "factory-finish-gate.js");
    const plugin = pathToFileURL(join(canonical, "scripts", "finish-gate-opencode.mjs")).href;
    add("opencode", file, { kind: "file", value: plugin }, () => writeFileSync(file, `export { default } from ${JSON.stringify(plugin)};\n`));
  }
  if (configured.has("antigravity")) {
    const file = join(home, ".gemini", "config", "hooks.json");
    add("antigravity", file, { kind: "antigravity-hook", name: "factory-finish-gate", hook: "SessionStart", value: script }, () => mergeAntigravityHook(file, "factory-finish-gate", "SessionStart", [{ type: "command", command: command("--start", "antigravity"), timeout: 10 }]));
    add("antigravity", file, { kind: "antigravity-hook", name: "factory-finish-gate", hook: "Stop", value: script }, () => mergeAntigravityHook(file, "factory-finish-gate", "Stop", [{ type: "command", command: command("--end", "antigravity"), timeout: 10 }]));
  }
  return { lines, entries };
}
function registerMcp(canonical, home, noCli = false, configured = new Set()) {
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
    { harness: "copilot", file: join(home, ".copilot", "mcp-config.json"), extra: { type: "stdio" }, found: existsSync(join(home, ".copilot")) || hasBin("copilot") },
    { harness: "cursor", file: join(home, ".cursor", "mcp.json"), found: existsSync(join(home, ".cursor")) },
    { harness: "gemini", file: join(home, ".gemini", "settings.json"), found: existsSync(join(home, ".gemini")) },
    { harness: "antigravity", file: join(home, ".gemini", "config", "mcp_config.json"), found: configured.has("antigravity") },
    { harness: "windsurf", file: join(home, ".codeium", "windsurf", "mcp_config.json"), found: existsSync(join(home, ".codeium", "windsurf")) },
  ];
  for (const cfg of jsonConfigs) {
    if (!cfg.found) continue;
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
  const sourceRoot = resolve(opts.sourceRoot || FACTORY_ROOT);
  const version = versionOf(sourceRoot);
  const targets = detectTargets(home);
  if (opts.skillsDir) targets.push({ harness: "custom", skillsDir: resolve(opts.skillsDir) });
  const skills = skillNames(sourceRoot);
  if (opts.dryRun) return { canonical, targets: targets.map((t) => t.harness), placed: targets.length * skills.length, dryRun: true, verifyOk: null, mcp: [], priming: [], version };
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
    const src = join(sourceRoot, dir);
    const dest = join(canonical, dir);
    if (resolve(src) === resolve(dest)) continue;
    rmSync(dest, { recursive: true, force: true });
    if (existsSync(src)) cpSync(src, dest, { recursive: true });
  }
  for (const f of ["VERSION", "AGENTS.md", "opencode.jsonc", ".github", ".claude", ".codex"]) {
    const src = join(sourceRoot, f);
    const dest = join(canonical, f);
    if (resolve(src) === resolve(dest)) continue;
    if (existsSync(src)) cpSync(src, dest, { recursive: true });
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
    if (!file || instructions.includes(file)) continue;
    applyBlock(file, bootstrap);
    instructions.push(file);
  }
  const configured = new Set(targets.map((t) => t.harness));
  const registered = opts.skipMcp ? { lines: ["mcp registration skipped"], files: [] } : registerMcp(canonical, home, !!opts.noCli, configured);
  const mcp = registered.lines;
  const priming = registerPriming(canonical, home, targets);
  const guards = registerGuard(canonical, home, targets);
  const gates = registerGate(canonical, home, targets);
  const manifestPath = join(canonical, "install-manifest.json");
  writeFileSync(manifestPath, JSON.stringify({ version, installedAt: new Date().toISOString(), canonical, source: sourceRoot, placements, instructions, mcpFiles: registered.files, mcp, priming: priming.entries, guards: guards.entries, gates: gates.entries }, null, 2) + "\n");
  let verifyOk = null;
  if (!opts.skipVerify) {
    const d = spawnSync(process.execPath, [join(canonical, "scripts", "check-skills.mjs")], { encoding: "utf8", timeout: 120000, maxBuffer: 1024 * 1024 });
    verifyOk = d.status === 0;
  }
  return { canonical, targets: targets.map((t) => t.harness), placed, pruned, manifest: manifestPath, mcp, priming: priming.lines, guards: guards.lines, gates: gates.lines, instructions, verifyOk, version };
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
    const removeEntry = (entry, fallbackHook) => {
      if (entry.kind === "instructions") removeOpencodeInstructions(entry.file, entry.value);
      else if (entry.kind === "copilot-hook") removeCopilotHook(entry.file, entry.hook, entry.value);
      else if (entry.kind === "antigravity-hook") removeAntigravityHook(entry.file, entry.name, entry.hook);
      else if (entry.kind === "hook") removeHookJson(entry.file, entry.hook || fallbackHook, entry.value);
      else if (entry.kind === "file") rmSync(entry.file, { force: true });
    };
    for (const entry of m.priming || []) removeEntry(entry, "SessionStart");
    for (const entry of m.guards || []) removeEntry(entry, "PreToolUse");
    for (const entry of m.gates || []) removeEntry(entry, "Stop");
  } catch { /* manifest unreadable: still remove the canonical copy */ }
  if (existsSync(canonical)) {
    const keep = new Set(STORE_DIRS);
    for (const entry of readdirSync(canonical)) {
      if (!keep.has(entry)) rmSync(join(canonical, entry), { recursive: true, force: true });
    }
    if (readdirSync(canonical).length === 0) rmSync(canonical, { recursive: true, force: true });
  }
  return { removed: removed + 1, canonical };
}

function hasCanonicalSource(dir) {
  return Boolean(dir) && existsSync(join(dir, "scripts")) && existsSync(join(dir, "skills")) && existsSync(join(dir, "knowledge"));
}
function runUpdate(opts = {}) {
  const home = resolve(opts.home || homedir());
  const canonical = join(home, ".factory");
  const manifestPath = join(canonical, "install-manifest.json");
  let manifest = null;
  try { if (existsSync(manifestPath)) manifest = JSON.parse(readFileSync(manifestPath, "utf8")); } catch { /* no manifest: reinstall from a source below */ }
  const snapshotDir = join(canonical, "backups", "update-" + new Date().toISOString().replace(/[:.]/g, "-"));
  let snapshot = null;
  for (const name of STORE_DIRS) {
    const src = join(canonical, name);
    if (!existsSync(src)) continue;
    mkdirSync(snapshotDir, { recursive: true });
    cpSync(src, join(snapshotDir, name), { recursive: true });
    snapshot = snapshotDir;
  }
  const candidates = [];
  if (opts.sourceRoot) candidates.push(resolve(opts.sourceRoot));
  if (opts.repoRoot) candidates.push(resolve(opts.repoRoot));
  candidates.push(FACTORY_ROOT);
  if (manifest?.source) candidates.push(resolve(manifest.source));
  candidates.push(canonical);
  const repoRoot = opts.repoRoot ? resolve(opts.repoRoot) : candidates.find((p) => existsSync(join(p, ".git")) && hasCanonicalSource(p)) || null;
  const sourceRoot = opts.sourceRoot ? resolve(opts.sourceRoot) : repoRoot || candidates.find(hasCanonicalSource) || canonical;
  let pulled = { ok: true, skipped: true, output: "no git checkout; skipped pull" };
  if (repoRoot && !opts.skipPull) {
    const r = spawnSync("git", ["-C", repoRoot, "pull", "--ff-only"], { encoding: "utf8", timeout: 180000, maxBuffer: 2 * 1024 * 1024 });
    pulled = { ok: r.status === 0, status: r.status, output: ((r.stdout || "") + (r.stderr || "")).trim() };
  }
  if (!pulled.ok) return { ok: false, snapshot, sourceRoot, repo: repoRoot, pulled };
  const install = runInstall({ ...opts, home, sourceRoot });
  const doctorScript = join(canonical, "scripts", "doctor.mjs");
  let doctor = { ok: false, output: `missing ${doctorScript}` };
  if (existsSync(doctorScript)) {
    const d = spawnSync(process.execPath, [doctorScript, "--home", home], { encoding: "utf8", timeout: 180000, maxBuffer: 2 * 1024 * 1024 });
    doctor = { ok: d.status === 0, output: ((d.stdout || "") + (d.stderr || "")).trim() };
  }
  return { ok: install.verifyOk !== false && doctor.ok, snapshot, sourceRoot, repo: repoRoot, pulled, install, doctor };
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
    mkdirSync(join(home, ".gemini", "config"), { recursive: true });
    writeFileSync(join(home, ".gemini", "config", "hooks.json"), JSON.stringify({ "user-hook": { SessionStart: [{ type: "command", command: "echo user" }] } }, null, 2) + "\n");
    mkdirSync(join(home, ".config", "opencode"), { recursive: true });
    mkdirSync(join(home, ".copilot"), { recursive: true });
    mkdirSync(join(home, ".codeium", "windsurf", "memories"), { recursive: true });
    writeFileSync(join(home, ".claude", "CLAUDE.md"), "# My rules\n\nKeep this.\n");
    writeFileSync(join(home, ".codex", "config.toml"), "model = \"x\"\n");
    const custom = join(root, "custom-skills");
    const r1 = runInstall({ home, skillsDir: custom, noCli: true, skipVerify: true });
    check("install places skills for detected harnesses and a custom skills dir", r1.placed > 0 && existsSync(join(home, ".claude", "skills", "triaging-requests", "SKILL.md")) && existsSync(join(home, ".agents", "skills", "triaging-requests", "SKILL.md")) && existsSync(join(custom, "triaging-requests", "SKILL.md")), JSON.stringify(r1.targets));
    check("install adds a managed instruction block and keeps user content", readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("Keep this.") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes(BOOTSTRAP_START) && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("factory-knowledge") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("result envelope") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("digest.md") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("todo_add") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("todo.mjs") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("goal_add") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("goal.mjs") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("doctor.mjs") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("status.mjs") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("harness-smoke.mjs") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("search`, `status`, `recall`"), "claude block");
    const bootstrapBlock = readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8");
    check("managed block names orchestrating-factory as the door and the setup fallback", bootstrapBlock.includes("Start every request with `orchestrating-factory`") && bootstrapBlock.includes("knowledge/adoption.md") && bootstrapBlock.includes("adopt-repo.mjs\` there first"), "door");
    check("managed block covers guard, lifecycle and priming", bootstrapBlock.includes("guard.mjs") && bootstrapBlock.includes("PreToolUse") && bootstrapBlock.includes("pre-commit") && bootstrapBlock.includes("prune") && bootstrapBlock.includes("--ttl") && bootstrapBlock.includes("redacted") && bootstrapBlock.includes("latest handoff"), "bootstrap lifecycle");
    check("install writes managed instruction blocks for copilot and windsurf", readFileSync(join(home, ".copilot", "copilot-instructions.md"), "utf8").includes(BOOTSTRAP_START) && readFileSync(join(home, ".codeium", "windsurf", "memories", "global_rules.md"), "utf8").includes(BOOTSTRAP_START), "copilot/windsurf block");
    check("install registers json and toml harness MCP configs", existsSync(join(home, ".cursor", "mcp.json")) && readFileSync(join(home, ".codex", "config.toml"), "utf8").includes("[mcp_servers.factory-knowledge]") && readFileSync(join(home, ".codex", "config.toml"), "utf8").includes("model = \"x\"") && JSON.parse(readFileSync(join(home, ".config", "opencode", "opencode.json"), "utf8")).mcp.servers["factory-knowledge"].protocol === "legacy", "mcp configs");
    check("install writes canonical copy and manifest", existsSync(join(r1.canonical, "scripts", "agents.mjs")) && existsSync(join(r1.canonical, "scripts", "install.mjs")) && existsSync(join(r1.canonical, "scripts", "doctor.mjs")) && existsSync(join(r1.canonical, "scripts", "goal.mjs")) && existsSync(join(r1.canonical, "scripts", "status.mjs")) && existsSync(join(r1.canonical, "scripts", "harness-smoke.mjs")) && existsSync(join(r1.canonical, "scripts", "guard.mjs")) && existsSync(join(r1.canonical, "scripts", "handoff.mjs")) && existsSync(join(r1.canonical, "scripts", "adopt-repo.mjs")) && existsSync(join(r1.canonical, "scripts", "skill-eval.mjs")) && existsSync(join(r1.canonical, "evals", "outcome-golden.json")) && existsSync(join(r1.canonical, "scripts", "improve-factory.mjs")) && existsSync(join(r1.canonical, "skills", "triaging-requests", "SKILL.md")) && existsSync(join(r1.canonical, "skills", "improving-factory", "SKILL.md")) && existsSync(join(home, ".factory", "install-manifest.json")), r1.canonical);
    const installedOutcome = spawnSync(process.execPath, [join(r1.canonical, "scripts", "skill-eval.mjs"), "--check", "--suite", "outcome"], { encoding: "utf8", timeout: 120000, maxBuffer: 2 * 1024 * 1024 });
    check("installed copy runs deterministic outcome eval and ships its guide", installedOutcome.status === 0 && existsSync(join(r1.canonical, "docs", "OUTCOMES.md")) && existsSync(join(r1.canonical, "evals", "fixtures", "verifiers", "node-bug-fix.mjs")), installedOutcome.stderr || installedOutcome.stdout);
    check("installed copy ships evidence ledger and context compiler", existsSync(join(r1.canonical, "scripts", "evidence.mjs")) && existsSync(join(r1.canonical, "scripts", "context-index.mjs")) && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("evidence.mjs") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("context-index.mjs") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("evidence_advice") && readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").includes("context_pack"), "evidence/context index install");
    const claudeSettings = JSON.parse(readFileSync(join(home, ".claude", "settings.json"), "utf8"));
    const geminiSettings = JSON.parse(readFileSync(join(home, ".gemini", "settings.json"), "utf8"));
    const codexHooks = JSON.parse(readFileSync(join(home, ".codex", "hooks.json"), "utf8"));
    const opencodeConfig = JSON.parse(readFileSync(join(home, ".config", "opencode", "opencode.json"), "utf8"));
    const digestPath = join(r1.canonical, "memory", "digest.md").replace(/\\/g, "/");
    check("install registers memory priming hooks and opencode digest instruction", JSON.stringify(claudeSettings.hooks?.SessionStart || "").includes("memory-prime.mjs") && JSON.stringify(geminiSettings.hooks?.SessionStart || "").includes("memory-prime.mjs") && JSON.stringify(codexHooks.hooks?.SessionStart || "").includes("memory-prime.mjs") && opencodeConfig.instructions.includes(digestPath) && existsSync(join(r1.canonical, "memory", "digest.md")), "priming");
    check("install registers Claude, Codex and Gemini guard hooks", JSON.stringify(claudeSettings.hooks?.PreToolUse || "").includes("guard.mjs") && JSON.stringify(claudeSettings.hooks?.PreToolUse || "").includes("--hook") && JSON.stringify(codexHooks.hooks?.PreToolUse || "").includes("guard.mjs") && JSON.stringify(codexHooks.hooks?.PreToolUse || "").includes("apply_patch") && JSON.stringify(geminiSettings.hooks?.BeforeTool || "").includes("guard.mjs") && JSON.stringify(geminiSettings.hooks?.BeforeTool || "").includes("run_shell_command"), "guard hooks");
    const gateFiles = [[join(home, ".claude", "settings.json"), 2], [join(home, ".codex", "hooks.json"), 2], [join(home, ".copilot", "hooks", "factory-finish-gate.json"), 4], [join(home, ".config", "opencode", "plugins", "factory-finish-gate.js"), 1]];
    const gateCount = () => gateFiles.map(([file]) => (existsSync(file) ? readFileSync(file, "utf8").split("finish-gate").length - 1 : 0));
    check("install registers the finish gate at the start and the end", JSON.stringify(gateCount()) === JSON.stringify(gateFiles.map(([, count]) => count)) && JSON.stringify(claudeSettings.hooks?.Stop || "").includes("--end claude") && JSON.stringify(claudeSettings.hooks?.SessionStart || "").includes("--start claude"), JSON.stringify(gateCount()));
    const copilotHookFile = join(home, ".copilot", "hooks", "factory.json");
    const copilotHooks = JSON.parse(readFileSync(copilotHookFile, "utf8"));
    check("install registers Copilot priming and guard hooks in its own hook file", copilotHooks.version === 1 && JSON.stringify(copilotHooks.hooks?.SessionStart || "").includes("memory-prime.mjs") && JSON.stringify(copilotHooks.hooks?.PreToolUse || "").includes("guard.mjs") && JSON.stringify(copilotHooks.hooks?.PreToolUse || "").includes("--hook"), "copilot hooks");
    const agHookFile = join(home, ".gemini", "config", "hooks.json");
    const agHooks = JSON.parse(readFileSync(agHookFile, "utf8"));
    const agMcpFile = join(home, ".gemini", "config", "mcp_config.json");
    check("install places skills and MCP config for Antigravity", existsSync(join(home, ".gemini", "config", "skills", "triaging-requests", "SKILL.md")) && JSON.parse(readFileSync(agMcpFile, "utf8")).mcpServers?.["factory-knowledge"]?.command === "node" && r1.instructions.filter((f) => f === join(home, ".gemini", "GEMINI.md")).length === 1, "antigravity skills/mcp");
    check("install registers Antigravity priming, guard and finish-gate hooks in hooks.json", agHooks["user-hook"] && agHooks["factory-priming"]?.SessionStart?.[0]?.command.includes("memory-prime.mjs") && agHooks["factory-priming"]?.SessionStart?.[0]?.timeout === 10 && agHooks["factory-guard"]?.PreToolUse?.[0]?.matcher.includes("run_command") && agHooks["factory-guard"]?.PreToolUse?.[0]?.hooks?.[0]?.command.includes("--hook antigravity") && agHooks["factory-finish-gate"]?.SessionStart?.[0]?.command.includes("--start antigravity") && agHooks["factory-finish-gate"]?.Stop?.[0]?.command.includes("--end antigravity"), JSON.stringify(agHooks));
    const primeDir = join(root, "prime-memory");
    mkdirSync(primeDir, { recursive: true });
    writeFileSync(join(primeDir, "memory.jsonl"), JSON.stringify({ id: "m-prime", scope: "global", kind: "preference", text: "Prefer small checks", createdAt: "2026-01-01T00:00:00.000Z" }) + "\n");
    const primeGoalDir = join(root, "prime-goal");
    mkdirSync(primeGoalDir, { recursive: true });
    writeFileSync(join(primeGoalDir, "goals.jsonl"), JSON.stringify({ id: "g-prime", objective: "Ship prime goal", status: "active", project: process.cwd(), createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }) + "\n");
    const primeRun = spawnSync(process.execPath, [join(r1.canonical, "scripts", "memory-prime.mjs")], { encoding: "utf8", env: { ...process.env, FACTORY_MEMORY_DIR: primeDir, FACTORY_TODO_DIR: join(root, "prime-todo"), FACTORY_GOAL_DIR: primeGoalDir } });
    let primeJson = {};
    try { primeJson = JSON.parse(primeRun.stdout); } catch { /* checked below */ }
    check("memory-prime emits valid SessionStart context", primeRun.status === 0 && primeJson.hookSpecificOutput?.hookEventName === "SessionStart" && primeJson.hookSpecificOutput?.additionalContext.includes("Prefer small checks") && primeJson.hookSpecificOutput?.additionalContext.includes("Ship prime goal"), primeRun.stdout + primeRun.stderr);
    const copilotPrime = spawnSync(process.execPath, [join(r1.canonical, "scripts", "memory-prime.mjs"), "copilot"], { encoding: "utf8", env: { ...process.env, FACTORY_MEMORY_DIR: primeDir, FACTORY_TODO_DIR: join(root, "prime-todo"), FACTORY_GOAL_DIR: primeGoalDir } });
    let copilotPrimeJson = {};
    try { copilotPrimeJson = JSON.parse(copilotPrime.stdout); } catch { /* checked below */ }
    check("memory-prime copilot prints flat additionalContext", copilotPrime.status === 0 && typeof copilotPrimeJson.additionalContext === "string" && copilotPrimeJson.additionalContext.includes("Prefer small checks") && !copilotPrimeJson.hookSpecificOutput, copilotPrime.stdout + copilotPrime.stderr);
    const agProject = join(root, "ag-project");
    mkdirSync(agProject, { recursive: true });
    const agGoalDir = join(root, "ag-goal");
    mkdirSync(agGoalDir, { recursive: true });
    writeFileSync(join(agGoalDir, "goals.jsonl"), JSON.stringify({ id: "g-ag", objective: "Ship ag stdin goal", status: "active", project: agProject, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }) + "\n");
    const agEnv = { ...process.env, FACTORY_MEMORY_DIR: primeDir, FACTORY_TODO_DIR: join(root, "prime-todo"), FACTORY_GOAL_DIR: agGoalDir };
    const agPrime = spawnSync(process.execPath, [join(r1.canonical, "scripts", "memory-prime.mjs"), "antigravity"], { cwd: root, encoding: "utf8", input: JSON.stringify({ cwd: agProject }), env: agEnv });
    let agPrimeJson = {};
    try { agPrimeJson = JSON.parse(agPrime.stdout); } catch { /* checked below */ }
    const agWsPrime = spawnSync(process.execPath, [join(r1.canonical, "scripts", "memory-prime.mjs"), "antigravity"], { cwd: root, encoding: "utf8", input: JSON.stringify({ workspacePaths: [agProject] }), env: agEnv });
    let agWsPrimeJson = {};
    try { agWsPrimeJson = JSON.parse(agWsPrime.stdout); } catch { /* checked below */ }
    check("memory-prime antigravity reads cwd and workspacePaths from stdin and prints injectSteps", agPrime.status === 0 && agPrimeJson.injectSteps?.[0]?.systemMessage?.systemMessage?.includes("Prefer small checks") && agPrimeJson.injectSteps[0].systemMessage.systemMessage.includes("Ship ag stdin goal") && !agPrimeJson.hookSpecificOutput && agWsPrime.status === 0 && agWsPrimeJson.injectSteps?.[0]?.systemMessage?.systemMessage?.includes("Ship ag stdin goal"), agPrime.stdout + agWsPrime.stdout);
    const oldSkill = join(home, ".claude", "skills", "old-skill");
    mkdirSync(oldSkill, { recursive: true });
    writeFileSync(join(r1.canonical, "scripts", "old-runner.mjs"), "");
    const m = JSON.parse(readFileSync(r1.manifest, "utf8"));
    m.placements.push({ harness: "claude", from: join(r1.canonical, "skills", "old-skill"), to: oldSkill, kind: "copy" });
    writeFileSync(r1.manifest, JSON.stringify(m));
    const r2 = runInstall({ home, skillsDir: custom, noCli: true, skipVerify: true });
    check("re-install removes a skill and a script the new version no longer ships", r2.pruned === 1 && !existsSync(oldSkill) && !existsSync(join(r1.canonical, "scripts", "old-runner.mjs")), `pruned ${r2.pruned}`);
    check("install is idempotent", r2.placed === r1.placed && existsSync(join(home, ".claude", "skills", "triaging-requests", "SKILL.md")), `${r1.placed} ${r2.placed}`);
    check("re-install keeps one priming hook per harness", readFileSync(join(home, ".claude", "settings.json"), "utf8").split("memory-prime.mjs").length === 2 && readFileSync(join(home, ".codex", "hooks.json"), "utf8").split("memory-prime.mjs").length === 2 && readFileSync(join(home, ".gemini", "settings.json"), "utf8").split("memory-prime.mjs").length === 2 && JSON.parse(readFileSync(join(home, ".config", "opencode", "opencode.json"), "utf8")).instructions.filter((x) => x === digestPath).length === 1, "duplicate priming");
    check("re-install keeps one guard hook per harness", readFileSync(join(home, ".claude", "settings.json"), "utf8").split("guard.mjs").length === 2 && readFileSync(join(home, ".codex", "hooks.json"), "utf8").split("guard.mjs").length === 2 && readFileSync(join(home, ".gemini", "settings.json"), "utf8").split("guard.mjs").length === 2 && readFileSync(copilotHookFile, "utf8").split("guard.mjs").length === 2 && readFileSync(copilotHookFile, "utf8").split("memory-prime.mjs").length === 2 && readFileSync(agHookFile, "utf8").split("guard.mjs").length === 2 && readFileSync(agHookFile, "utf8").split("memory-prime.mjs").length === 2 && readFileSync(agHookFile, "utf8").split("finish-gate.mjs").length === 3, "duplicate guard");
    check("re-install keeps one finish gate per harness", JSON.stringify(gateCount()) === JSON.stringify(gateFiles.map(([, count]) => count)), JSON.stringify(gateCount()));
    check("re-install keeps one managed block", readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8").split(BOOTSTRAP_START).length === 2, "duplicate block");
    const u = runUninstall({ home });
    check("uninstall removes placements and canonical code, keeps stores", u.removed > 0 && !existsSync(join(home, ".claude", "skills", "triaging-requests")) && !existsSync(join(custom, "triaging-requests")) && !existsSync(join(home, ".factory", "scripts")) && !existsSync(join(home, ".factory", "install-manifest.json")), JSON.stringify(u));
    check("uninstall removes the finish gate", gateCount().every((count) => count === 0) && !existsSync(gateFiles[2][0]) && !existsSync(gateFiles[3][0]), JSON.stringify(gateCount()));
    const claudeAfter = readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8");
    const cursorAfter = JSON.parse(readFileSync(join(home, ".cursor", "mcp.json"), "utf8"));
    const opencodeAfter = JSON.parse(readFileSync(join(home, ".config", "opencode", "opencode.json"), "utf8"));
    check("uninstall removes managed instructions and MCP entries, keeps user config", claudeAfter.includes("Keep this.") && !claudeAfter.includes(BOOTSTRAP_START) && !("factory-knowledge" in cursorAfter.mcpServers) && !("factory-knowledge" in opencodeAfter.mcp.servers) && !readFileSync(join(home, ".copilot", "copilot-instructions.md"), "utf8").includes(BOOTSTRAP_START) && !readFileSync(join(home, ".codeium", "windsurf", "memories", "global_rules.md"), "utf8").includes(BOOTSTRAP_START), "uninstall cleanup");
    check("uninstall removes memory priming config", !claudeAfter.includes("memory-prime.mjs") && !readFileSync(join(home, ".codex", "hooks.json"), "utf8").includes("memory-prime.mjs") && !readFileSync(join(home, ".gemini", "settings.json"), "utf8").includes("memory-prime.mjs") && !(opencodeAfter.instructions || []).some((x) => String(x).includes("digest.md")), "priming cleanup");
    check("uninstall removes guard hooks", !readFileSync(join(home, ".claude", "settings.json"), "utf8").includes("guard.mjs") && !readFileSync(join(home, ".codex", "hooks.json"), "utf8").includes("guard.mjs") && !readFileSync(join(home, ".gemini", "settings.json"), "utf8").includes("guard.mjs") && !existsSync(copilotHookFile), "guard cleanup");
    const agHooksAfter = JSON.parse(readFileSync(agHookFile, "utf8"));
    const agMcpAfter = JSON.parse(readFileSync(agMcpFile, "utf8"));
    check("uninstall removes Antigravity hooks, skills and MCP while preserving user hooks", !existsSync(join(home, ".gemini", "config", "skills", "triaging-requests")) && !("factory-knowledge" in agMcpAfter.mcpServers) && agHooksAfter["user-hook"] && !agHooksAfter["factory-priming"] && !agHooksAfter["factory-guard"] && !agHooksAfter["factory-finish-gate"], JSON.stringify(agHooksAfter));
    mkdirSync(join(home, ".factory", "memory"), { recursive: true });
    mkdirSync(join(home, ".factory", "context"), { recursive: true });
    mkdirSync(join(home, ".factory", "todo"), { recursive: true });
    mkdirSync(join(home, ".factory", "goal"), { recursive: true });
    writeFileSync(join(home, ".factory", "memory", "memory.jsonl"), "{\"text\":\"keep\"}\n");
    writeFileSync(join(home, ".factory", "context", "c-keep.json"), "{\"id\":\"c-keep\",\"text\":\"keep\"}");
    writeFileSync(join(home, ".factory", "todo", "todos.jsonl"), "{\"id\":\"t-keep\",\"title\":\"keep\",\"status\":\"pending\"}\n");
    writeFileSync(join(home, ".factory", "goal", "goals.jsonl"), "{\"id\":\"g-keep\",\"objective\":\"keep\",\"status\":\"active\"}\n");
    mkdirSync(join(home, ".factory", "evidence"), { recursive: true });
    mkdirSync(join(home, ".factory", "context-index"), { recursive: true });
    writeFileSync(join(home, ".factory", "evidence", "events.jsonl"), "{\"id\":\"ev-keep\",\"kind\":\"note\",\"text\":\"keep\",\"capturedAt\":\"2026-01-01T00:00:00.000Z\"}\n");
    writeFileSync(join(home, ".factory", "context-index", "index-keep.sqlite"), "keep");
    runUninstall({ home });
    check("uninstall keeps memory, context, todos and goals", existsSync(join(home, ".factory", "memory", "memory.jsonl")) && existsSync(join(home, ".factory", "context", "c-keep.json")) && existsSync(join(home, ".factory", "todo", "todos.jsonl")) && existsSync(join(home, ".factory", "goal", "goals.jsonl")) && !existsSync(join(home, ".factory", "scripts")), "store retention");
    check("uninstall keeps evidence ledger and context index", existsSync(join(home, ".factory", "evidence", "events.jsonl")) && existsSync(join(home, ".factory", "context-index", "index-keep.sqlite")), "new store retention");
    if (hasBin("git")) {
      const git = (cwd, args) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 60000, env: { ...process.env, GIT_AUTHOR_NAME: "factory", GIT_AUTHOR_EMAIL: "factory@example.invalid", GIT_COMMITTER_NAME: "factory", GIT_COMMITTER_EMAIL: "factory@example.invalid" } });
      const updHome = join(root, "upd-home");
      for (const dir of [".claude", ".codex", ".config/opencode"]) mkdirSync(join(updHome, dir), { recursive: true });
      const updRepo = join(root, "upd-repo");
      mkdirSync(updRepo, { recursive: true });
      for (const name of ["scripts", "skills", "knowledge"]) cpSync(join(FACTORY_ROOT, name), join(updRepo, name), { recursive: true });
      writeFileSync(join(updRepo, "VERSION"), "1.0.0\n");
      const origin = join(root, "upd-origin.git");
      mkdirSync(origin, { recursive: true });
      if (git(updRepo, ["init"]).status !== 0 || git(origin, ["init", "--bare"]).status !== 0) throw new Error("git init failed");
      git(updRepo, ["checkout", "-B", "main"]);
      git(updRepo, ["add", "."]);
      if (git(updRepo, ["commit", "-m", "seed"]).status !== 0) throw new Error("git commit failed");
      git(updRepo, ["remote", "add", "origin", origin]);
      if (git(updRepo, ["push", "-u", "origin", "main"]).status !== 0) throw new Error("git push failed");
      runInstall({ home: updHome, noCli: true, skipVerify: true, sourceRoot: updRepo });
      const updCanonical = join(updHome, ".factory");
      mkdirSync(join(updCanonical, "memory"), { recursive: true });
      mkdirSync(join(updCanonical, "context"), { recursive: true });
      mkdirSync(join(updCanonical, "todo"), { recursive: true });
      mkdirSync(join(updCanonical, "goal"), { recursive: true });
      writeFileSync(join(updCanonical, "memory", "memory.jsonl"), JSON.stringify({ id: "m-keep", scope: "global", kind: "fact", text: "Keep me", createdAt: "2026-01-01T00:00:00.000Z" }) + "\n");
      writeFileSync(join(updCanonical, "context", "context.jsonl"), JSON.stringify({ id: "c-keep", text: "Keep context" }) + "\n");
      writeFileSync(join(updCanonical, "todo", "todos.jsonl"), JSON.stringify({ id: "t-keep", title: "Keep todo", status: "pending", project: updRepo }) + "\n");
      writeFileSync(join(updCanonical, "goal", "goals.jsonl"), JSON.stringify({ id: "g-keep", objective: "Keep goal", status: "active", project: updRepo, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }) + "\n");
      mkdirSync(join(updCanonical, "evidence"), { recursive: true });
      mkdirSync(join(updCanonical, "context-index"), { recursive: true });
      writeFileSync(join(updCanonical, "evidence", "events.jsonl"), JSON.stringify({ id: "ev-keep", kind: "note", text: "Keep evidence", capturedAt: "2026-01-01T00:00:00.000Z" }) + "\n");
      writeFileSync(join(updCanonical, "context-index", "index-keep.sqlite"), "keep");
      writeFileSync(join(updRepo, "VERSION"), "1.0.1\n");
      git(updRepo, ["add", "VERSION"]);
      git(updRepo, ["commit", "-m", "bump"]);
      git(updRepo, ["push"]);
      git(updRepo, ["reset", "--hard", "HEAD~1"]);
      const upd = runUpdate({ home: updHome, noCli: true, skipVerify: true, repoRoot: updRepo, sourceRoot: updRepo });
      check("update snapshots evidence ledger and context index", Boolean(upd.snapshot) && existsSync(join(upd.snapshot, "evidence", "events.jsonl")) && existsSync(join(upd.snapshot, "context-index", "index-keep.sqlite")), JSON.stringify({ snapshot: upd.snapshot }));
      check("update snapshots stores, pulls, reinstalls and runs doctor", upd.ok === true && upd.pulled.ok === true && upd.install.version === "1.0.1" && Boolean(upd.snapshot) && existsSync(join(upd.snapshot, "memory", "memory.jsonl")) && existsSync(join(upd.snapshot, "context", "context.jsonl")) && existsSync(join(upd.snapshot, "todo", "todos.jsonl")) && existsSync(join(upd.snapshot, "goal", "goals.jsonl")) && upd.doctor.ok === true && upd.doctor.output.includes("doctor:") && readFileSync(join(updCanonical, "memory", "memory.jsonl"), "utf8").includes("Keep me") && readFileSync(join(updCanonical, "todo", "todos.jsonl"), "utf8").includes("Keep todo") && readFileSync(join(updCanonical, "goal", "goals.jsonl"), "utf8").includes("Keep goal"), JSON.stringify({ ok: upd.ok, pulled: upd.pulled, version: upd.install?.version, doctor: upd.doctor }));
    }
  } catch (e) {
    problems.push("exception: " + (e.stack || e));
    console.error("install --check: FAIL exception", e);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  if (!problems.length) console.log("install --check: ok - multi-harness install, managed instructions, MCP configs, memory priming, update, idempotent re-run and uninstall fixtures pass");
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
  if (argv.includes("--update")) {
    const r = runUpdate(opts);
    console.log(`update: snapshot ${r.snapshot || "none (no persistent stores yet)"}`);
    console.log(`update: ${r.pulled.skipped ? "pull skipped (" + r.pulled.output + ")" : r.pulled.ok ? "pull ok" : "pull FAILED"}${r.repo ? " at " + r.repo : ""}`);
    if (!r.pulled.ok) console.log(r.pulled.output);
    if (r.install) {
      console.log(`update: installed version ${r.install.version} from ${r.sourceRoot}`);
      console.log(`update: placements: ${r.install.placed}; check-skills ${r.install.verifyOk === false ? "FAILED" : "ok"}`);
    }
    if (r.doctor) console.log(r.doctor.output);
    return r.ok ? 0 : 1;
  }
  const r = runInstall(opts);
  console.log(`install: version ${r.version}`);
  console.log(`install: canonical copy at ${r.canonical}`);
  console.log(`install: harnesses [${r.targets.join(", ") || "none detected"}]; skill placements: ${r.placed}; removed skills: ${r.pruned ?? 0}`);
  for (const line of r.mcp || []) console.log(`install: mcp ${line}`);
  for (const line of r.guards || []) console.log(`install: guard ${line}`);
  for (const line of r.gates || []) console.log(`install: gate ${line}`);
  if (r.verifyOk !== null) console.log("install: check-skills " + (r.verifyOk ? "ok" : "FAILED - run node " + join(r.canonical, "scripts", "check-skills.mjs")));
  if (r.dryRun) console.log("install: dry run, nothing written");
  console.log(`install: next: run node "${join(r.canonical, "scripts", "agents.mjs")}" write in each repo that wants the tier agents`);
  return r.verifyOk === false ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("install.mjs")) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error("install: " + (e.stack || e)); process.exitCode = 1; }
}
export { runInstall, runUninstall, runUpdate, detectTargets };
