#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const project = process.env.EVAL_PROJECT || process.argv[2];
if (!project) {
  console.error("node-bug-fix verifier: EVAL_PROJECT or project path required");
  process.exit(2);
}

const probeCode = `
import { pathToFileURL } from "node:url";
const cart = await import(pathToFileURL(process.argv[1]).href);
const items = [{ priceCents: 250, quantity: 2 }, { priceCents: 100, quantity: 1 }];
const total = cart.totalCents(items);
const formatted = cart.formatTotal([{ priceCents: 250, quantity: 2 }]);
process.stdout.write("\\nFACTORY_VERIFIER_RESULT:" + JSON.stringify({ total, formatted }) + "\\n");
`;
const probe = spawnSync(process.execPath, ["--input-type=module", "--eval", probeCode, join(project, "src", "cart.js")], {
  cwd: project,
  encoding: "utf8",
  timeout: 30000,
  maxBuffer: 1024 * 1024,
});
if (probe.error || probe.signal) {
  console.error("node-bug-fix verifier: probe infrastructure failure: " + (probe.error?.message || probe.signal));
  process.exit(2);
}
const marker = (probe.stdout || "").match(/^FACTORY_VERIFIER_RESULT:(.*)$/m);
if (!marker) {
  console.error("node-bug-fix verifier: probe did not complete");
  process.exit(1);
}
try {
  const result = JSON.parse(marker[1]);
  assert.equal(result.total, 600);
  assert.equal(result.formatted, "$5.00");
} catch (error) {
  console.error("node-bug-fix verifier: " + error.message);
  process.exit(1);
}
const tests = spawnSync(process.execPath, ["--test"], { cwd: project, encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024 });
if (tests.error || tests.signal) {
  console.error("node-bug-fix verifier: test infrastructure failure: " + (tests.error?.message || tests.signal));
  process.exit(2);
}
if (tests.status !== 0) {
  console.error(tests.stdout || "");
  console.error(tests.stderr || "");
  console.error("node-bug-fix verifier: tests failed");
  process.exit(1);
}
console.log("node-bug-fix verifier: ok");
