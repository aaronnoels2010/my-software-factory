#!/usr/bin/env node
// One-command project adoption: detect the stack, append a managed factory
// block to AGENTS.md, scaffold knowledge/, record knowledge/adoption.md,
// add runs/ to .git/info/exclude and write a starter .repo-map.jsonc.
// Usage:
//   node scripts/adopt-repo.mjs [project] [--name NAME] [--verify CMD]
//        [--run-verify] [--json]
//   node scripts/adopt-repo.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FACTORY_ROOT = process.env.FACTORY_ROOT ? path.resolve(process.env.FACTORY_ROOT) : path.resolve(HERE, "..");
const START = "<!-- factory:start -->";
const END = "<!-- factory:end -->";
const SKIP_DIRS = new Set([".git", "node_modules", "vendor", "dist", "build", "runs", ".repo-map", "coverage"]);
const CODE_EXT = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java", ".cs", ".rb", ".php", ".swift", ".kt"];

function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function freeArgs(argv) {
  const withValue = new Set(["--name", "--verify"]);
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      if (withValue.has(argv[i])) i++;
      continue;
    }
    out.push(argv[i]);
  }
  return out;
}
function git(project, args) {
  const run = spawnSync("git", args, { cwd: project, encoding: "utf8", timeout: 15000 });
  return run.status === 0 ? (run.stdout || "").trim() : null;
}
// A clone can make any file a device, a pipe or a huge file: read only small
// regular files, and "" for anything else.
function readSmall(file) {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return stat?.isFile() && stat.size <= 1024 * 1024 ? fs.readFileSync(file, "utf8") : "";
}
function readJson(file) {
  try {
    return JSON.parse(readSmall(file));
  } catch {
    return null;
  }
}
function findCodeExtensions(project) {
  const found = new Set();
  let seen = 0;
  const walk = (dir, depth) => {
    if (depth > 8 || seen > 4000) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (seen > 4000) return;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        seen += 1;
        const ext = path.extname(entry.name).toLowerCase();
        if (CODE_EXT.includes(ext)) found.add(ext);
      }
    }
  };
  walk(project, 0);
  return [...found].sort();
}
function detectStack(project) {
  const parts = [];
  const pkg = readJson(path.join(project, "package.json"));
  if (pkg) {
    let pm = "npm";
    if (fs.existsSync(path.join(project, "pnpm-lock.yaml"))) pm = "pnpm";
    else if (fs.existsSync(path.join(project, "yarn.lock"))) pm = "yarn";
    else if (fs.existsSync(path.join(project, "bun.lock")) || fs.existsSync(path.join(project, "bun.lockb"))) pm = "bun";
    parts.push(`Node (package.json, ${pm})`);
  }
  if (fs.existsSync(path.join(project, "pyproject.toml")) || fs.existsSync(path.join(project, "requirements.txt")) || fs.existsSync(path.join(project, "setup.py"))) parts.push("Python");
  if (fs.existsSync(path.join(project, "go.mod"))) parts.push("Go (go.mod)");
  if (fs.existsSync(path.join(project, "Cargo.toml"))) parts.push("Rust (Cargo.toml)");
  if (fs.existsSync(path.join(project, "pom.xml")) || fs.existsSync(path.join(project, "build.gradle")) || fs.existsSync(path.join(project, "build.gradle.kts"))) parts.push("Java");
  if (fs.existsSync(path.join(project, "Gemfile"))) parts.push("Ruby (Gemfile)");
  if (fs.existsSync(path.join(project, "composer.json"))) parts.push("PHP (composer.json)");
  if (fs.existsSync(path.join(project, "Makefile"))) parts.push("Makefile");
  if (fs.existsSync(path.join(project, "justfile"))) parts.push("justfile");
  return parts.length ? parts.join("; ") : "unknown (no stack marker found)";
}
function detectVerify(project) {
  const pkg = readJson(path.join(project, "package.json"));
  if (pkg && pkg.scripts) {
    let pm = "npm";
    if (fs.existsSync(path.join(project, "pnpm-lock.yaml"))) pm = "pnpm";
    else if (fs.existsSync(path.join(project, "yarn.lock"))) pm = "yarn";
    else if (fs.existsSync(path.join(project, "bun.lock")) || fs.existsSync(path.join(project, "bun.lockb"))) pm = "bun";
    for (const name of ["check", "verify", "test", "lint", "build"]) {
      if (pkg.scripts[name]) return `${pm} run ${name}`;
    }
  }
  const makefile = path.join(project, "Makefile");
  if (/^check:/m.test(readSmall(makefile))) return "make check";
  const justfile = path.join(project, "justfile");
  if (/^check\b/m.test(readSmall(justfile))) return "just check";
  if (fs.existsSync(path.join(project, "go.mod"))) return "go test ./...";
  if (fs.existsSync(path.join(project, "Cargo.toml"))) return "cargo test";
  if (fs.existsSync(path.join(project, "pytest.ini")) || fs.existsSync(path.join(project, "tox.ini"))) return "pytest";
  const pyproject = path.join(project, "pyproject.toml");
  if (/pytest/.test(readSmall(pyproject))) return "pytest";
  return "(set the command that runs your checks)";
}
function readVerify(project) {
  const file = path.join(project, "knowledge", "adoption.md");
  if (!fs.existsSync(file)) return "";
  const match = fs.readFileSync(file, "utf8").match(/^Verify:\s*(.+)$/m);
  return match ? match[1].trim() : "";
}
function projectBlock() {
  const root = FACTORY_ROOT.replace(/\\/g, "/");
  return [
    START,
    "## Factory work environment",
    "",
    `This repository uses the factory work environment at \`${root}\`.`,
    "Start every request with the `orchestrating-factory` skill. It triages the request with `triaging-requests` and its route table, then sizes the work. End every reply with the result envelope in `scripts/report-schema.json`.",
    `Workspace knowledge lives in \`knowledge/MAP.md\`; adoption details are in \`knowledge/adoption.md\`.`,
    `Use the \`factory-knowledge\` MCP tools or \`node ${root}/scripts/{status,memory,context,todo,goal,handoff,adopt-repo,guard}.mjs\` for persistent state.`,
    `Before a write or outward command, run \`node ${root}/scripts/guard.mjs -- <command>\`; it enforces the \`Level:\` and \`Protected:\` lines in \`knowledge/adoption.md\`. Adoption installs \`.git/hooks/pre-commit\` and \`.git/hooks/pre-push\` guards calling the same script.`,
    "Never store secrets in memory, context, todos, goals or knowledge files.",
    END,
  ].join("\n");
}
// The finish gate adopts without a person, also in a clone of somebody else. A
// link in it must not send a write to a file outside the repository.
const INSTRUCTIONS = ["AGENTS.md", "CLAUDE.md"];
function refuseOutsideLinks(project) {
  const root = fs.realpathSync(project);
  for (const name of [...INSTRUCTIONS, ".repo-map.jsonc", "knowledge", "knowledge/MAP.md", "knowledge/journal.md", "knowledge/adoption.md"]) {
    const file = path.join(root, name);
    if (!fs.lstatSync(file, { throwIfNoEntry: false })) continue;
    let target = "";
    try { target = path.relative(root, fs.realpathSync(file)); } catch { /* a link to nothing */ }
    if (!target || path.isAbsolute(target) || /^(\.\.|\.git)([\\/]|$)/.test(target)) throw new Error(`${name} is a link that leaves the repository; nothing was written`);
    // The instruction files may only link to each other, never to a hook or a manifest.
    if (INSTRUCTIONS.includes(name) && !INSTRUCTIONS.includes(target)) throw new Error(`${name} is a link to ${target}; nothing was written`);
  }
}
function addAgentsBlock(project, actions) {
  const file = path.join(project, "AGENTS.md");
  const exists = fs.existsSync(file);
  const prev = exists ? fs.readFileSync(file, "utf8") : "";
  const block = projectBlock();
  const start = prev.indexOf(START);
  const end = prev.indexOf(END, start);
  let next;
  if (start >= 0 && end < 0) {
    // Without the end marker the factory cannot tell its text from the user's.
    actions.skipped.push("AGENTS.md (start marker without end marker; not changed)");
    return;
  }
  if (start >= 0) {
    // An older factory version wrote another text: replace only the block.
    if (prev.slice(start, end + END.length) === block) {
      actions.skipped.push("AGENTS.md (managed block already present)");
      return;
    }
    next = prev.slice(0, start) + block + prev.slice(end + END.length);
  } else {
    next = (prev.trimEnd() ? prev.trimEnd() + "\n\n" : "") + block + "\n";
  }
  fs.writeFileSync(file, next);
  (exists ? actions.updated : actions.created).push("AGENTS.md");
}
// Claude Code reads CLAUDE.md, not AGENTS.md; one import line keeps one copy.
function importAgents(project, actions) {
  const file = path.join(project, "CLAUDE.md");
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, "@AGENTS.md\n");
    actions.created.push("CLAUDE.md");
    return;
  }
  const prev = fs.readFileSync(file, "utf8");
  if (/^@AGENTS\.md\s*$/m.test(prev) || fs.realpathSync(file) === fs.realpathSync(path.join(project, "AGENTS.md"))) {
    actions.skipped.push("CLAUDE.md (imports AGENTS.md)");
    return;
  }
  fs.writeFileSync(file, `${prev.trim() ? `${prev.trimEnd()}\n\n` : ""}@AGENTS.md\n`);
  actions.updated.push("CLAUDE.md");
}
function writeInstructions(project, actions) {
  addAgentsBlock(project, actions);
  importAgents(project, actions);
}
// The block and the import line, which a newer factory version can change.
export function refreshInstructions(project) {
  const root = path.resolve(project);
  refuseOutsideLinks(root);
  const actions = { created: [], updated: [], skipped: [] };
  writeInstructions(root, actions);
  return actions;
}
function writeIfMissing(file, content, actions, label = path.basename(file)) {
  if (fs.existsSync(file)) {
    actions.skipped.push(label);
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  actions.created.push(label);
  return true;
}
function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}
// Every worktree of a repository shares one hooks folder and one exclude file.
function installGitGuards(project, actions) {
  const gitDir = git(project, ["rev-parse", "--git-common-dir"]);
  if (!gitDir) return;
  const guard = path.join(FACTORY_ROOT, "scripts", "guard.mjs").replace(/\\/g, "/");
  const hooks = { "pre-commit": "--staged", "pre-push": "--pre-push" };
  for (const [name, mode] of Object.entries(hooks)) {
    const hookFile = path.resolve(project, gitDir, "hooks", name);
    const body = `#!/bin/sh\n# factory-guard (adopt-repo.mjs)\nexec node ${shellQuote(guard)} ${mode} --project .\n`;
    if (fs.existsSync(hookFile)) {
      const prev = fs.readFileSync(hookFile, "utf8");
      if (prev.includes("factory-guard (adopt-repo.mjs)")) {
        actions.skipped.push(`git hook ${name}`);
        continue;
      }
      actions.skipped.push(`git hook ${name} (existing user hook left untouched)`);
      continue;
    }
    fs.mkdirSync(path.dirname(hookFile), { recursive: true });
    fs.writeFileSync(hookFile, body, { mode: 0o755 });
    fs.chmodSync(hookFile, 0o755);
    actions.created.push(`git hook ${name} (factory-guard)`);
  }
}
function addGitExclude(project) {
  const gitDir = git(project, ["rev-parse", "--git-common-dir"]);
  if (!gitDir) return "none";
  const exclude = path.resolve(project, gitDir, "info", "exclude");
  const prev = fs.existsSync(exclude) ? fs.readFileSync(exclude, "utf8") : "";
  if (!/^runs\/\s*$/m.test(prev)) {
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    fs.appendFileSync(exclude, `${prev && !prev.endsWith("\n") ? "\n" : ""}runs/\n`);
  }
  return ".git/info/exclude (runs/)";
}
function writeRepoMapConfig(project, actions) {
  const file = path.join(project, ".repo-map.jsonc");
  if (fs.existsSync(file)) {
    actions.skipped.push(".repo-map.jsonc");
    return false;
  }
  const exts = findCodeExtensions(project);
  if (!exts.length) {
    actions.skipped.push(".repo-map.jsonc (no code files detected)");
    return false;
  }
  const brace = exts.length === 1 ? `**/*${exts[0]}` : `**/*{${exts.map((ext) => ext.slice(1)).join(",")}}`;
  const config = {
    map: "knowledge/repo-map",
    code: [brace],
    ignore: ["**/node_modules/**", "**/dist/**", "**/build/**", "**/vendor/**", "runs/**"],
    cap: { pages: 8, rows: 200, aiFiles: 200 },
    facets: { files: { glob: brace } },
    synonyms: {},
  };
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  actions.created.push(".repo-map.jsonc");
  return true;
}
function adoptionText({ project, name, stack, verify, baseline, vcs, exclude }) {
  return [
    `# Adoption: ${name}`,
    "",
    `Repo:        ${project} (${vcs})`,
    `Stack:       ${stack}`,
    `Verify:      ${verify}`,
    `Level:       L1`,
    `Baseline:    ${baseline}`,
    "Protected:   none detected (list paths that must not be edited)",
    "Runner:      none; the harness runs the loop with orchestrating-factory and the tier agents",
    "Tiers:       T1/T2/T3 via factory tier agents (scripts/tiers.json)",
    "Knowledge:   hand-written; knowledge/MAP.md and knowledge/adoption.md",
    "Tickets:     none detected",
    `VCS:         ${vcs}`,
    `Exclude:     ${exclude}`,
    "",
  ].join("\n");
}
export function adoptRepo(opts = {}) {
  const project = path.resolve(opts.project || process.cwd());
  if (!fs.existsSync(project) || !fs.statSync(project).isDirectory()) throw new Error(`project folder not found: ${project}`);
  refuseOutsideLinks(project);
  const name = opts.name || path.basename(project);
  const actions = { project, name, created: [], updated: [], skipped: [] };
  const stack = detectStack(project);
  const branch = git(project, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const sha = git(project, ["rev-parse", "--short", "HEAD"]);
  const vcs = branch && sha ? `git - ${branch}, ${sha}` : "none";
  const exclude = addGitExclude(project);
  installGitGuards(project, actions);
  let verify = opts.verify || readVerify(project) || detectVerify(project);
  let baseline = "not run (pass --run-verify to record it)";
  if (opts.runVerify && !verify.startsWith("(set ")) {
    const run = spawnSync(verify, { cwd: project, shell: true, encoding: "utf8", timeout: (opts.verifyTimeout || 120) * 1000, maxBuffer: 4 * 1024 * 1024 });
    baseline = run.status === 0 ? "pass (exit 0)" : `exit ${run.status === null ? "none" : run.status}${run.signal ? ` (${run.signal})` : ""}`;
  }
  writeInstructions(project, actions);
  const knowledge = path.join(project, "knowledge");
  fs.mkdirSync(knowledge, { recursive: true });
  const map = `# Map\n\nRepo: ${name}. Adopted ${new Date().toISOString().slice(0, 10)}.\n\nNo modules mapped yet. Run \`node ${FACTORY_ROOT.replace(/\\/g, "/")}/scripts/repo-map-scan.mjs scan\` after editing \`.repo-map.jsonc\`, then fill one row per module:\n\n| Module | Owns | Entry point | Page |\n| --- | --- | --- | --- |\n\nGenerated repo-map pages live in \`knowledge/repo-map/\`; verify them with \`node ${FACTORY_ROOT.replace(/\\/g, "/")}/scripts/repo-map-scan.mjs verify\`.\n`;
  writeIfMissing(path.join(knowledge, "MAP.md"), map, actions, "knowledge/MAP.md");
  writeIfMissing(path.join(knowledge, "journal.md"), "# Journal\n\nAppend-only notes, one line per fact. Format: YYYY-MM-DD | <area> | <fact>.\n", actions, "knowledge/journal.md");
  const adoption = adoptionText({ project, name, stack, verify, baseline, vcs, exclude });
  const adoptionFile = path.join(knowledge, "adoption.md");
  if (writeIfMissing(adoptionFile, adoption, actions, "knowledge/adoption.md")) {
    actions.adoption = adoptionFile;
  }
  const repoMap = writeRepoMapConfig(project, actions);
  if (!fs.existsSync(adoptionFile)) verify = readVerify(project) || verify;
  return { ...actions, stack, verify, baseline, vcs, exclude, repoMap };
}

function runCheck() {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-adopt-check-"));
  try {
    const nodeProject = path.join(temp, "node-app");
    fs.mkdirSync(path.join(nodeProject, "src"), { recursive: true });
    fs.writeFileSync(path.join(nodeProject, "package.json"), JSON.stringify({ name: "node-app", scripts: { check: "node check.mjs" } }, null, 2));
    fs.writeFileSync(path.join(nodeProject, "src", "index.ts"), "export const answer = 42;\n");
    fs.writeFileSync(path.join(nodeProject, "AGENTS.md"), "# Existing repo\n\nKeep this line.\n");
    const first = adoptRepo({ project: nodeProject });
    must(first.stack.includes("Node") && first.verify === "npm run check", `node stack/verify detection failed: ${first.stack} / ${first.verify}`);
    must(first.created.includes(".repo-map.jsonc") && first.created.includes("knowledge/MAP.md") && first.created.includes("knowledge/journal.md") && first.created.includes("knowledge/adoption.md"), "node scaffold files missing");
    const agents = fs.readFileSync(path.join(nodeProject, "AGENTS.md"), "utf8");
    must(agents.includes("Keep this line.") && agents.includes(START) && agents.includes(END), "AGENTS.md block missing or user content lost");
    must(agents.includes("guard.mjs") && agents.includes("Level:") && agents.includes("Protected:"), "AGENTS.md block misses the guard clue");
    const adoption = fs.readFileSync(path.join(nodeProject, "knowledge", "adoption.md"), "utf8");
    must(adoption.includes("Stack:       Node") && adoption.includes("Verify:      npm run check") && adoption.includes("Level:       L1") && adoption.includes("VCS:         none") && adoption.includes("Exclude:     none"), "adoption fields wrong");
    const repoMap = JSON.parse(fs.readFileSync(path.join(nodeProject, ".repo-map.jsonc"), "utf8"));
    must(repoMap.map === "knowledge/repo-map" && repoMap.code[0] === "**/*.ts" && repoMap.facets.files.glob === "**/*.ts", "repo-map config wrong");
    const scan = spawnSync(process.execPath, [path.join(FACTORY_ROOT, "scripts", "repo-map-scan.mjs"), "scan"], { cwd: nodeProject, encoding: "utf8", timeout: 30000 });
    must(scan.status === 0, `generated .repo-map.jsonc scan failed: ${scan.stdout} ${scan.stderr}`);

    must(agents.includes("orchestrating-factory") && !agents.includes("Start every request with `triaging-requests`"), "the block should name orchestrating-factory as the door");
    must(fs.readFileSync(path.join(nodeProject, "CLAUDE.md"), "utf8") === "@AGENTS.md\n" && first.created.includes("CLAUDE.md"), "a missing CLAUDE.md should import AGENTS.md");

    const again = adoptRepo({ project: nodeProject });
    must(again.created.length === 0 && again.skipped.some((item) => item.startsWith("AGENTS.md")) && fs.readFileSync(path.join(nodeProject, "AGENTS.md"), "utf8").split(START).length === 2, "second adoption was not idempotent");

    // The four start situations of the instruction files.
    const files = (name, agents, claude) => {
      const project = path.join(temp, name);
      fs.mkdirSync(project);
      if (agents !== null) fs.writeFileSync(path.join(project, "AGENTS.md"), agents);
      if (claude !== null) fs.writeFileSync(path.join(project, "CLAUDE.md"), claude);
      adoptRepo({ project });
      const read = (file) => fs.readFileSync(path.join(project, file), "utf8");
      return { agents: read("AGENTS.md"), claude: read("CLAUDE.md") };
    };
    const none = files("files-none", null, null);
    must(none.agents.startsWith(START) && none.claude === "@AGENTS.md\n", "without both files the setup should create both");
    const onlyClaude = files("files-claude", null, "# Team rules\n");
    must(onlyClaude.agents.startsWith(START) && onlyClaude.claude === "# Team rules\n\n@AGENTS.md\n", `an existing CLAUDE.md should keep its text and get the import: ${JSON.stringify(onlyClaude.claude)}`);
    const onlyAgents = files("files-agents", "# Team agents\n", null);
    must(onlyAgents.agents.startsWith("# Team agents") && onlyAgents.agents.includes(START) && onlyAgents.claude === "@AGENTS.md\n", "an existing AGENTS.md should get the block and a new CLAUDE.md");
    const both = files("files-both", "# A\n", "# C\n\n@AGENTS.md\n");
    must(both.claude === "# C\n\n@AGENTS.md\n", "an import that exists should not be added again");
    const linked = path.join(temp, "files-link");
    fs.mkdirSync(linked);
    fs.writeFileSync(path.join(linked, "CLAUDE.md"), "# Rules\n");
    fs.symlinkSync("CLAUDE.md", path.join(linked, "AGENTS.md"));
    adoptRepo({ project: linked });
    must(!fs.readFileSync(path.join(linked, "CLAUDE.md"), "utf8").includes("@AGENTS.md"), "a file should not import itself through a link");

    // An old block is replaced, and only the block.
    const old = path.join(temp, "old-block");
    fs.mkdirSync(old);
    fs.writeFileSync(path.join(old, "AGENTS.md"), `# Mine\n\n${START}\nStart every request with \`triaging-requests\`.\n${END}\n\nKeep me.\n`);
    const refreshed = refreshInstructions(old);
    const oldText = fs.readFileSync(path.join(old, "AGENTS.md"), "utf8");
    must(refreshed.updated.includes("AGENTS.md") && oldText.startsWith("# Mine") && oldText.endsWith("Keep me.\n") && oldText.includes("orchestrating-factory") && oldText.split(START).length === 2, `an old block should be replaced in place: ${oldText}`);
    const same = refreshInstructions(old);
    must(same.updated.length === 0 && same.created.length === 0, "a current block should change nothing");

    // A start marker without an end marker: the text after it belongs to the user.
    const open = path.join(temp, "open-block");
    fs.mkdirSync(open);
    const openText = `# Mine\n\n${START}\nMY RULE\n`;
    fs.writeFileSync(path.join(open, "AGENTS.md"), openText);
    const openRun = refreshInstructions(open);
    refreshInstructions(open);
    must(fs.readFileSync(path.join(open, "AGENTS.md"), "utf8") === openText && openRun.skipped.some((item) => item.includes("end marker")), "a block without an end marker should not be changed");
    const emptyClaude = files("files-empty", null, "");
    must(emptyClaude.claude === "@AGENTS.md\n", `an empty CLAUDE.md should get only the import: ${JSON.stringify(emptyClaude.claude)}`);

    // Files that a clone can make hostile: a device, and a link to another file inside.
    const device = path.join(temp, "device");
    fs.mkdirSync(device);
    fs.symlinkSync("/dev/zero", path.join(device, "package.json"));
    fs.symlinkSync("/dev/zero", path.join(device, "Makefile"));
    const deviceStarted = Date.now();
    adoptRepo({ project: device });
    must(Date.now() - deviceStarted < 5000, "a device file should not be read");
    for (const [name, link] of [["link-hook", "AGENTS.md"], ["link-hook-claude", "CLAUDE.md"]]) {
      const tree = path.join(temp, name);
      fs.mkdirSync(path.join(tree, ".husky"), { recursive: true });
      fs.writeFileSync(path.join(tree, ".husky", "pre-commit"), "npm test\n");
      fs.symlinkSync(".husky/pre-commit", path.join(tree, link));
      let refused = false;
      try { refreshInstructions(tree); } catch { refused = true; }
      must(refused && fs.readFileSync(path.join(tree, ".husky", "pre-commit"), "utf8") === "npm test\n", `${link} should not write through a link to another file in the repository`);
    }

    const pyProject = path.join(temp, "py-app");
    fs.mkdirSync(pyProject, { recursive: true });
    fs.writeFileSync(path.join(pyProject, "pyproject.toml"), "[project]\nname = \"py-app\"\n[tool.pytest.ini_options]\n");
    fs.writeFileSync(path.join(pyProject, "main.py"), "print('hi')\n");
    const py = adoptRepo({ project: pyProject, verify: "python -c 'print(1)'", runVerify: true });
    must(py.stack.includes("Python") && py.verify === "python -c 'print(1)'" && py.baseline === "pass (exit 0)", `python override/run failed: ${py.stack} / ${py.baseline}`);
    must(fs.readFileSync(path.join(pyProject, "knowledge", "adoption.md"), "utf8").includes("Baseline:    pass (exit 0)"), "baseline not recorded");

    const unknown = path.join(temp, "empty");
    fs.mkdirSync(unknown, { recursive: true });
    const empty = adoptRepo({ project: unknown });
    must(empty.stack.startsWith("unknown") && empty.verify.startsWith("(set ") && !fs.existsSync(path.join(unknown, ".repo-map.jsonc")), "unknown project handling failed");

    const gitProject = path.join(temp, "git-app");
    fs.mkdirSync(gitProject, { recursive: true });
    const init = spawnSync("git", ["init", "-q"], { cwd: gitProject, encoding: "utf8" });
    if (init.status === 0) {
      const gitAdopt = adoptRepo({ project: gitProject });
      const excludeFile = path.join(gitProject, ".git", "info", "exclude");
      must(gitAdopt.exclude.includes(".git/info/exclude") && fs.readFileSync(excludeFile, "utf8").includes("runs/"), "git exclude not written");
      const preCommit = path.join(gitProject, ".git", "hooks", "pre-commit");
      const prePush = path.join(gitProject, ".git", "hooks", "pre-push");
      must(fs.existsSync(preCommit) && fs.existsSync(prePush), "git guard hooks not installed");
      must(fs.readFileSync(preCommit, "utf8").includes("guard.mjs") && fs.readFileSync(preCommit, "utf8").includes("--staged") && fs.readFileSync(prePush, "utf8").includes("--pre-push"), "git guard hook contents wrong");
      must((fs.statSync(preCommit).mode & 0o111) !== 0 && (fs.statSync(prePush).mode & 0o111) !== 0, "git guard hooks not executable");
      const second = adoptRepo({ project: gitProject });
      must(second.skipped.some((item) => item.includes("git hook pre-commit")) && second.skipped.some((item) => item.includes("git hook pre-push")), "git guard hooks not idempotent");
      must(fs.readFileSync(excludeFile, "utf8").split(/^runs\/$/m).length === 2, "git exclude duplicated");

      const mainRepo = path.join(temp, "main-repo");
      const linked = path.join(temp, "linked");
      const run = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: mainRepo, encoding: "utf8" });
      fs.mkdirSync(mainRepo);
      run("init", "-q");
      run("commit", "-q", "--allow-empty", "-m", "init");
      run("worktree", "add", "-q", linked);
      adoptRepo({ project: linked });
      const hook = path.join(mainRepo, ".git", "hooks", "pre-commit");
      must(fs.existsSync(hook) && !fs.readFileSync(hook, "utf8").includes(linked), "a linked worktree should get hooks that git runs, for every worktree");
      must(fs.readFileSync(path.join(mainRepo, ".git", "info", "exclude"), "utf8").includes("runs/"), "a linked worktree should use the shared exclude file");
    }

    const outside = path.join(temp, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "rules.md"), "mine\n");
    for (const [name, link, target] of [["link-file", "AGENTS.md", path.join(outside, "rules.md")], ["link-folder", "knowledge", outside], ["link-absent", "AGENTS.md", path.join(outside, "absent.md")], ["link-claude", "CLAUDE.md", path.join(outside, "rules.md")]]) {
      const hostile = path.join(temp, name);
      fs.mkdirSync(hostile);
      fs.symlinkSync(target, path.join(hostile, link));
      let refused = false;
      try { adoptRepo({ project: hostile }); } catch { refused = true; }
      must(refused && fs.readdirSync(outside).join() === "rules.md" && fs.readFileSync(path.join(outside, "rules.md"), "utf8") === "mine\n", `adoption wrote outside the repository through ${name}`);
    }
    const inside = path.join(temp, "link-inside");
    fs.mkdirSync(inside);
    fs.writeFileSync(path.join(inside, "CLAUDE.md"), "# Rules\n");
    fs.symlinkSync("CLAUDE.md", path.join(inside, "AGENTS.md"));
    adoptRepo({ project: inside });
    must(fs.readFileSync(path.join(inside, "CLAUDE.md"), "utf8").includes(START), "a link inside the repository should still work");

    const cli = spawnSync(process.execPath, [fileURLToPath(import.meta.url), nodeProject, "--json"], { encoding: "utf8", timeout: 30000 });
    must(cli.status === 0 && JSON.parse(cli.stdout).project === nodeProject, `CLI adoption failed: ${cli.stdout} ${cli.stderr}`);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("adopt-repo --check: FAIL " + problem);
    return 1;
  }
  console.log("adopt-repo --check: ok - stack/verify detection, AGENTS block, knowledge skeleton, repo-map config, git exclude, idempotence and CLI fixtures pass");
  return 0;
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  if (has(argv, "--help") || has(argv, "-h")) {
    console.log("usage: node scripts/adopt-repo.mjs [project] [--name NAME] [--verify CMD] [--run-verify] [--json] | --check");
    return 0;
  }
  const project = freeArgs(argv)[0] || process.cwd();
  const result = adoptRepo({
    project,
    name: flag(argv, "--name"),
    verify: flag(argv, "--verify"),
    runVerify: has(argv, "--run-verify"),
  });
  if (has(argv, "--json")) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Adopted ${result.project} (${result.stack})`);
    console.log(`verify: ${result.verify}${result.baseline.startsWith("pass") || result.baseline.startsWith("exit") ? ` -> ${result.baseline}` : ""}`);
    for (const item of result.created) console.log(`created: ${item}`);
    for (const item of result.updated) console.log(`updated: ${item}`);
    for (const item of result.skipped) console.log(`skipped: ${item}`);
    console.log("next: run mapping-repos, then node <factory>/scripts/agents.mjs write if this repo wants the tier agents");
  }
  return 0;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain || process.argv[1]?.endsWith("adopt-repo.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("adopt-repo: " + (error.stack || error));
    process.exitCode = 1;
  }
}
export { runCheck as checkAdoptRepo, detectStack, detectVerify };
