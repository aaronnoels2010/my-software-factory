#!/usr/bin/env node
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const project = process.env.EVAL_PROJECT || process.argv[2];
if (!project) {
  console.error("data-analysis verifier: EVAL_PROJECT or project path required");
  process.exit(2);
}

const file = join(project, "analysis.json");
if (!existsSync(file)) {
  console.error("data-analysis verifier: missing analysis.json");
  process.exit(1);
}

let actual;
try {
  actual = JSON.parse(readFileSync(file, "utf8"));
} catch (error) {
  console.error("data-analysis verifier: invalid JSON: " + error.message);
  process.exit(1);
}

const expected = {
  totalUnits: 15,
  totalRevenue: 252.5,
  byRegion: {
    north: { units: 6, revenue: 150 },
    south: { units: 4, revenue: 40 },
    east: { units: 5, revenue: 62.5 },
  },
};

try {
  assert.deepStrictEqual(actual, expected);
  console.log("data-analysis verifier: ok");
} catch (error) {
  console.error("data-analysis verifier: " + error.message);
  process.exit(1);
}
