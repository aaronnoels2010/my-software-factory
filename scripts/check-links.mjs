#!/usr/bin/env node
// Compare every skill in this repo with what each harness folder holds.
// A harness folder may hold a copy or a link; both are checked.
// Usage:
//   node scripts/check-links.mjs                check the default targets
//   node scripts/check-links.mjs DIR ...        check the given directories
//   node scripts/check-links.mjs --strict ...   also fail on a missing skill
// Exit: 0 when in sync, 1 on a difference, a broken link or (--strict) a missing skill.
import { readdirSync, readFileSync, existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { join, resolve, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { homedir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(root, "skills");

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const expand = (p) => p.replace(/^~(?=$|[\\/])/, homedir());
let targets = args.filter((a) => !a.startsWith("--")).map(expand);
if (targets.length === 0) targets = [join(homedir(), ".claude", "skills"), join(homedir(), ".agents", "skills")];

const skillNames = readdirSync(skillsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
  .filter((e) => existsSync(join(skillsDir, e.name, "SKILL.md")))
  .map((e) => e.name)
  .sort();
const known = new Set(skillNames);

const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

function tree(dir) {
  const out = new Map();
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === ".DS_Store") continue;
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.set(relative(dir, full).split(sep).join("/"), hash(full));
    }
  };
  walk(dir);
  return out;
}

let failures = 0;
let warnings = 0;

for (const target of targets) {
  console.log(target);
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    console.log("  missing folder (nothing to compare)");
    continue;
  }
  const entries = readdirSync(target).filter((n) => !n.startsWith("."));
  const extra = entries.filter((n) => !known.has(n));
  const counts = { same: 0, linked: 0, missing: 0, differs: 0, broken: 0 };
  for (const name of skillNames) {
    const link = join(target, name);
    const src = join(skillsDir, name);
    let st;
    try {
      st = lstatSync(link);
    } catch {
      st = null;
    }
    if (!st) {
      counts.missing++;
      if (strict) {
        failures++;
        console.log(`  ${name}: missing`);
      } else {
        warnings++;
      }
      continue;
    }
    if (st.isSymbolicLink()) {
      let real = null;
      try {
        real = realpathSync(link);
      } catch {
        real = null;
      }
      if (!real) {
        counts.broken++;
        failures++;
        console.log(`  ${name}: broken link -> ${link}`);
      } else if (real === realpathSync(src)) {
        counts.linked++;
      } else {
        counts.broken++;
        failures++;
        console.log(`  ${name}: link points elsewhere -> ${real}`);
      }
      continue;
    }
    if (!st.isDirectory()) {
      counts.broken++;
      failures++;
      console.log(`  ${name}: not a folder`);
      continue;
    }
    const a = tree(src);
    const b = tree(link);
    const changed = [...a.keys()].filter((k) => b.has(k) && b.get(k) !== a.get(k));
    const missing = [...a.keys()].filter((k) => !b.has(k));
    const added = [...b.keys()].filter((k) => !a.has(k));
    if (changed.length + missing.length + added.length === 0) {
      counts.same++;
      continue;
    }
    counts.differs++;
    failures++;
    const parts = [];
    if (changed.length) parts.push(`changed ${changed.join(", ")}`);
    if (missing.length) parts.push(`missing ${missing.join(", ")}`);
    if (added.length) parts.push(`extra ${added.join(", ")}`);
    console.log(`  ${name}: differs (${parts.join("; ")})`);
  }
  const summary = [
    `${counts.same} same`,
    `${counts.linked} linked`,
    `${counts.missing} missing`,
    `${counts.differs} differs`,
    `${counts.broken} broken`,
  ];
  console.log(`  ${summary.join(", ")}${extra.length ? `, ${extra.length} extra (not in this repo)` : ""}`);
}

if (failures) {
  console.log(`\n${failures} problem(s). Copy or link again: scripts/link-skills.sh <target>`);
  process.exit(1);
}
console.log(`\nIn sync${warnings ? ` (${warnings} missing, allowed without --strict)` : ""}.`);
