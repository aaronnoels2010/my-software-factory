#!/usr/bin/env node
// Golden routing eval for the factory skills.
//
//   node scripts/skill-eval.mjs --sheet             print prompts to run in any harness
//   node scripts/skill-eval.mjs --check             validate the golden set
//   node scripts/skill-eval.mjs --score <id> <file> score one saved reply
//   node scripts/skill-eval.mjs --score-dir <dir>   score <id>.md files for every case
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { check } from "./check-report.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const goldenPath = join(root, "evals", "routing-golden.json");
const schema = JSON.parse(readFileSync(join(root, "scripts", "report-schema.json"), "utf8"));
const outcomes = schema.fields.find((f) => f.label === "Outcome").values;

function loadGolden() {
  return JSON.parse(readFileSync(goldenPath, "utf8"));
}

function skillNames() {
  return readdirSync(join(root, "skills")).filter((d) => {
    if (d.startsWith("_") || d.startsWith(".")) return false;
    return statSync(join(root, "skills", d)).isDirectory();
  });
}

function validateGolden(golden) {
  const problems = [];
  const skills = new Set(skillNames());
  if (!Array.isArray(golden.cases) || golden.cases.length === 0) problems.push("no cases");
  const seen = new Set();
  for (const c of golden.cases || []) {
    if (!c.id) { problems.push("case without id"); continue; }
    if (seen.has(c.id)) problems.push(`${c.id}: duplicate id`);
    seen.add(c.id);
    if (!c.prompt) problems.push(`${c.id}: missing prompt`);
    if (!Array.isArray(c.expectedChain) || c.expectedChain.length === 0) problems.push(`${c.id}: missing expectedChain`);
    else for (const name of c.expectedChain) if (!skills.has(name)) problems.push(`${c.id}: unknown skill "${name}"`);
    if (!outcomes.includes(c.expectedOutcome)) problems.push(`${c.id}: expectedOutcome "${c.expectedOutcome}" is not one of ${outcomes.join(", ")}`);
  }
  return problems;
}

function fieldsOf(text) {
  const labels = schema.fields.map((f) => f.label);
  const fields = {};
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const m = line.match(/^\s*([A-Z][A-Za-z ]*):\s*(.*)$/);
    if (!m || !labels.includes(m[1]) || m[1] in fields) continue;
    fields[m[1]] = m[2].trim();
  }
  return fields;
}

function scoreCase(c, file) {
  const problems = [];
  if (!existsSync(file)) return [`missing file: ${file}`];
  const text = readFileSync(file, "utf8");
  for (const p of check(text, schema, root)) problems.push(`envelope: ${p}`);
  const fields = fieldsOf(text);
  if (fields.Outcome !== c.expectedOutcome) problems.push(`Outcome: got "${fields.Outcome ?? ""}", expected "${c.expectedOutcome}"`);
  const actualChain = (fields.Chain ?? "").split(" -> ").map((s) => s.trim()).filter(Boolean);
  if (actualChain[0] === "triaging-requests") actualChain.shift();
  if (actualChain.join(" -> ") !== c.expectedChain.join(" -> ")) {
    problems.push(`Chain: got "${actualChain.join(" -> ") || "(empty)"}", expected "${c.expectedChain.join(" -> ")}"`);
  }
  return problems;
}

function main(argv) {
  const golden = loadGolden();
  if (argv[0] === "--sheet") {
    console.log("# Factory routing eval prompts");
    console.log("");
    console.log("Run each prompt in a fresh session of the harness under test. Save the final reply with its result envelope as `<case-id>.md`.");
    console.log("Do not show this case list's expected values to the session under test.");
    console.log("");
    for (const c of golden.cases) {
      console.log(`## ${c.id}`);
      console.log("");
      console.log(c.prompt);
      console.log("");
      console.log("End your reply with a factory result envelope (see skills/orchestrating-factory/references/result-envelope.md).");
      console.log("");
    }
    return 0;
  }
  if (argv[0] === "--check") {
    const problems = validateGolden(golden);
    if (problems.length) {
      console.error(`skill-eval --check: ${problems.length} problem(s)`);
      for (const p of problems) console.error("  " + p);
      return 1;
    }
    console.log(`skill-eval --check: ok - ${golden.cases.length} case(s)`);
    return 0;
  }
  if (argv[0] === "--score" && argv[1] && argv[2]) {
    const c = golden.cases.find((x) => x.id === argv[1]);
    if (!c) { console.error(`skill-eval: unknown case "${argv[1]}"`); return 2; }
    const problems = scoreCase(c, argv[2]);
    if (problems.length) {
      console.error(`skill-eval: FAIL ${c.id} (${argv[2]})`);
      for (const p of problems) console.error("  " + p);
      return 1;
    }
    console.log(`skill-eval: pass ${c.id}`);
    return 0;
  }
  if (argv[0] === "--score-dir" && argv[1]) {
    let failed = 0;
    for (const c of golden.cases) {
      const problems = scoreCase(c, join(argv[1], `${c.id}.md`));
      if (problems.length) {
        failed++;
        console.error(`skill-eval: FAIL ${c.id}`);
        for (const p of problems) console.error("  " + p);
      } else console.log(`skill-eval: pass ${c.id}`);
    }
    console.log(`skill-eval: ${golden.cases.length - failed}/${golden.cases.length} passed`);
    return failed ? 1 : 0;
  }
  console.error("usage: node scripts/skill-eval.mjs --sheet | --check | --score <id> <file> | --score-dir <dir>");
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
