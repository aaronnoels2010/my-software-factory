#!/usr/bin/env node
// Checks the presence of the gate rows and slice evidence in a run record.
// Usage: node scripts/check-run.mjs runs/<id>
import { readFileSync, existsSync } from "node:fs";
import { join, resolve, dirname, basename } from "node:path";

const TYPES = new Set(["feature", "bug", "docs", "changelog", "audit", "refactor"]);
const LEVELS = new Set(["L0", "L1", "L2"]);
const DELEGATION = new Set(["none", "readers", "readers+writers"]);
const STATUS = new Set(["pending", "running", "done", "failed", "blocked", "skipped"]);
const GATES = ["plan", "protection", "evidence", "second-opinion", "report"];

const problems = [];
const fail = (msg) => problems.push(msg);

const arg = process.argv[2];
if (!arg) {
  console.error("usage: node scripts/check-run.mjs runs/<id>");
  process.exit(2);
}

const runDir = resolve(arg);
const runId = basename(runDir);
const root = basename(dirname(runDir)) === "runs" ? dirname(dirname(runDir)) : dirname(runDir);

const briefPath = join(runDir, "BRIEF.md");
const recordPath = join(runDir, "RUN.md");
const reportPath = join(runDir, "REPORT.md");

if (!existsSync(briefPath)) fail(`${runId}: BRIEF.md is missing`);
if (!existsSync(recordPath)) fail(`${runId}: RUN.md is missing`);
if (problems.length) {
  console.error(`check-run: ${problems.length} problem(s)`);
  for (const p of problems) console.error("  " + p);
  process.exit(1);
}

const brief = readFileSync(briefPath, "utf8");
const record = readFileSync(recordPath, "utf8");

function field(text, label) {
  const line = text
    .split(/\r?\n/)
    .find((l) => l.trim().toLowerCase().startsWith(label.toLowerCase() + ":"));
  return line ? line.slice(line.indexOf(":") + 1).trim() : undefined;
}

function filled(v) {
  return v !== undefined && v !== "" && !/^<.*>$/.test(v);
}

for (const label of ["Goal", "Type", "Deliverable", "Exit test", "Level", "Delegation"]) {
  if (!filled(field(brief, label))) fail(`BRIEF.md: "${label}" is missing or empty`);
}

const type = field(brief, "Type");
if (filled(type) && !TYPES.has(type.toLowerCase())) {
  fail(`BRIEF.md: Type "${type}" is not one of ${[...TYPES].join(", ")}`);
}
const level = field(brief, "Level");
if (filled(level) && !LEVELS.has(level)) fail(`BRIEF.md: Level "${level}" must be L0, L1 or L2`);
const delegation = field(brief, "Delegation");
if (filled(delegation) && !DELEGATION.has(delegation)) {
  fail(`BRIEF.md: Delegation "${delegation}" must be none, readers or readers+writers`);
}

const rows = record
  .split(/\r?\n/)
  .filter((l) => l.trim().startsWith("|"))
  .map((l) =>
    l
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim())
  );

const slices = rows.filter((r) => r.length === 8 && /^\d+$/.test(r[0]));
if (!slices.length) fail("RUN.md: no slice rows");

const gateRows = new Map();
for (const r of rows) {
  if (r.length === 3 && GATES.includes(r[0].toLowerCase())) {
    gateRows.set(r[0].toLowerCase(), { result: r[1].toLowerCase(), evidence: r[2] });
  }
}
for (const gate of GATES) if (!gateRows.has(gate)) fail(`RUN.md: gate row "${gate}" is missing`);

const hasEvidence = (v) => v !== undefined && v !== "" && v !== "-" && !/^<.*>$/.test(v);
const splitPaths = (v) =>
  (v || "")
    .replace(/`/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const norm = (p) => p.replace(/^\.\//, "").replace(/\/+$/, "").trim();
const overlap = (a, b) => a === b || a.startsWith(b + "/") || b.startsWith(a + "/");

let writerCount = 0;
for (const r of slices) {
  const [, group, role, slice, files, , status, evidence] = r;
  const where = `slice ${r[0]}${slice && slice !== "-" ? ` (${slice})` : ""}`;
  const st = status.toLowerCase();
  if (!STATUS.has(st)) fail(`RUN.md: ${where} has status "${status}"`);
  if (st === "done" && !hasEvidence(evidence)) fail(`RUN.md: ${where} is done without evidence`);
  if ((st === "failed" || st === "blocked") && !hasEvidence(evidence)) {
    fail(`RUN.md: ${where} is ${st} without a reason`);
  }
  if (role.toLowerCase() === "writer") {
    writerCount++;
    if (!hasEvidence(files)) fail(`RUN.md: ${where} is a writer with no files`);
  }
  void group;
}

const byGroup = new Map();
for (const r of slices) {
  if (r[2].toLowerCase() !== "writer") continue;
  const group = r[1] || "(none)";
  if (!byGroup.has(group)) byGroup.set(group, []);
  for (const f of splitPaths(r[4])) byGroup.get(group).push({ path: norm(f), slice: r[0] });
}
for (const [group, list] of byGroup) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[i].slice === list[j].slice) continue;
      if (overlap(list[i].path, list[j].path)) {
        fail(
          `RUN.md: group ${group} has two writers on ${list[i].path} and ${list[j].path}; merge them or serialize`
        );
      }
    }
  }
}

const adoptionPath = join(root, "knowledge", "adoption.md");
if (existsSync(adoptionPath)) {
  const protectedLine = field(readFileSync(adoptionPath, "utf8"), "Protected");
  const protectedPaths =
    protectedLine && protectedLine.toLowerCase() !== "none" ? splitPaths(protectedLine) : [];
  for (const r of slices) {
    if (r[2].toLowerCase() !== "writer") continue;
    for (const f of splitPaths(r[4])) {
      const p = norm(f);
      const hit = protectedPaths.find((x) => overlap(p, norm(x)));
      if (hit) fail(`RUN.md: slice ${r[0]} writes protected path ${p} (${hit})`);
    }
  }
}

if (existsSync(reportPath)) {
  for (const gate of GATES) {
    const row = gateRows.get(gate);
    if (!row) continue;
    if (row.result !== "pass") fail(`RUN.md: gate "${gate}" is ${row.result || "unset"} but REPORT.md exists`);
    if (row.result === "pass" && !hasEvidence(row.evidence)) {
      fail(`RUN.md: gate "${gate}" passes with no evidence`);
    }
  }
  const opinion = gateRows.get("second-opinion");
  if (opinion && opinion.result === "pass") {
    const ev = opinion.evidence;
    const author = ev.match(/author:\s*([^,;|]+)/i)?.[1]?.trim();
    const reviewer = ev.match(/reviewer:\s*([^,;|]+)/i)?.[1]?.trim();
    const verdict = ev.match(/verdict:\s*(ship with notes|ship|block)/i)?.[1]?.toLowerCase();
    if (!author || !reviewer) fail("RUN.md: second-opinion evidence needs author and reviewer");
    else if (author.toLowerCase() === reviewer.toLowerCase()) fail("RUN.md: reviewer is the author");
    if (!verdict) fail("RUN.md: second-opinion evidence needs verdict: ship, ship with notes or block");
    if (verdict === "block") fail("RUN.md: second-opinion verdict is block");
  }
}

if (problems.length) {
  console.error(`check-run: ${problems.length} problem(s) in ${runId}`);
  for (const p of problems) console.error("  " + p);
  process.exit(1);
}

const passed = [...gateRows.values()].filter((r) => r.result === "pass").length;
console.log(
  `check-run: ok - ${slices.length} slice(s), ${writerCount} writer(s), ${passed}/${GATES.length} gate(s) pass`
);
