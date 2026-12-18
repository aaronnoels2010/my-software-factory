// Shared filesystem, factory-binding and prompt helpers for eval runners.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

export const SKIP_COPY = new Set([".git", "runs", "memory", "context", "todo", "goal", "backups", "node_modules", ".cache", ".omo", ".remember", ".DS_Store"]);
export const BINDING_PATHS = ["AGENTS.md", "skills", "scripts", "evals", "docs", "knowledge", "VERSION"];

export function clip(text, max) {
  const value = String(text ?? "");
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 3)) + "...";
}
export function flag(argv, name) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}
export function has(argv, name) {
  return argv.includes(name);
}
export function allFlags(argv, name) {
  const values = [];
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === name && argv[index + 1] !== undefined) values.push(argv[index + 1]);
  }
  return values;
}
export function casePrompt(testCase) {
  return `${testCase.prompt}\n\nEnd your reply with a factory result envelope (see skills/orchestrating-factory/references/result-envelope.md).`;
}
export function loadGolden(root, name) {
  return JSON.parse(fs.readFileSync(path.join(root, "evals", `${name}-golden.json`), "utf8"));
}

export function copyTree(source, dest, opts = {}) {
  const skipTop = opts.skipTop || SKIP_COPY;
  const excludeGoldens = opts.excludeGoldens === true;
  fs.cpSync(source, dest, {
    recursive: true,
    filter: (src) => {
      if (src === source) return true;
      const rel = path.relative(source, src).split(path.sep).join("/");
      const top = rel.split("/")[0];
      if (skipTop.has(top)) return false;
      if (excludeGoldens && /^evals\/[^/]+-golden\.json$/.test(rel)) return false;
      return true;
    },
  });
}

export function dirSnapshot(dir, opts = {}) {
  const skipTop = opts.skipTop || null;
  const files = new Map();
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (current === dir && skipTop && skipTop.has(entry.name)) continue;
      const absolute = path.join(current, entry.name);
      const rel = path.relative(dir, absolute).split(path.sep).join("/");
      const stat = fs.lstatSync(absolute);
      const mode = (stat.mode & 0o7777).toString(8);
      if (stat.isDirectory()) {
        files.set(rel, `dir:${mode}`);
        walk(absolute);
      } else if (stat.isFile()) {
        files.set(rel, `file:${mode}:${crypto.createHash("sha256").update(fs.readFileSync(absolute)).digest("hex")}`);
      } else if (stat.isSymbolicLink()) {
        files.set(rel, `symlink:${mode}:${fs.readlinkSync(absolute)}`);
      } else {
        files.set(rel, `other:${mode}`);
      }
    }
  };
  walk(dir);
  return files;
}

export function diffSnapshots(before, after) {
  const changed = [];
  for (const [file, hash] of after) if (before.get(file) !== hash) changed.push(file);
  for (const file of before.keys()) if (!after.has(file)) changed.push(file);
  return changed.sort();
}

function walkFingerprint(dir, relativePath, entries, excludeGoldens) {
  const absolute = path.join(dir, relativePath);
  const normalized = relativePath.replace(/\\/g, "/");
  if (excludeGoldens && /^evals\/[^/]+-golden\.json$/.test(normalized) && fs.existsSync(absolute) && fs.lstatSync(absolute).isFile()) return;
  if (!fs.existsSync(absolute)) { entries.push(`${relativePath}:missing`); return; }
  const stat = fs.lstatSync(absolute);
  const mode = (stat.mode & 0o7777).toString(8);
  if (stat.isDirectory()) {
    entries.push(`${relativePath || "."}:dir:${mode}`);
    for (const name of fs.readdirSync(absolute).sort()) walkFingerprint(dir, path.join(relativePath, name), entries, excludeGoldens);
  } else if (stat.isFile()) {
    const hash = crypto.createHash("sha256").update(fs.readFileSync(absolute)).digest("hex");
    entries.push(`${normalized}:file:${mode}:${hash}`);
  } else if (stat.isSymbolicLink()) {
    entries.push(`${normalized}:symlink:${mode}:${fs.readlinkSync(absolute)}`);
  }
}
export function factoryFingerprint(dir, opts = {}) {
  const entries = [];
  for (const item of BINDING_PATHS) walkFingerprint(dir, item, entries, opts.excludeGoldens === true);
  return crypto.createHash("sha256").update(entries.sort().join("\n")).digest("hex");
}

// Copy the selected factory without expected-answer goldens, then attach its
// skills and instructions to an empty eval project for one harness run.
export function bindFactory(project, temp, opts = {}) {
  const factoryRoot = opts.factoryRoot;
  if (!factoryRoot) throw new Error("bindFactory requires factoryRoot");
  const boundRoot = path.join(temp, "factory");
  copyTree(factoryRoot, boundRoot, { excludeGoldens: true });
  const instructions = [
    "# Factory under evaluation",
    "",
    `Use the factory content at \`${boundRoot}\` for this task. Start with its orchestrating-factory skill, which triages with its route table.`,
    "Do not use installed global skills, hooks or configuration; they are not part of this evaluation.",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(project, "AGENTS.md"), instructions);
  fs.writeFileSync(path.join(project, "CLAUDE.md"), instructions);
  fs.mkdirSync(path.join(project, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(project, ".claude", "settings.json"), "{}\n");
  fs.mkdirSync(path.join(project, ".opencode"), { recursive: true });
  for (const dir of [path.join(project, ".claude", "skills"), path.join(project, ".opencode", "skills")]) {
    try { fs.symlinkSync(path.join(boundRoot, "skills"), dir, "dir"); }
    catch { fs.cpSync(path.join(boundRoot, "skills"), dir, { recursive: true }); }
  }
  fs.writeFileSync(path.join(project, ".opencode", "opencode.json"), JSON.stringify({ instructions: ["AGENTS.md"], plugins: [] }, null, 2) + "\n");
  const configDir = path.join(temp, "opencode-config");
  fs.mkdirSync(configDir, { recursive: true });
  return { boundRoot, configDir, hash: factoryFingerprint(boundRoot) };
}

export function harnessRunOptions(def, project, binding, opts = {}) {
  const runOpts = { timeout: opts.timeout ?? 180, cwd: project };
  if (opts.env) runOpts.env = opts.env;
  if (def.name === "claude") {
    runOpts.extraArgs = [
      "--setting-sources", "project",
      "--strict-mcp-config",
      "--settings", "{}",
      "--add-dir", binding.boundRoot,
      "--permission-mode", "bypassPermissions",
    ];
  }
  if (def.name === "opencode") {
    runOpts.env = {
      ...(opts.env || {}),
      OPENCODE_CONFIG: path.join(project, ".opencode", "opencode.json"),
      OPENCODE_CONFIG_DIR: binding.configDir,
    };
  }
  return runOpts;
}

export function boundProject(factoryRoot, prefix) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    const project = path.join(temp, "project");
    fs.mkdirSync(project, { recursive: true });
    return { temp, project, binding: bindFactory(project, temp, { factoryRoot }) };
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true });
    throw error;
  }
}
