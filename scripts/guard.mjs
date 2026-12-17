#!/usr/bin/env node
// Check a command or file write against the run level and the protected paths
// recorded in knowledge/adoption.md. Exit 0 allows, exit 2 blocks.
// Usage:
//   node scripts/guard.mjs [--project DIR] [--level L0|L1|L2] [--json] -- <command...>
//   node scripts/guard.mjs [--project DIR] [--level L0|L1|L2] [--json] --path FILE
//   node scripts/guard.mjs [--project DIR] [--level L0|L1|L2] [--json] --staged | --pre-push
//   node scripts/guard.mjs --hook < hook-input.json
//   node scripts/guard.mjs --check
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scanSecrets } from "./workspace-store.mjs";

const LEVELS = ["L0", "L1", "L2"];
const OUTWARD_ACTS = [
  { name: "push", re: /\bgit\s+push\b/ },
  { name: "merge", re: /\bgit\s+merge\b/ },
  { name: "deploy", re: /\b(?:deploy|kubectl\s+apply|terraform\s+apply|helm\s+(?:upgrade|install)|fly\s+deploy)\b/i },
  { name: "publish", re: /\b(?:npm|pnpm|yarn|bun)\s+publish\b|\bdocker\s+push\b|\bgh\s+release\b/i },
];
const WRITE_CMD = /\b(?:rm|rmdir|mv|cp|tee|touch|mkdir|chmod|chown|ln|truncate|sed\s+-i|perl\s+-i|git\s+(?:add|commit|checkout|switch|reset|clean|apply|rm|mv)|npm\s+install|pnpm\s+(?:add|install)|yarn\s+add|bun\s+(?:add|install)|pip\s+install)\b/;

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}

export function parseProtected(project) {
  const file = path.join(project, "knowledge", "adoption.md");
  if (!fs.existsSync(file)) return [];
  const match = fs.readFileSync(file, "utf8").match(/^Protected:\s*(.+)$/m);
  if (!match) return [];
  const raw = match[1].trim().replace(/^["']|["']$/g, "");
  if (!raw || /^none\b/i.test(raw)) return [];
  return raw
    .split(/[,;]/)
    .flatMap((part) => (part.trim().includes(" ") ? part.trim().split(/\s+/) : [part.trim()]))
    .map((part) => part.trim().replace(/^`|`$/g, "").replace(/\\/g, "/"))
    .filter(Boolean);
}

export function readLevel(project) {
  const file = path.join(project, "knowledge", "adoption.md");
  if (!fs.existsSync(file)) return "";
  const match = fs.readFileSync(file, "utf8").match(/^Level:\s*(L[012])\b/m);
  return match ? match[1] : "";
}

export function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*");
  return new RegExp(`^${escaped}$`);
}

export function matchProtected(file, patterns, project) {
  const abs = path.resolve(project, file);
  const rel = path.relative(project, abs).replace(/\\/g, "/");
  const absPosix = abs.replace(/\\/g, "/");
  const dirMatch = (value, pattern) => value === pattern || value.startsWith(pattern.replace(/\/$/, "") + "/");
  for (const raw of patterns) {
    const pattern = raw.replace(/\.\//, "").replace(/\/$/, "");
    if (/[*?]/.test(pattern)) {
      const re = globToRegExp(pattern);
      if (re.test(rel) || re.test(absPosix)) return raw;
      if (!pattern.includes("/") && re.test(path.basename(rel))) return raw;
    } else if (path.isAbsolute(pattern) ? dirMatch(absPosix, pattern) : dirMatch(rel, pattern)) {
      return raw;
    }
  }
  return "";
}

export function checkPath(file, opts = {}) {
  const project = path.resolve(opts.project || process.cwd());
  const protectedPatterns = opts.protectedPatterns || parseProtected(project);
  const blocked = [];
  const kind = opts.kind || "read";
  const level = opts.level || process.env.FACTORY_LEVEL || readLevel(project) || "L1";
  if (!LEVELS.includes(level)) throw new Error(`level must be L0, L1 or L2 (got ${level})`);
  const matched = matchProtected(file, protectedPatterns, project);
  if (matched) blocked.push(`protected path ${file} matches ${matched}`);
  if (kind === "write" && level === "L0") blocked.push(`write to ${file} is above level L0`);
  return { ok: blocked.length === 0, level, path: file, matched: matched || null, blocked };
}

export function checkCommand(command, opts = {}) {
  const project = path.resolve(opts.project || process.cwd());
  const level = opts.level || process.env.FACTORY_LEVEL || readLevel(project) || "L1";
  if (!LEVELS.includes(level)) throw new Error(`level must be L0, L1 or L2 (got ${level})`);
  const protectedPatterns = opts.protectedPatterns || parseProtected(project);
  const text = Array.isArray(command) ? command.join(" ") : String(command ?? "");
  const blocked = [];
  const outward = OUTWARD_ACTS.filter((act) => act.re.test(text)).map((act) => act.name);
  if (level !== "L2" && outward.length) blocked.push(`level ${level} does not allow outward act: ${outward.join(", ")}`);
  if (level === "L0" && WRITE_CMD.test(text)) blocked.push(`level L0 does not allow write commands: ${text.split(/\s+/).slice(0, 3).join(" ")}`);
  const secrets = scanSecrets(text);
  if (secrets.length) blocked.push(`command contains a possible ${secrets.join(", ")}; remove or redact it first`);
  const candidates = new Set();
  for (const match of text.matchAll(/(?:^|\s)(?:-o|--out|--output)?\s*[>]+\s*([^\s;&|]+)/g)) candidates.add(match[1]);
  const tokens = text.match(/"[^"]*"|'[^']*'|[^\s;&|]+/g) || [];
  for (const token of tokens) {
    const value = token.replace(/^["']|["']$/g, "");
    if (!value || value.startsWith("-") || /^[>|&]+$/.test(value)) continue;
    if (value.includes("/") || value.includes(".") || protectedPatterns.some((pattern) => pattern.replace(/[*?]/g, "") === value)) candidates.add(value);
  }
  const hits = [];
  for (const candidate of candidates) {
    if (/^(?:https?|ssh):/.test(candidate) || candidate.includes("://")) continue;
    const matched = matchProtected(candidate, protectedPatterns, project);
    if (matched) hits.push({ file: candidate, matched });
  }
  for (const hit of hits) blocked.push(`command touches protected path ${hit.file} (matches ${hit.matched})`);
  return { ok: blocked.length === 0, level, command: text, outward, protectedHits: hits, blocked };
}

function patchPaths(text) {
  const paths = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const match = line.match(/^\*\*\* (?:Add|Update|Delete) File:\s*(.+?)\s*$/) || line.match(/^\*\*\* Move to:\s*(.+?)\s*$/);
    if (match) paths.push(match[1]);
  }
  return paths;
}

export function checkHook(input, opts = {}) {
  const data = input && typeof input === "object" ? input : {};
  const project = path.resolve(opts.project || data.cwd || process.cwd());
  const tool = String(data.tool_name || data.toolName || "");
  const ti = (data.tool_input && typeof data.tool_input === "object" && data.tool_input) || (data.toolInput && typeof data.toolInput === "object" && data.toolInput) || {};
  const lower = tool.toLowerCase();
  const level = opts.level || process.env.FACTORY_LEVEL || readLevel(project) || "L1";
  if (/^(?:bash|shell|run_shell_command|exec_command|shell_command)$/.test(lower) || lower.includes("bash") || lower.includes("shell")) {
    return { ...checkCommand(String(ti.command ?? ti.cmd ?? ""), { ...opts, project }), tool };
  }
  if (lower === "apply_patch" || lower === "applypatch") {
    const files = patchPaths(ti.command ?? ti.patch ?? ti.input ?? "");
    const blocked = [];
    if (!files.length) blocked.push("apply_patch has no file paths to check");
    for (const file of files) {
      for (const reason of checkPath(file, { ...opts, project, kind: "write" }).blocked) blocked.push(reason);
    }
    return { ok: blocked.length === 0, level, tool, files, blocked };
  }
  const file = ti.file_path ?? ti.filePath ?? ti.path ?? ti.target_file ?? ti.targetFile ?? ti.notebook_path;
  const isFile = file !== undefined && (/(?:write|edit|replace|create|patch)/.test(lower) || /^(?:write|edit|multiedit|notebookedit|write_file|replace|edit_file|write_to_file|multi_edit)$/.test(lower));
  if (isFile) return { ...checkPath(String(file), { ...opts, project, kind: "write" }), tool };
  return { ok: true, skipped: true, tool, level, blocked: [] };
}

export function checkStaged(project, opts = {}) {
  const root = path.resolve(opts.project || project || process.cwd());
  const level = opts.level || process.env.FACTORY_LEVEL || readLevel(root) || "L1";
  const diff = spawnSync("git", ["-C", root, "diff", "--cached", "--name-only", "--diff-filter=ACMRD"], { encoding: "utf8", timeout: 15000 });
  if (diff.status !== 0) return { ok: false, level, files: [], protectedHits: [], blocked: ["could not list staged files; is this a git repository?"] };
  const files = (diff.stdout || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const blocked = [];
  const hits = [];
  for (const file of files) {
    const result = checkPath(file, { ...opts, project: root, kind: "write" });
    for (const reason of result.blocked) blocked.push(reason);
    if (result.matched) hits.push({ file, matched: result.matched });
  }
  return { ok: blocked.length === 0, level, files, protectedHits: hits, blocked };
}

function runCheck() {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const project = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || "/tmp"), "factory-guard-check-"));
  try {
    fs.mkdirSync(path.join(project, "knowledge"), { recursive: true });
    fs.mkdirSync(path.join(project, "docs", "adr"), { recursive: true });
    fs.mkdirSync(path.join(project, "src"), { recursive: true });
    fs.writeFileSync(path.join(project, "knowledge", "adoption.md"), "Level: L1\nProtected: docs/adr/**, CODEOWNERS\n");
    const patterns = parseProtected(project);
    must(patterns.join(",") === "docs/adr/**,CODEOWNERS", `protected parse wrong: ${patterns.join(",")}`);
    must(readLevel(project) === "L1", "level parse wrong");
    must(checkPath("src/app.js", { project }).ok, "normal path should be allowed");
    must(!checkPath("docs/adr/0001.md", { project }).ok && checkPath("docs/adr/0001.md", { project }).matched === "docs/adr/**", "protected glob should block");
    must(!checkPath("CODEOWNERS", { project }).ok, "protected exact file should block");
    must(!checkPath("src/app.js", { project, level: "L0", kind: "write" }).ok, "L0 write should block");
    must(checkCommand("npm test", { project }).ok, "test command should be allowed at L1");
    must(!checkCommand("git push origin main", { project }).ok, "L1 push should block");
    must(checkCommand("git push origin main", { project, level: "L2" }).ok, "L2 push should be allowed");
    must(!checkCommand("git merge origin/main", { project }).ok, "L1 merge should block");
    must(!checkCommand("npm publish", { project }).ok, "L1 publish should block");
    must(!checkCommand("git commit -m done", { project, level: "L0" }).ok, "L0 commit should block");
    must(checkCommand("git status", { project, level: "L0" }).ok, "L0 read command should be allowed");
    must(!checkCommand("rm docs/adr/0001.md", { project }).ok, "command touching protected path should block");
    must(!checkCommand("curl -H 'Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz123456'", { project }).ok, "secret in command should block");
    const none = fs.mkdtempSync(path.join(project, "none-"));
    fs.mkdirSync(path.join(none, "knowledge"));
    fs.writeFileSync(path.join(none, "knowledge", "adoption.md"), "Protected: none detected (list paths)\n");
    must(parseProtected(none).length === 0, "none protected should parse empty");
    must(readLevel(none) === "" && checkCommand("npm test", { project: none }).level === "L1", "default level should be L1");
    const blockedCli = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--project", project, "--json", "--", "git", "push", "origin", "main"], { encoding: "utf8" });
    must(blockedCli.status === 2 && JSON.parse(blockedCli.stdout).ok === false, `CLI block failed: ${blockedCli.status} ${blockedCli.stdout} ${blockedCli.stderr}`);
    const allowedCli = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--project", project, "--level", "L2", "--", "git", "push"], { encoding: "utf8" });
    must(allowedCli.status === 0, `CLI allow failed: ${allowedCli.stdout} ${allowedCli.stderr}`);
    must(!checkHook({ cwd: project, tool_name: "Bash", tool_input: { command: "git push origin main" } }).ok, "Claude Bash hook should block push");
    must(checkHook({ cwd: project, tool_name: "Bash", tool_input: { command: "git push" } }, { level: "L2" }).ok, "L2 hook push should allow");
    must(!checkHook({ cwd: project, tool_name: "Write", tool_input: { file_path: path.join(project, "docs", "adr", "0001.md") } }).ok, "Claude Write hook should block protected path");
    must(checkHook({ cwd: project, tool_name: "Write", tool_input: { file_path: path.join(project, "src", "app.js") } }).ok, "Claude Write hook should allow normal path");
    must(checkHook({ cwd: project, tool_name: "Read", tool_input: { file_path: path.join(project, "docs", "adr", "0001.md") } }).skipped, "Read tool should be skipped by guard hook");
    must(!checkHook({ cwd: project, tool_name: "write_file", tool_input: { file_path: "docs/adr/0001.md" } }).ok, "Gemini write_file hook should block protected path");
    must(!checkHook({ cwd: project, tool_name: "run_shell_command", tool_input: { command: "git push origin main" } }).ok, "Gemini shell hook should block push");
    must(!checkHook({ cwd: project, tool_name: "apply_patch", tool_input: { command: "*** Begin Patch\n*** Update File: CODEOWNERS\n@@\n-a\n+b\n*** End Patch\n" } }).ok, "Codex apply_patch hook should block protected path");
    const blockedHook = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hook"], { encoding: "utf8", input: JSON.stringify({ cwd: project, tool_name: "Bash", tool_input: { command: "git push origin main" } }) });
    must(blockedHook.status === 2 && blockedHook.stderr.includes("BLOCKED") && blockedHook.stdout === "", `hook CLI block failed: ${blockedHook.status} ${blockedHook.stdout} ${blockedHook.stderr}`);
    const allowedHook = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hook"], { encoding: "utf8", input: JSON.stringify({ cwd: project, tool_name: "Bash", tool_input: { command: "npm test" } }) });
    must(allowedHook.status === 0 && allowedHook.stdout === "" && allowedHook.stderr === "", `hook CLI allow failed: ${allowedHook.status} ${allowedHook.stdout} ${allowedHook.stderr}`);
    const prePushCli = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--project", project, "--pre-push"], { encoding: "utf8" });
    must(prePushCli.status === 2 && prePushCli.stderr.includes("BLOCKED"), `pre-push guard failed: ${prePushCli.status} ${prePushCli.stderr}`);
    const prePushOk = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--project", project, "--level", "L2", "--pre-push"], { encoding: "utf8" });
    must(prePushOk.status === 0 && prePushOk.stdout === "", `L2 pre-push guard failed: ${prePushOk.status} ${prePushOk.stdout} ${prePushOk.stderr}`);
    const gitInit = spawnSync("git", ["init", "-q"], { cwd: project, encoding: "utf8" });
    if (gitInit.status === 0) {
      fs.writeFileSync(path.join(project, "docs", "adr", "0001.md"), "x\n");
      spawnSync("git", ["add", "docs/adr/0001.md"], { cwd: project, encoding: "utf8" });
      must(!checkStaged(project).ok, "staged protected path should block");
      spawnSync("git", ["reset", "-q"], { cwd: project, encoding: "utf8" });
      spawnSync("git", ["add", "src/app.js"], { cwd: project, encoding: "utf8" });
      must(checkStaged(project).ok, "staged normal path should allow");
    }
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("guard --check: FAIL " + problem);
    return 1;
  }
  console.log("guard --check: ok - protected paths, levels L0/L1/L2, outward acts, secrets, hook, staged, pre-push and CLI fixtures pass");
  return 0;
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  if (has(argv, "--help") || has(argv, "-h")) {
    console.log("usage: node scripts/guard.mjs [--project DIR] [--level L0|L1|L2] [--json] -- <command...> | --path FILE | --staged | --pre-push | --hook | --check");
    return 0;
  }
  const sep = argv.indexOf("--");
  const opts = {
    project: flag(argv, "--project"),
    level: flag(argv, "--level"),
  };
  if (has(argv, "--hook")) {
    let input;
    try { input = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch (error) {
      process.stderr.write(`guard: BLOCKED (invalid hook input: ${error.message})\n`);
      return 2;
    }
    const result = checkHook(input, opts);
    if (!result.ok) {
      process.stderr.write(`guard: BLOCKED (level ${result.level})\n`);
      for (const reason of result.blocked) process.stderr.write(`- ${reason}\n`);
      return 2;
    }
    return 0;
  }
  const pathArg = flag(argv, "--path");
  const hookStyle = has(argv, "--staged") || has(argv, "--pre-push");
  let result;
  if (has(argv, "--staged")) {
    result = checkStaged(flag(argv, "--project") || process.cwd(), opts);
  } else if (has(argv, "--pre-push")) {
    result = checkCommand("git push", opts);
  } else if (pathArg !== undefined) {
    result = checkPath(pathArg, { ...opts, kind: "write" });
  } else {
    const command = sep >= 0 ? argv.slice(sep + 1) : argv.filter((arg, i) => !arg.startsWith("--") && argv[i - 1] !== "--project" && argv[i - 1] !== "--level");
    if (!command.length) {
      console.error("guard: give a command after --, or --path FILE");
      return 2;
    }
    result = checkCommand(command, opts);
  }
  if (has(argv, "--json")) console.log(JSON.stringify(result, null, 2));
  else if (result.ok) { if (!hookStyle && !has(argv, "--pre-push")) console.log(`guard: allowed (level ${result.level})`); }
  else {
    const out = (line) => (hookStyle || has(argv, "--pre-push") ? process.stderr.write(line + "\n") : console.log(line));
    out(`guard: BLOCKED (level ${result.level})`);
    for (const reason of result.blocked) out(`- ${reason}`);
  }
  return result.ok ? 0 : 2;
}

if (process.argv[1] && (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) || process.argv[1].endsWith("guard.mjs"))) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("guard: " + error.message);
    process.exitCode = 1;
  }
}
export { runCheck as checkGuard };
