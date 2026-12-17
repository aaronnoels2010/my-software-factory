#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const project = process.env.EVAL_PROJECT || process.argv[2];
if (!project) {
  console.error("small-feature verifier: EVAL_PROJECT or project path required");
  process.exit(2);
}

const probeCode = `
import { pathToFileURL } from "node:url";
const time = await import(pathToFileURL(process.argv[1]).href);
const results = [0, 45, 90, 3600, 3661].map((value) => time.formatDuration(value));
const errors = [-1, 1.5, Infinity].map((value) => {
  try {
    time.formatDuration(value);
    return "none";
  } catch (error) {
    return error?.name || "Error";
  }
});
process.stdout.write("\\nFACTORY_VERIFIER_RESULT:" + JSON.stringify({ results, errors }) + "\\n");
`;
const probe = spawnSync(process.execPath, ["--input-type=module", "--eval", probeCode, join(project, "src", "time.js")], {
  cwd: project,
  encoding: "utf8",
  timeout: 30000,
  maxBuffer: 1024 * 1024,
});
if (probe.error || probe.signal) {
  console.error("small-feature verifier: probe infrastructure failure: " + (probe.error?.message || probe.signal));
  process.exit(2);
}
const marker = (probe.stdout || "").match(/^FACTORY_VERIFIER_RESULT:(.*)$/m);
if (!marker) {
  console.error("small-feature verifier: probe did not complete");
  process.exit(1);
}
try {
  const result = JSON.parse(marker[1]);
  assert.deepEqual(result.results, ["0s", "45s", "1m 30s", "1h", "1h 1m 1s"]);
  assert.deepEqual(result.errors, ["RangeError", "RangeError", "RangeError"]);
} catch (error) {
  console.error("small-feature verifier: " + error.message);
  process.exit(1);
}
const tests = spawnSync(process.execPath, ["--test"], { cwd: project, encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024 });
if (tests.error || tests.signal) {
  console.error("small-feature verifier: test infrastructure failure: " + (tests.error?.message || tests.signal));
  process.exit(2);
}
if (tests.status !== 0) {
  console.error(tests.stdout || "");
  console.error(tests.stderr || "");
  console.error("small-feature verifier: tests failed");
  process.exit(1);
}
console.log("small-feature verifier: ok");
