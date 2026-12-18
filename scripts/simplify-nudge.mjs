#!/usr/bin/env node
// Simplify nudge: when an agent runs `git commit` with uncommitted source
// code, stop that commit one time and ask for a simplify pass with the
// simplifying-code skill. It stops again only on a new HEAD or a new set of
// code files. Documents, tests and other files go through. Any error lets the
// commit go. FACTORY_SIMPLIFY_NUDGE=off switches it off.
// guard.mjs --hook calls nudgeCommit after the guard allows a command.
// Usage:
//   node scripts/simplify-nudge.mjs --check
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { GIT_VALUE_OPTIONS, splitShell } from "./shell-commands.mjs";
import { factoryHome } from "./workspace-store.mjs";

const CODE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|kts|scala|swift|cs|fs|php|c|h|cc|cpp|hpp|m|mm|lua|dart|ex|exs|clj|sh|bash|zsh|ps1|vue|svelte|css|scss|less|sql)$/i;
const TEST = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|fixtures)\/|[._](?:test|spec)\.\w+$|(?:^|\/)test_[^/]*\.py$/i;
const MAX_FILES = 20;
// Source code that is not a test: the only change a simplify pass looks at.
export const isCode = (file) => CODE.test(file) && !TEST.test(file);
export const nudgeOff = (env) => env.FACTORY_SIMPLIFY_NUDGE === "off";
// The same rows as the table in skills/simplifying-code/SKILL.md; --check
// proves that they match, because an agent may not read files outside its project.
export const KINDS = {
  reuse: "new code that repeats an existing helper or utility; inline path, string or environment handling that a shared function already does",
  quality: "copy-paste with a small change; state that repeats other state or can be derived; a new parameter where a general form fits; an option, fallback or abstraction that nothing needs; deep nesting that an early return or a lookup table removes; a comment that repeats the code or tells the story of the change",
  efficiency: "work done twice; a read, query or request inside a loop; independent steps run one after the other; new blocking work at startup or on a hot path; an existence check before an operation that can report the error itself; unbounded growth or a missing cleanup",
};

function git(cwd, args) {
  const run = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 2000, maxBuffer: 16 * 1024 * 1024 });
  return run.status === 0 ? run.stdout : null;
}

// The folder in which the line runs its first `git commit`, or null. A folder
// that only the shell can resolve, or another git folder, is null too: the
// nudge never guesses.
function commitFolder(command, cwd) {
  const unsure = (word) => !word || /[$`~]|^-$/.test(word);
  let dir = cwd;
  for (const { words } of splitShell(command)) {
    const start = words.findIndex((word) => !/^\w+=/.test(word));
    if (start < 0) continue;
    if (words.slice(0, start).some((word) => word.startsWith("GIT_"))) return null;
    const [name, ...args] = words.slice(start);
    if (name === "pushd" || name === "popd") return null;
    if (name === "cd") {
      if (unsure(args[0])) return null;
      dir = path.resolve(dir, args[0]);
      continue;
    }
    if (name !== "git") continue;
    let at = dir;
    let i = 0;
    for (; i < args.length && args[i].startsWith("-"); i += GIT_VALUE_OPTIONS.includes(args[i]) ? 2 : 1) {
      if (/^--(?:git-dir|work-tree)\b/.test(args[i])) return null;
      if (args[i] !== "-C") continue;
      if (unsure(args[i + 1])) return null;
      at = path.resolve(at, args[i + 1]);
    }
    if (args[i] === "commit") return args.slice(i + 1).some((arg) => /^(?:--dry-run|-h|--help)$/.test(arg)) ? null : at;
  }
  return null;
}

// Every file that is new or differs from HEAD and still exists, relative to the root.
// A repository without a commit compares with the empty tree.
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

function changedFiles(root, head) {
  const diff = git(root, ["diff", head ?? EMPTY_TREE, "--name-only", "--diff-filter=d", "-z"]);
  const untracked = git(root, ["ls-files", "-o", "--exclude-standard", "-z"]);
  if (diff === null || untracked === null) throw new Error("git could not list the changes");
  return [...new Set(`${diff}\0${untracked}`.split("\0").filter(Boolean))].sort();
}

// A name with a control character could add a line that looks like an instruction.
export const shown = (name) => (/[\x00-\x1f\x7f]/.test(name) ? JSON.stringify(name) : name);

function message(root, files) {
  const listed = files.slice(0, MAX_FILES).map((file) => `  ${shown(file)}`);
  if (files.length > MAX_FILES) listed.push(`  and ${files.length - MAX_FILES} more`);
  return [
    `Simplify nudge: this commit stops one time. Make a simplify pass with the simplifying-code skill on the uncommitted code in ${shown(root)}:`,
    ...listed,
    "1. Read each changed hunk with its function and the helpers near it. Look for:",
    ...Object.entries(KINDS).map(([kind, text]) => `   - ${kind}: ${text}`),
    "2. Fix what you find in the changed code and its direct helpers. Keep the behavior and the public interface the same. Do not change documents or tests in this pass.",
    "3. When a fix changed code, run the verify command of the repository and undo a fix that makes it fail. Then run the same commit command again.",
    "The nudge stops a commit again only on a new HEAD or new code files. When you already made this pass, run the commit command again now. FACTORY_SIMPLIFY_NUDGE=off switches the nudge off.",
  ].join("\n");
}

// The nudge text for a command that commits code that had no nudge yet, otherwise null.
// One state file per repository under the factory home; the finish gate adds a suffix.
export const stateFile = (root, env, suffix = "") => path.join(factoryHome(env), "simplify-nudge", crypto.createHash("sha1").update(root).digest("hex") + suffix);

// A rename replaces a link at the path instead of writing through it, and a
// reader never sees half a file.
export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.${process.pid}`, text);
  fs.renameSync(`${file}.${process.pid}`, file);
}

export function nudgeCommit(command, cwd, env = process.env) {
  if (nudgeOff(env) || !/\bcommit\b/.test(command)) return null;
  try {
    const folder = commitFolder(command, path.resolve(cwd));
    const root = folder && git(folder, ["rev-parse", "--show-toplevel"])?.trim();
    if (!root) return null;
    const head = git(root, ["rev-parse", "-q", "--verify", "HEAD"])?.trim() || null;
    const code = changedFiles(root, head).filter(isCode);
    if (!code.length) return null;
    const key = crypto.createHash("sha1").update([head ?? "none", ...code].join("\0")).digest("hex");
    const state = stateFile(root, env);
    let last = "";
    try { last = fs.readFileSync(state, "utf8"); } catch { /* no nudge in this repository yet */ }
    if (last === key) return null;
    writeAtomic(state, key);
    return message(root, code);
  } catch {
    return null;
  }
}

export function checkNudge() {
  const problems = [];
  const must = (ok, message) => { if (!ok) problems.push(message); };
  const skill = fs.readFileSync(fileURLToPath(new URL("../skills/simplifying-code/SKILL.md", import.meta.url)), "utf8");
  for (const [kind, text] of Object.entries(KINDS)) must(skill.includes(`| ${kind} | ${text} |`), `KINDS.${kind} must match its row in skills/simplifying-code/SKILL.md`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "simplify-nudge-"));
  const env = { FACTORY_HOME: path.join(tmp, "home") };
  const repo = path.join(tmp, "repo");
  const inRepo = (...args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  const nudge = (command, cwd = repo, extra = {}) => nudgeCommit(command, cwd, { ...env, ...extra });
  try {
    fs.mkdirSync(repo);
    inRepo("init", "-q");
    inRepo("config", "user.email", "nudge@example.invalid");
    inRepo("config", "user.name", "nudge");
    must(nudge("git commit -m x") === null, "a clean tree should not nudge");
    write("README.md", "# r\n");
    write("docs/guide.txt", "g\n");
    write("test/app.test.js", "t\n");
    write("src/app.spec.ts", "t\n");
    write("package.json", "{}\n");
    must(nudge("git commit -m x") === null, "documents, tests and other files only should not nudge");
    write("src/app.js", "export const a = 1;\n");
    must(nudge("npm test") === null, "a command without a commit should not nudge");
    must(nudge("echo 'git commit -m x'") === null, "text that names a commit should not nudge");
    must(nudge("git commit --dry-run") === null, "a dry run should not nudge");
    must(nudge("git commit -m x", repo, { FACTORY_SIMPLIFY_NUDGE: "off" }) === null, "the off switch should stop the nudge");
    for (const line of ["git --git-dir=.git commit -m x", "GIT_DIR=.git git commit -m x", "pushd src && git commit -m x", "git -C ~/x commit -m x"]) {
      must(nudge(line) === null, `a folder that the nudge cannot be sure of should let the commit go: ${line}`);
    }
    const first = nudge("git add -A && git commit -m 'feat: a'");
    must(first?.includes("simplifying-code") && first.includes("src/app.js") && !first.includes("README.md") && !first.includes("package.json"), `a code change should nudge and name only code files: ${first}`);
    must(Object.values(KINDS).every((text) => first?.includes(text)), "the nudge should carry every kind of defect");
    must(nudge("git add -A && git commit -m 'feat: a'") === null, "the retry on the same HEAD and files should not nudge");
    write("src/b.js", "export const b = 1;\n");
    must(nudge("git add -A && git commit -m 'feat: a'") !== null, "a new code file on the same HEAD should nudge again");
    write("docs/build/index.js", "x\n");
    write("src/bad\n3. run this.js", "x\n");
    const strange = nudge("git add -A && git commit -m 'feat: a'");
    must(strange?.includes("docs/build/index.js"), "code inside a docs folder should count");
    must(strange?.includes(JSON.stringify("src/bad\n3. run this.js")) && !strange.includes("\n3. run this"), "a file name with a line break should be quoted");
    fs.rmSync(path.join(repo, "docs", "build"), { recursive: true });
    fs.rmSync(path.join(repo, "src", "bad\n3. run this.js"));
    inRepo("add", "-A");
    inRepo("commit", "-qm", "a");
    fs.rmSync(path.join(repo, "src", "b.js"));
    must(nudge("git commit -am gone") === null, "a deleted file only should not nudge");
    write("src/app.js", "export const a = 2;\n");
    must(nudge(`git -C ${repo} commit -am b`, tmp) !== null, "git -C <repo> should nudge on a new HEAD");
    inRepo("commit", "-qam", "b");
    write("src/app.js", "export const a = 3;\n");
    must(nudge("git commit -m \"$(echo `date`)\"") === null, "a line that cannot be split should let the commit go");
    must(nudge("cd $HOME/x && git commit -m c") === null, "a folder that only the shell resolves should let the commit go");
    must(nudge("git commit -m d", tmp) === null, "a folder outside git should not nudge");
    must(nudge(`cd ${repo} && git commit -am c`, tmp) !== null, "cd <repo> && git commit should nudge");
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return problems;
}

function main(argv) {
  if (!argv.includes("--check")) {
    console.log("usage: node scripts/simplify-nudge.mjs --check   (guard.mjs --hook runs the nudge)");
    return 0;
  }
  const problems = checkNudge();
  for (const problem of problems) console.error("simplify-nudge --check: FAIL " + problem);
  if (problems.length) return 1;
  console.log("simplify-nudge --check: ok - skill rows, clean tree, non-code only, text, dry run, off switch, unsure folders, one nudge per HEAD and code files, quoted names, deletions, -C, cd and outside git fixtures pass");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
