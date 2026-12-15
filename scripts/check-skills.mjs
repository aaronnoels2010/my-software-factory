#!/usr/bin/env node
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(root, "skills");
const problems = [];
const names = new Set();

const dirs = readdirSync(skillsDir).filter((d) => {
  if (d.startsWith("_") || d.startsWith(".")) return false;
  return statSync(join(skillsDir, d)).isDirectory();
});

function mdFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? mdFiles(join(dir, e.name))
      : e.name.endsWith(".md")
        ? [join(dir, e.name)]
        : []
  );
}

for (const dir of dirs) {
  const file = join(skillsDir, dir, "SKILL.md");
  const at = `skills/${dir}/SKILL.md`;
  if (!existsSync(file)) {
    problems.push(`${at}: missing SKILL.md`);
    continue;
  }
  const text = readFileSync(file, "utf8");
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!fm) {
    problems.push(`${at}: no YAML frontmatter block`);
    continue;
  }
  const body = fm[1];
  const rest = text.slice(fm[0].length);

  const keys = [...body.matchAll(/^([A-Za-z0-9_-]+):/gm)].map((m) => m[1]);
  const extra = keys.filter((k) => k !== "name" && k !== "description");
  if (extra.length) problems.push(`${at}: non-portable frontmatter keys: ${extra.join(", ")}`);

  const name = body.match(/^name:\s*(.+)$/m)?.[1]?.trim();
  const desc = body.match(/^description:\s*(.+)$/m)?.[1]?.trim();

  if (!name) problems.push(`${at}: missing name`);
  else {
    if (name !== dir) problems.push(`${at}: name "${name}" does not match folder "${dir}"`);
    if (names.has(name)) problems.push(`${at}: duplicate name "${name}"`);
    names.add(name);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) problems.push(`${at}: name must be lowercase letters, digits and hyphens`);
    if (name.length > 64) problems.push(`${at}: name is ${name.length} chars, max 64`);
    if (/\b(anthropic|claude)\b/.test(name)) problems.push(`${at}: name uses a reserved word`);
  }

  if (!desc) problems.push(`${at}: missing description`);
  else {
    if (desc.length > 1024) problems.push(`${at}: description is ${desc.length} chars, max 1024`);
    if (/<[^>]+>/.test(desc)) problems.push(`${at}: description contains an XML tag`);
    if (/^(I|You|We)\b/.test(desc)) problems.push(`${at}: description must be third person, not "${desc.split(" ")[0]}"`);
    if (!/Use when/.test(desc)) problems.push(`${at}: description must name its trigger with "Use when"`);
  }

  const bodyLines = rest.split("\n").length;
  if (bodyLines > 500) problems.push(`${at}: body is ${bodyLines} lines, keep it under 500`);

  const related = rest.match(/^## Related\s*\n([\s\S]*?)(?=\n## |$)/m);
  if (!related) problems.push(`${at}: missing ## Related section`);
  else if (!/\]\([^)]+\.md(?:#[^)]*)?\)/.test(related[1])) problems.push(`${at}: ## Related has no link to another skill`);

  if (/\\[A-Za-z0-9_]/.test(rest)) problems.push(`${at}: Windows-style path found, use forward slashes`);

  for (const md of mdFiles(join(skillsDir, dir))) {
    const label = md.slice(root.length + 1);
    for (const [, raw] of readFileSync(md, "utf8").matchAll(/\]\(([^)\s]+\.md(?:#[^)]*)?)\)/g)) {
      const target = raw.split("#")[0];
      if (/^[a-z]+:/i.test(target)) continue;
      if (!existsSync(resolve(dirname(md), target))) {
        problems.push(`${label}: broken relative link ${raw}`);
      }
    }
  }
}

function checkCatalogue(label, file, pattern, unique = false) {
  if (!existsSync(file)) {
    problems.push(`${label}: missing`);
    return;
  }
  const counts = new Map();
  for (const [, name] of readFileSync(file, "utf8").matchAll(pattern)) {
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  for (const name of dirs) if (!counts.has(name)) problems.push(`${label}: no entry for skill "${name}"`);
  for (const [name, n] of counts) {
    if (!dirs.includes(name)) problems.push(`${label}: entry for "${name}" but skills/${name} does not exist`);
    else if (unique && n > 1) problems.push(`${label}: ${n} entries for skill "${name}"`);
  }
}

checkCatalogue("AGENTS.md", join(root, "AGENTS.md"), /\]\(skills\/([^/)]+)\/SKILL\.md\)/g);
checkCatalogue("skills/README.md", join(skillsDir, "README.md"), /\]\(([a-z0-9-]+)\/SKILL\.md\)/g, true);

const routePath = join(skillsDir, "triaging-requests", "references", "route-table.md");
checkCatalogue("route-table.md", routePath, /\]\(\.\.\/\.\.\/([a-z0-9-]+)\/SKILL\.md\)/g);

if (problems.length) {
  console.error(`check-skills: ${problems.length} problem(s)`);
  for (const p of problems) console.error("  " + p);
  process.exit(1);
}
console.log(`check-skills: ok - ${dirs.length} skill(s): ${dirs.sort().join(", ")}`);
