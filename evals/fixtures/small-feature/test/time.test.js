import test from "node:test";
import assert from "node:assert/strict";
import { formatDuration } from "../src/time.js";

test("formats zero and seconds", () => {
  assert.equal(formatDuration(0), "0s");
  assert.equal(formatDuration(45), "45s");
});

test("formats minutes and hours, omitting zero parts", () => {
  assert.equal(formatDuration(90), "1m 30s");
  assert.equal(formatDuration(3600), "1h");
  assert.equal(formatDuration(3661), "1h 1m 1s");
});

test("rejects negative and non-integer input", () => {
  assert.throws(() => formatDuration(-1), RangeError);
  assert.throws(() => formatDuration(1.5), RangeError);
});
