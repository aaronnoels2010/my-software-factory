#!/usr/bin/env node
// Check a command or file write against the run level and the protected paths
// recorded in knowledge/adoption.md. Exit 0 allows, exit 2 blocks.
// Usage:
//   node scripts/guard.mjs [--project DIR] [--level L0|L1|L2] [--json] -- <command...>
//   node scripts/guard.mjs [--project DIR] [--level L0|L1|L2] [--json] --path FILE
//   node scripts/guard.mjs [--project DIR] [--level L0|L1|L2] [--json] --staged | --pre-push
//   node scripts/guard.mjs --hook [antigravity] < hook-input.json
//   node scripts/guard.mjs --check
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scanSecrets } from "./workspace-store.mjs";
import { GIT_VALUE_OPTIONS, splitShell } from "./shell-commands.mjs";
import { checkNudge, nudgeCommit } from "./simplify-nudge.mjs";

const LEVELS = ["L0", "L1", "L2"];
// Each option can match in one way only and the count has a limit, so the search stays fast.
const gitAct = (sub) => new RegExp(String.raw`\bgit(?:\s+(?:(?:${GIT_VALUE_OPTIONS.join("|")})\s+[^\s-]\S*|-[\w-]+(?:=\S+)?)){0,20}\s+${sub}(?![-\w])`);
const OUTWARD_ACTS = [
  { name: "push", re: gitAct("push") },
  { name: "merge", re: gitAct("merge") },
  { name: "deploy", re: /\b(?:deploy|kubectl\s+apply|terraform\s+apply|helm\s+(?:upgrade|install)|fly\s+deploy)\b/i },
  { name: "publish", re: /\b(?:npm|pnpm|yarn|bun)\s+publish\b|\bdocker\s+push\b|\bgh\s+release\b/i },
];
// The lists below name what is known to be safe. Text that names an act is
// ignored only for a command on them, and only when nothing else on the line
// can run that text.
// Commands that read or print their arguments and never run them.
const DATA_COMMANDS = new Set(["echo", "grep", "egrep", "fgrep", "cat", "ls", "head", "tail", "wc", "cut", "tr", "nl", "column", "tee", "diff", "jq", "cd", "pwd", "basename", "dirname", "which", "type", "stat", "file", "true", "false"]);
// Factory scripts that store or check text. context.mjs is absent: its `run` starts a command.
const DATA_SCRIPTS = new Set(["todo.mjs", "goal.mjs", "memory.mjs", "evidence.mjs", "handoff.mjs", "run-record.mjs", "check-report.mjs", "guard.mjs"]);
// Git subcommands that never run an argument.
const GIT_DATA = new Set(["add", "blame", "branch", "cat-file", "checkout", "commit", "describe", "diff", "grep", "log", "ls-files", "ls-tree", "merge-base", "merge-tree", "notes", "reset", "restore", "rev-list", "rev-parse", "rm", "shortlog", "show", "stash", "status", "switch", "tag", "worktree"]);
// Commands that are safe only when every argument matches.
const SAFE_ARGUMENTS = {
  sort: /^(?:-[a-np-zA-Z0-9,.]+|[\d,.]+)$/,
  uniq: /^(?:-[a-zA-Z0-9]+|\d+)$/,
  sed: /^(?:-[nEr]+|s([/|#,])(?:(?!\1).)*\1(?:(?!\1).)*\1[gpI\d]*|[\d,$]+[pd])$/,
  awk: /^(?:-F.*|\{\s*print[\s$\w,]*\})$/,
  set: /^(?:-[eux]*o?|pipefail)$/,
};
// Commands that can change what a name runs later on the line.
const NAME_CHANGERS = new Set(["alias", "unalias", "hash", "enable", "disable", "functions", "function", "autoload", "zmodload", "emulate", "eval", "source", ".", "exec", "trap", "coproc", "fc", "command", "builtin", "noglob", "nocorrect", "-", "set"]);
// Variables that make a later command start another program.
const RUNNING_VARIABLE = /^(?:GIT_\w+|PAGER|EDITOR|VISUAL|LESS\w*|NODE_\w+|LD_\w+|DYLD_\w+|\w*PATH|path|ENV|BASH_ENV|IFS|PS\d|PROMPT\w*|functions|[gs]?aliases|commands)(?:\[|\+?=|$)/;
const OPENERS = new Set(["if", "then", "else", "elif", "while", "until", "do", "!", "time"]);
const CLOSERS = new Set(["fi", "done"]);
const PLAIN_WORD = /^[\w@%+=:,./~-]*$/;
// A redirect into a file, in text that may hold a script. `=>` is not one.
const WRITE_REDIRECT = /(?<!=)>(?!&\d|>?\s*\/dev\/(?:null|stdout|stderr)\b)/;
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

// The subcommand, and whether an option before it can start a program.
function parseGit(args) {
  let runs = false;
  let i = 1;
  while (i < args.length && args[i].startsWith("-")) {
    if (/^(?:-c$|--config-env|--exec-path=)/.test(args[i])) runs = true;
    i += GIT_VALUE_OPTIONS.includes(args[i]) ? 2 : 1;
  }
  return { sub: args[i] ?? "", runs };
}

// True when a command only reads, prints or stores its arguments.
function isData(name, args, git) {
  if (args[0].includes("/") && !/^(?:\/usr)?\/bin\/[^/]+$/.test(args[0])) return false;
  if (CLOSERS.has(name)) return args.length === 1;
  if (name === "node") return DATA_SCRIPTS.has(path.basename(args[1] ?? ""));
  if (Object.hasOwn(SAFE_ARGUMENTS, name)) return args.slice(1).every((arg) => SAFE_ARGUMENTS[name].test(arg));
  // These have an option that runs or writes text, and the value of a variable can be one.
  if (["git", "rg", "printf"].includes(name) && args.some((arg) => arg.startsWith("$"))) return false;
  if (git) return GIT_DATA.has(git.sub) && !git.runs && !args.some((arg) => /^-(?:[a-zA-Z0-9]*O|-o[pu])/.test(arg));
  if (name === "rg") return !args.some((arg) => /^--(?:pre|hostname-bin)/.test(arg));
  if (name === "printf") return !args[1]?.startsWith("-v");
  return DATA_COMMANDS.has(name);
}

function describe(command) {
  const assignments = [];
  let start = 0;
  for (; start < command.words.length; start += 1) {
    if (/^\w+\+?=/.test(command.words[start])) assignments.push(command.words[start]);
    else if (!OPENERS.has(command.words[start])) break;
  }
  const args = command.words.slice(start);
  const name = path.basename(args[0] ?? "");
  const git = name === "git" ? parseGit(args) : null;
  const data = args.length ? isData(name, args, git) : true;
  const writes = [...command.writes, ...(name === "tee" ? args.slice(1) : []), ...(git ? args.filter((arg) => arg.startsWith("--ou")) : [])].filter((file) => !/^\/dev\/(?:null|stdout|stderr)$/.test(file));
  return { ...command, assignments, args, name, git, data, writes };
}

// True when a command on the line can run text that another command holds by a
// way other than a pipe. Then no text on the line is exempt.
function textCanRun(commands) {
  const written = commands.flatMap(({ writes }) => writes);
  if (written.length) {
    if (commands.some(({ data }) => !data)) return true;
    // Git runs its hooks and its config, and node loads modules.
    const places = [...written, ...commands.flatMap(({ name, args }) => (name === "cd" ? args.slice(1) : []))];
    if (places.some((file) => /\.git(?!(?:hub|ignore|keep)\b)|hooks|\.husky/i.test(file))) return true;
    if (commands.some(({ name }) => name === "git" || name === "node") && places.some((file) => !PLAIN_WORD.test(file))) return true;
    if (commands.some(({ name }) => name === "node") && written.some((file) => /\.(?:[cm]?js|json)$/i.test(file))) return true;
  }
  return commands.some(({ words, args, name, git, data, assignments, pipeIn, pipeOut, redirected }) => {
    // Text that enters or leaves a loop or a condition as a whole.
    if (OPENERS.has(words[0]) && pipeIn) return true;
    if ((CLOSERS.has(name) || !args.length) && (pipeIn || pipeOut || redirected)) return true;
    if (assignments.some((word) => RUNNING_VARIABLE.test(word)) || git?.sub === "config") return true;
    return !data && (NAME_CHANGERS.has(name) || !/^[\w./~$@+-]+$/.test(args[0]) || args.some((word) => RUNNING_VARIABLE.test(word)));
  });
}

// The text with its quotes, and without quotes and escapes, because these can
// split a word in two.
const spellings = (text) => [text, text.replace(/\\\n/g, " ").replace(/\$(?=')|[\\'"]/g, "")];

// The parts of a command line that a shell can run as code, and whether it
// writes a file. A line that cannot be split is code as a whole.
function runnableText(line) {
  const whole = { code: spellings(line), writes: WRITE_REDIRECT.test(line) };
  let commands;
  try {
    commands = splitShell(line).map(describe);
  } catch {
    return whole;
  }
  if (textCanRun(commands)) return whole;
  // A pipe carries text, so one command that can run it makes the whole pipeline code.
  const running = new Set(commands.filter(({ data }) => !data).map(({ pipeline }) => pipeline));
  const code = [];
  let writes = commands.some((command) => command.writes.length);
  for (const { raw, args, bodies, assignments, git, pipeline } of commands) {
    code.push(...spellings(assignments.join(" ")));
    if (git) code.push(`git ${git.sub}`);
    if (!running.has(pipeline)) continue;
    const text = [...args, ...bodies].join(" ");
    code.push(...spellings(raw), ...spellings(text));
    writes ||= WRITE_REDIRECT.test(text);
  }
  return { code, writes };
}

const quoteWord = (word) => (word && PLAIN_WORD.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`);

export function checkCommand(command, opts = {}) {
  const project = path.resolve(opts.project || process.cwd());
  const level = opts.level || process.env.FACTORY_LEVEL || readLevel(project) || "L1";
  if (!LEVELS.includes(level)) throw new Error(`level must be L0, L1 or L2 (got ${level})`);
  const protectedPatterns = opts.protectedPatterns || parseProtected(project);
  const text = Array.isArray(command) ? command.join(" ") : String(command ?? "");
  const blocked = [];
  // A list of words comes from a shell that already removed the quotes.
  const line = Array.isArray(command) && command.length > 1 ? command.map((word) => quoteWord(String(word))).join(" ") : text;
  const { code, writes } = runnableText(line);
  const outward = OUTWARD_ACTS.filter((act) => code.some((part) => act.re.test(part))).map((act) => act.name);
  if (level !== "L2" && outward.length) blocked.push(`level ${level} does not allow outward act: ${outward.join(", ")}`);
  if (level === "L0" && (writes || code.some((part) => WRITE_CMD.test(part)))) blocked.push(`level L0 does not allow write commands: ${text.split(/\s+/).slice(0, 3).join(" ")}`);
  const secrets = scanSecrets(text);
  if (secrets.length) blocked.push(`command contains a possible ${secrets.join(", ")}; remove or redact it first`);
  const candidates = new Set();
  for (const match of text.matchAll(/(?<!>)>+\s*([^\s;&|]+)/g)) candidates.add(match[1]);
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
  return { ok: blocked.length === 0, level, command: text, line, outward, protectedHits: hits, blocked };
}

function patchPaths(text) {
  const paths = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const match = line.match(/^\*\*\* (?:Add|Update|Delete) File:\s*(.+?)\s*$/) || line.match(/^\*\*\* Move to:\s*(.+?)\s*$/);
    if (match) paths.push(match[1]);
  }
  return paths;
}

function firstString(list) {
  return Array.isArray(list) ? list.find((item) => typeof item === "string" && item) : undefined;
}
function pickWorkspace(data, target) {
  if (!data || typeof data !== "object") return undefined;
  if (typeof data.cwd === "string" && data.cwd) return data.cwd;
  const workspaces = Array.isArray(data.workspacePaths) ? data.workspacePaths.filter((p) => typeof p === "string" && p) : [];
  if (typeof target === "string" && path.isAbsolute(target) && workspaces.length) {
    const abs = path.resolve(target);
    const matching = workspaces
      .map((ws) => path.resolve(ws))
      .filter((ws) => abs === ws || abs.startsWith(ws + path.sep))
      .sort((a, b) => b.length - a.length);
    if (matching.length) return matching[0];
  }
  return firstString(workspaces);
}
function hookCwd(data, opts = {}, ti = null) {
  if (opts.project) return path.resolve(opts.project);
  if (ti && typeof (ti.Cwd ?? ti.cwd) === "string" && (ti.Cwd ?? ti.cwd)) return path.resolve(ti.Cwd ?? ti.cwd);
  const target = ti && (ti.Path ?? ti.file_path ?? ti.filePath ?? ti.path ?? ti.target_file ?? ti.targetFile ?? ti.TargetFile ?? ti.notebook_path);
  return path.resolve(pickWorkspace(data, target) || process.cwd());
}

export function checkHook(input, opts = {}) {
  const data = input && typeof input === "object" ? input : {};
  const call = data.toolCall && typeof data.toolCall === "object" ? data.toolCall : null;
  const tool = String(call?.name || data.tool_name || data.toolName || "");
  // Copilot CLI passes an apply_patch call as a raw patch string.
  const rawInput = typeof data.tool_input === "string" ? { command: data.tool_input } : null;
  const ti =
    (call?.args && typeof call.args === "object" && call.args) ||
    (data.tool_input && typeof data.tool_input === "object" && data.tool_input) ||
    (data.toolInput && typeof data.toolInput === "object" && data.toolInput) ||
    rawInput ||
    {};
  const project = hookCwd(data, opts, ti);
  const lower = tool.toLowerCase();
  const level = opts.level || process.env.FACTORY_LEVEL || readLevel(project) || "L1";
  if (/^(?:bash|shell|run_shell_command|run_command|exec_command|shell_command)$/.test(lower) || lower.includes("bash") || lower.includes("shell")) {
    return { ...checkCommand(ti.CommandLine ?? ti.command ?? ti.cmd, { ...opts, project }), tool };
  }
  if (lower === "apply_patch" || lower === "applypatch" || (rawInput && /^\*\*\* (?:Add|Update|Delete) File:/m.test(rawInput.command))) {
    const files = patchPaths(ti.command ?? ti.patch ?? ti.input ?? "");
    const blocked = [];
    if (!files.length) blocked.push("apply_patch has no file paths to check");
    for (const file of files) {
      for (const reason of checkPath(file, { ...opts, project, kind: "write" }).blocked) blocked.push(reason);
    }
    return { ok: blocked.length === 0, level, tool, files, blocked };
  }
  const file = ti.Path ?? ti.file_path ?? ti.filePath ?? ti.path ?? ti.target_file ?? ti.targetFile ?? ti.TargetFile ?? ti.notebook_path;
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
    // Text that names an outward act is not the act.
    const harmless = [
      "git merge-base --is-ancestor main HEAD",
      "git log --grep 'git push' --oneline",
      "git commit -qm 'docs: explain git push and deploy'",
      "git commit -m \"$(cat <<'EOF'\nfix: don't git push here\n\nnever deploy\nEOF\n)\"",
      "git checkout deploy",
      "git diff -- docs/deploy.md",
      "grep -rnE 'git push|deploy' skills | head -5",
      "grep -n deploy a.md | sed 's/x/y/' | awk '{print $1}'",
      "echo 'next: git merge, then git push' && git status",
      "cat docs/deploy.md",
      "cat > note.txt <<'EOF'\nthen git push origin main\nEOF\nnode scripts/check-report.mjs note.txt",
      "for f in a.md b.md; do grep -n 'git push' \"$f\"; done",
      "if grep -q 'git push' a.md; then echo found; fi",
      "node ~/.factory/scripts/todo.mjs block t-1 --note 'git merge and git push are denied'",
      "F=~/.factory/scripts; node $F/goal.mjs add 'deploy the site'",
      "node scripts/guard.mjs --level L2 -- git push origin main",
      "npm test # then git push",
      "git commit -qm 'explain git push' && npm test",
      "LC_ALL=C grep -c 'git push' a.md",
      "set -euo pipefail; grep -n 'git push' a.md | sort | uniq -c",
      "node \"${ROOT}/scripts/todo.mjs\" add 'deploy the site'",
      "printf 'deploy/\\n' >> .gitignore",
      "git commit -m \"$(cat <<EOF\nfix(guard): allow 'git push' in text (a note)\nEOF\n)\"",
    ];
    for (const command of harmless) must(checkCommand(command, { project }).ok, `should allow: ${JSON.stringify(command)} -> ${checkCommand(command, { project }).blocked.join("; ")}`);
    must(checkCommand(["git", "commit", "-m", "note; git push later"], { project }).ok, "an argument list must keep its word borders");
    must(checkCommand("grep -n 'git commit' a.md", { project, level: "L0" }).ok, "L0 should allow a search for a write command");

    // An act stays blocked wherever the shell would run it.
    const acts = [
      "git -C /tmp/repo push",
      "git -c user.name=x push origin main",
      "git --no-pager merge topic",
      "git \"push\" origin main",
      "git status && git push",
      "git status; git push",
      "git status\ngit push",
      "git status & git push",
      "(cd repo && git push)",
      "{ git push; }",
      "if true; then git push; fi",
      "for r in a b; do git push $r; done",
      "echo \"$(git push)\"",
      "echo `git push`",
      "cat <(git push)",
      "cat <<EOF\n$(git push)\nEOF",
      "GIT_SSH=x git push",
      "sudo git push",
      "env A=b git push",
      "bash -c 'git push'",
      "sh <<'EOF'\ngit push\nEOF",
      "echo 'git push' | bash",
      "echo 'git push' | tee x | sh",
      "echo 'git push' | xargs -I{} sh -c '{}'",
      "echo 'git push' > x.sh && bash x.sh",
      "echo 'git push' > x.sh; ./x.sh",
      "cat > run.mjs <<'EOF'\nexecSync('git push')\nEOF\nnode run.mjs",
      "X='git push'; $X",
      "for c in 'git push'; do $c; done",
      "eval 'git push'",
      "f() { git push; }; f",
      "f() { X='g\\it push'; bash -c \"$X\"; }; f",
      "echo() { \"$@\"; }; echo git push",
      "function echo { \"$@\"; }; echo git push",
      "ssh host 'git push'",
      "python3 -c \"import os; os.system('git push')\"",
      "node -e \"require('child_process').execSync('git push')\"",
      "git submodule foreach 'git push'",
      "git rebase main --exec 'git push'",
      "git config alias.p '!git push'",
      "git -c alias.p='!git push' p",
      "find . -name x -exec git push {} +",
      "rg --pre 'git push' x",
      "node ~/.factory/scripts/context.mjs run -- git push",
      "bash -c 'g\\it push'",
      "echo 'git \\\n push' | bash",
      "X='g\\it push'; eval \"$X\"",
      "npm run deploy",
      "./deploy.sh prod",
      "make deploy",
      "ssh host 'cd app && ./deploy.sh'",
      "kubectl apply -f x.yml",
      "npm publish --access public",
      "gh release create v1",
      "echo 'unclosed git push",
      "echo 'unclosed; g\\it push",
      "bash <<'EOF'\ng\\it push\nEOF | cat",
      "echo 'git push' | (sh)",
      "echo 'git push' | (python3 -)",
      "echo 'git push' | { true; python3 -; }",
      "echo 'git push' | while read -r l; do $l; done",
      "echo 'git push' > >(python3 -)",
      "echo 'git push' | tee >(python3 -)",
      "echo 'git push' | sed e",
      "echo 'git push' | awk '{system($0)}'",
      "echo 'git push' | awk '{print | \"sh\"}'",
      "echo 'git push' | sort -o x.py; python3 x.py",
      "echo 'git push' | uniq - x.py; python3 x.py",
      "echo 'git push' > x.sh; sh -c \"$(cat x.sh)\"",
      "echo 'git push' > x.sh; eval \"$(<x.sh)\"",
      "echo 'git push' > a.txt; dd if=a.txt of=x.py; python3 x.py",
      "echo 'git push' > todo.mjs && node todo.mjs",
      "echo 'git push' > ./cat && ./cat",
      "echo 'git push' > .git/hooks/pre-commit && git commit -m x",
      "sh =(echo 'git push')",
      "python3 =(echo 'git push')",
      "X='$(git push)'; echo \"${X@P}\"",
      "X='$(git push)'; echo ${(e)X}",
      "printf -v 'a[$(git push)]' x",
      "X='git push'; python3 run.py \"$X\"",
      "GIT_PAGER='git push'; git log",
      "alias echo=eval; echo 'git push'",
      "git fetch -u 'sh -c \"git push\"' origin",
      "git ls-remote --upload-pack='sh -c \"git push\"' origin",
      "git clone --upload-pack='npm publish' a b",
      "git grep -O'git push' x",
      "git log --output=x.py --format='git push'; python3 x.py",
      "git -c core.pager='g\\it push' -p log",
      "xargs git --namespace x push",
      "eval 'git --git-dir .git push'",
      // Shell syntax that hides where a word, a comment or a here-document ends.
      "echo ${x:- #}; git push",
      "echo ${x:-<<EOF}\ngit push\nEOF}",
      "echo `echo \\`git push\\``",
      "echo `echo '`; git push; echo `'`",
      "echo  #; git push",
      "echo \r#; git push",
      "cat <<$(x)\nfoo\n$(x)\ngit push",
      "cat <<\"E\\OF\"\nE\\OF\ngit push\nEOF",
      "cat <<A \"b\nc\"\nA\ngit push\nA",
      "cat <<A\nx\\\nA\nA\ngit push\nA",
      "echo \"$(case x in x) git push;; esac)\"",
      "echo \"$(cat <<'E'\nx ) \"; git push; echo \"\nE\n)\"",
      "echo \"$(cat <<'E'\nE\ngit push\nE\n)\"",
      "for c (echo) git push",
      "if true { git push }",
      // Expansions that run the value of a variable.
      "x='a[$(git push)]'; echo ${a[x]}",
      "x='a[$(git push)]'; echo $[x]",
      "x='a[$(git push)]'; echo ${y:x}",
      "x='*(e:git push:)'; echo ${~x}",
      "printf -v'a[$(git push)]' x",
      // Text that reaches another command through a group, a loop or a variable.
      "(python3 -) <<< 'git push'",
      "{ python3 -; } <<'E'\ngit push\nE",
      "while read -r l; do python3 x.py \"$l\"; done < <(echo 'git push')",
      "while read -r l; do python3 x.py \"$l\"; done <<< 'git push'",
      "while true; do echo 'git push'; done | python3 -",
      "echo 'git push' | for i in 1; do python3 -; done",
      "echo 'git push' | if true; then python3 -; fi",
      "for x (echo 'git push') python3 x.py $x",
      "echo 'git push'; python3 x.py \"$_\"",
      // A name that no longer runs what it says.
      "function a echo { python3 x.py \"$1\" }; echo 'git push'",
      "echo a () { python3 x.py \"$1\" }; echo 'git push'",
      `echo (${" ".repeat(30)}) { python3 x.py "$1"; }; echo 'git push'`,
      "functions[echo]='python3 x.py \"$1\"'; echo 'git push'",
      "typeset 'functions[echo]=python3 x.py \"$1\"'; echo 'git push'",
      "hash cat=/tmp/x; cat 'git push'",
      "F=todo.mjs; echo 'git push' > $F; node todo.mjs",
      "echo 'git push' >! todo.mjs; node todo.mjs",
      "echo 'git push' > workspace-store.mjs; node todo.mjs list",
      // Git options and settings that start a program.
      "git grep --open='git push #' -e foo",
      "git grep -iO'git push #' foo",
      "x=-O; git grep $x'git push' foo",
      "export GIT_PAGER=sh; git log --format='git push'",
      "read GIT_PAGER < a.txt; git log --format='git push'",
      "git config core.pager sh; git log --format='git push'",
      "git --exec-path=/tmp/x log --format='git push'",
      "git log --outp=x.py --format='git push'; python3 x.py",
      "git log --output todo.mjs --format='git push'; node todo.mjs",
      "git --config-env core.x=HOME push",
      "git --attr-source HEAD push",
      "git --git-dir /tmp/repo push",
      "echo '[core] pager = sh -c \"git push\"' >> .git/config; git log -1",
      "echo 'git push' | tee x.sh; sh x.sh",
      "echo 'git push' > .gi''t/h''ooks/pre-commit; git commit -m x",
      "echo 'git push' > .GIT/HOOKS/pre-commit; git commit -m x",
      "echo 'git push' > .g*/h*/pre-commit; git commit -m x",
      "D=.gi; echo 'git push' > ${D}t/h*/pre-commit; git commit -m x",
      "cd .gi''t/h''ooks; echo 'git push' > pre-commit; git commit -m x",
      "cd .g*/h*s; echo 'git push' | tee pre-commit; git commit -m x",
    ];
    for (const command of acts) must(checkCommand(command, { project }).outward.length > 0, `should block: ${JSON.stringify(command)}`);
    for (const command of ["echo hi > out.txt", "cat > docs/x.md <<'EOF'\nrm the old file\nEOF", "bash -c 'echo hi > out.txt'"]) must(!checkCommand(command, { project, level: "L0" }).ok, `L0 should block a write by redirect: ${JSON.stringify(command)}`);
    must(checkCommand("grep -rn x src 2>/dev/null 1>&2", { project, level: "L0" }).ok, "L0 should allow a redirect that writes no file");
    // Hostile input must stay fast, and must never end as a crash, which a hook reads as allowed.
    const started = Date.now();
    for (const command of [`x 'git${" -c".repeat(60)} status'`, `x 'git${" --a".repeat(60)} status'`, `x '${" -git".repeat(20000)}'`]) must(checkCommand(command, { project }).ok, "an option list without an act should be allowed");
    checkCommand(`echo a${" ".repeat(100000)}b`, { project });
    must(Date.now() - started < 2000, `hostile input took ${Date.now() - started} ms`);
    must(!checkCommand(`bash -c '${"a; ".repeat(160000)}git push'`, { project }).ok, "a very long script should still be checked");
    must(!checkCommand(`${"$(".repeat(20000)}git push`, { project }).ok, "very deep nesting should still be checked");
    must(!checkCommand(["bash", "-c", "git push"], { project }).ok, "an argument list that runs a shell should block");
    must(!checkCommand("git -C repo commit -m x", { project, level: "L0" }).ok, "L0 commit in another folder should block");
    must(!checkCommand("grep x a.md && rm a.md", { project, level: "L0" }).ok, "L0 delete after a search should block");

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
    must(!checkHook({ cwd: project, tool_name: "shell", tool_input: { command: ["git", "push", "origin", "main"] } }).ok, "a hook command given as a list of words should block push");
    must(checkHook({ cwd: project, tool_name: "shell", tool_input: { command: ["git", "commit", "-m", "then git push"] } }).ok, "a hook command given as a list should keep its word borders");
    must(!checkHook({ cwd: project, tool_name: "Write", tool_input: { file_path: path.join(project, "docs", "adr", "0001.md") } }).ok, "Claude Write hook should block protected path");
    must(checkHook({ cwd: project, tool_name: "Write", tool_input: { file_path: path.join(project, "src", "app.js") } }).ok, "Claude Write hook should allow normal path");
    must(checkHook({ cwd: project, tool_name: "Read", tool_input: { file_path: path.join(project, "docs", "adr", "0001.md") } }).skipped, "Read tool should be skipped by guard hook");
    must(!checkHook({ cwd: project, tool_name: "write_file", tool_input: { file_path: "docs/adr/0001.md" } }).ok, "Gemini write_file hook should block protected path");
    must(!checkHook({ cwd: project, tool_name: "run_shell_command", tool_input: { command: "git push origin main" } }).ok, "Gemini shell hook should block push");
    must(!checkHook({ cwd: project, toolCall: { name: "run_command", args: { CommandLine: "git push origin main" } } }).ok, "Antigravity run_command hook should block push");
    must(checkHook({ cwd: project, toolCall: { name: "run_command", args: { CommandLine: "npm test" } } }).ok, "Antigravity run_command hook should allow tests");
    must(!checkHook({ cwd: project, toolCall: { name: "write_file", args: { Path: path.join(project, "docs", "adr", "0001.md") } } }).ok, "Antigravity write_file hook should block protected path");
    must(!checkHook({ cwd: project, toolCall: { name: "edit_file", args: { Path: "CODEOWNERS" } } }).ok, "Antigravity edit_file hook should block protected path");
    must(checkHook({ cwd: project, toolCall: { name: "read_file", args: { Path: "CODEOWNERS" } } }).skipped, "Antigravity read_file hook should be skipped");
    const agBlocked = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hook", "antigravity"], { encoding: "utf8", input: JSON.stringify({ cwd: project, toolCall: { name: "run_command", args: { CommandLine: "git push origin main" } } }) });
    const agBlockedJson = JSON.parse(agBlocked.stdout || "{}");
    must(agBlocked.status === 0 && agBlockedJson.decision === "deny" && String(agBlockedJson.reason || "").includes("BLOCKED"), `Antigravity hook CLI deny failed: ${agBlocked.status} ${agBlocked.stdout} ${agBlocked.stderr}`);
    const agAllowed = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hook", "antigravity"], { encoding: "utf8", input: JSON.stringify({ cwd: project, toolCall: { name: "run_command", args: { CommandLine: "npm test" } } }) });
    must(agAllowed.status === 0 && JSON.parse(agAllowed.stdout || "{}").decision === "allow", `Antigravity hook CLI allow failed: ${agAllowed.status} ${agAllowed.stdout} ${agAllowed.stderr}`);
    const agBad = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hook", "antigravity"], { encoding: "utf8", input: "not json" });
    must(agBad.status === 0 && JSON.parse(agBad.stdout || "{}").decision === "deny", `Antigravity hook invalid input should deny with exit 0: ${agBad.status} ${agBad.stdout}`);
    const agNull = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hook", "antigravity"], { encoding: "utf8", input: "null" });
    must(agNull.status === 0 && JSON.parse(agNull.stdout || "{}").decision === "allow", `Antigravity hook JSON null should allow with exit 0: ${agNull.status} ${agNull.stdout}`);
    const ws2 = fs.mkdtempSync(path.join(project, "ws2-"));
    fs.mkdirSync(path.join(ws2, "knowledge"), { recursive: true });
    fs.writeFileSync(path.join(ws2, "knowledge", "adoption.md"), "Level: L0\nProtected: secret.txt\n");
    must(!checkHook({ workspacePaths: [none, ws2], toolCall: { name: "write_file", args: { Path: path.join(ws2, "secret.txt") } } }).ok, "Antigravity multi-workspace write should check matching workspace");
    must(!checkHook({ workspacePaths: [none], toolCall: { name: "run_command", args: { CommandLine: "git commit -m x", Cwd: ws2 } } }).ok, "Antigravity run_command Cwd should override workspacePaths[0]");
    must(!checkHook({ cwd: project, tool_name: "apply_patch", tool_input: { command: "*** Begin Patch\n*** Update File: CODEOWNERS\n@@\n-a\n+b\n*** End Patch\n" } }).ok, "Codex apply_patch hook should block protected path");
    must(!checkHook({ cwd: project, tool_name: "Edit", tool_input: "*** Begin Patch\n*** Update File: CODEOWNERS\n@@\n-a\n+b\n*** End Patch\n" }).ok, "Copilot string patch hook should block protected path");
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
      fs.mkdirSync(path.join(project, "src"), { recursive: true });
      fs.writeFileSync(path.join(project, "src", "app.js"), "export const a = 1;\n");
      const hookEnv = { ...process.env, FACTORY_HOME: `${project}-home`, FACTORY_SIMPLIFY_NUDGE: "" };
      // A list of words keeps its borders, so the message "(wip) x" is no group.
      const commitHook = () => spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--hook"], { encoding: "utf8", env: hookEnv, input: JSON.stringify({ cwd: project, tool_name: "shell", tool_input: { command: ["git", "commit", "-m", "(wip) x"] } }) });
      const nudged = commitHook();
      must(nudged.status === 2 && nudged.stderr.includes("simplifying-code"), `hook should nudge the first commit of code: ${nudged.status} ${nudged.stderr}`);
      const retried = commitHook();
      must(retried.status === 0 && retried.stderr === "", `hook should allow the commit after one nudge: ${retried.status} ${retried.stderr}`);
    }
    for (const problem of checkNudge()) problems.push("simplify nudge: " + problem);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(`${project}-home`, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("guard --check: FAIL " + problem);
    return 1;
  }
  console.log("guard --check: ok - protected paths, levels L0/L1/L2, outward acts, secrets, hook, simplify nudge, staged, pre-push and CLI fixtures pass");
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
    const explicitAntigravity = argv.includes("antigravity");
    const deny = (reason, isAg = explicitAntigravity) => {
      if (isAg) {
        process.stdout.write(JSON.stringify({ decision: "deny", reason }) + "\n");
        return 0;
      }
      process.stderr.write(`${reason}\n`);
      return 2;
    };
    let input;
    try { input = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch (error) {
      return deny(`guard: BLOCKED (invalid hook input: ${error.message})`);
    }
    const data = input && typeof input === "object" ? input : {};
    const antigravity = explicitAntigravity || Boolean(data.toolCall && typeof data.toolCall === "object");
    const result = checkHook(data, opts);
    if (!result.ok) {
      const lines = [`guard: BLOCKED (level ${result.level})`, ...result.blocked.map((reason) => `- ${reason}`)];
      return deny(lines.join("\n"), antigravity);
    }
    // Only a shell command has a `line`; the nudge never blocks on its own error.
    const nudge = result.line === undefined ? null : nudgeCommit(result.line, hookCwd(data, opts, data.toolCall?.args || data.tool_input || data.toolInput));
    if (nudge) return deny(`guard: NUDGE\n${nudge}`, antigravity);
    if (antigravity) process.stdout.write(JSON.stringify({ decision: "allow" }) + "\n");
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
  const argv = process.argv.slice(2);
  try {
    process.exitCode = main(argv);
  } catch (error) {
    if (has(argv, "--hook") && argv.includes("antigravity")) {
      process.stdout.write(JSON.stringify({ decision: "deny", reason: `guard: ${error.message}` }) + "\n");
      process.exitCode = 0;
    } else {
      console.error("guard: " + error.message);
      process.exitCode = 1;
    }
  }
}
export { runCheck as checkGuard };
