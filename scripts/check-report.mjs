#!/usr/bin/env node
// Checks one factory result envelope against scripts/report-schema.json.
//
//   node scripts/check-report.mjs <file>   check the envelope in a file; other lines are ignored
//   node scripts/check-report.mjs          check stdin
//   node scripts/check-report.mjs --check  self-test
import { readFileSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const defaultRoot = process.env.FACTORY_ROOT ? resolve(process.env.FACTORY_ROOT) : resolve(here, "..");
const readSchema = () => JSON.parse(readFileSync(join(here, "report-schema.json"), "utf8"));

export function check(text, schema = readSchema(), root = defaultRoot) {
  const problems = [];
  const labels = schema.fields.map((f) => f.label);
  const fields = {};
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const m = line.match(/^\s*([A-Z][A-Za-z ]*):\s*(.*)$/);
    if (!m || !labels.includes(m[1])) continue;
    if (m[1] in fields) problems.push(`duplicate field: ${m[1]}`);
    else fields[m[1]] = m[2].trim();
  }
  for (const f of schema.fields) {
    if (!f.required) continue;
    if (!(f.label in fields)) { problems.push(`missing field: ${f.label}`); continue; }
    const value = fields[f.label];
    if (!value) { problems.push(`empty field: ${f.label}`); continue; }
    if (f.values && !f.values.includes(value)) problems.push(`${f.label}: "${value}" is not one of ${f.values.join(", ")}`);
    if (f.pattern && !new RegExp(f.pattern).test(value)) problems.push(`${f.label}: "${value}" does not match ${f.pattern}`);
    if (f.skills) {
      for (const name of value.split(" -> ")) {
        if (!existsSync(join(root, "skills", name, "SKILL.md"))) problems.push(`${f.label}: unknown skill "${name}"`);
      }
    }
  }
  for (const rule of schema.rules ?? []) {
    if (!Object.entries(rule.when ?? {}).every(([k, v]) => fields[k] === v)) continue;
    for (const [k, re] of Object.entries(rule.require ?? {})) {
      if (!(k in fields) || !new RegExp(re).test(fields[k])) problems.push(`${rule.when.Outcome}: ${k} must match ${re}`);
    }
    for (const [k, re] of Object.entries(rule.forbid ?? {})) {
      if (k in fields && new RegExp(re, "i").test(fields[k])) problems.push(`${rule.when.Outcome}: ${k} must not match ${re}`);
    }
  }
  return problems;
}

const VALID_DONE = [
  "Goal: ship the change",
  "",
  "Outcome:       done",
  "Chain:         implementing-changes -> verifying-changes",
  "Tiers used:    T2/factory-t2, 0 retries",
  "Evidence:      node check.mjs -> exit 0",
  "Changed:       src/a.js",
  "Docs impact:   none, because the change is internal",
  "Assumed:       none",
  "Blocked:       none",
  "Not verified:  none",
  "Learned:       none",
].join("\n");

function selfCheck() {
  const problems = [];
  const must = (ok, msg) => { if (!ok) problems.push(msg); };
  const fields = readSchema().fields.map((f) => f.label);
  const variant = (label, value) => VALID_DONE.split("\n").map((l) => (l.startsWith(label + ":") ? `${label}: ${value}` : l)).join("\n");
  const drop = (label) => VALID_DONE.split("\n").filter((l) => !l.startsWith(label + ":")).join("\n");

  must(check(VALID_DONE).length === 0, "a valid done envelope must pass");
  must(check("Answer: at path:line\n" + variant("Outcome", "answered").replace("node check.mjs -> exit 0", "src/a.js:12")).length === 0, "a valid answered envelope must pass");
  must(check(variant("Outcome", "blocked").replace("Evidence:      node check.mjs -> exit 0", "Evidence:      none").replace("Blocked:       none", "Blocked:       a secret -> remove it from the request")).length === 0, "a valid blocked envelope must pass");
  must(check(variant("Outcome", "candidate")).length === 0, "a valid candidate envelope must pass");
  must(check(drop("Learned")).some((p) => p.includes("missing field: Learned")), "a missing field must fail");
  must(check(variant("Outcome", "shipped")).some((p) => p.includes("Outcome")), "an unknown outcome must fail");
  must(check(variant("Evidence", "looks fine")).some((p) => p.includes("Evidence")), "done without exit 0 must fail");
  must(check(variant("Outcome", "blocked").replace("Evidence:      node check.mjs -> exit 0", "Evidence:      none")).some((p) => p.includes("Blocked")), "blocked with Blocked none must fail");
  must(check(variant("Chain", "no-such-skill -> verifying-changes")).some((p) => p.includes("unknown skill")), "an unknown chain skill must fail");
  must(check(variant("Tiers used", "many")).some((p) => p.includes("Tiers used")), "Tiers used without a tier must fail");
  must(check(VALID_DONE + "\nOutcome: done\n").some((p) => p.includes("duplicate")), "a duplicate field must fail");
  must(check(VALID_DONE.replace(/\n/g, "\r\n")).length === 0, "a CRLF envelope must pass");

  const template = join(defaultRoot, "skills", "orchestrating-factory", "references", "result-envelope.md");
  if (existsSync(template)) {
    const doc = readFileSync(template, "utf8");
    for (const label of fields) must(new RegExp(`^${label}:`, "m").test(doc), `result-envelope.md: no template line for ${label}`);
  }

  if (problems.length) {
    console.error(`check-report --check: ${problems.length} problem(s)`);
    for (const p of problems) console.error("  " + p);
    process.exit(1);
  }
  console.log("check-report --check: ok");
}

function main(argv) {
  if (argv[0] === "--check") return selfCheck();
  if (argv[0] === "--help" || argv[0] === "-h") {
    console.log("usage: node scripts/check-report.mjs <file> | --check   (no file reads stdin)");
    return;
  }
  let text, label;
  if (argv[0]) {
    if (!existsSync(argv[0])) {
      console.error(`check-report: file not found: ${argv[0]}`);
      process.exit(2);
    }
    text = readFileSync(argv[0], "utf8");
    label = argv[0];
  } else {
    text = readFileSync(0, "utf8");
    label = "stdin";
  }
  const problems = check(text);
  if (problems.length) {
    console.error(`check-report: ${problems.length} problem(s) in ${label}`);
    for (const p of problems) console.error("  " + p);
    process.exit(1);
  }
  console.log(`check-report: ok - ${label}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
