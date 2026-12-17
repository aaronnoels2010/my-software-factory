#!/usr/bin/env node
// SIZE_OK: one append-only evidence ledger and read-only route advisor plus its deterministic fixtures; split when another capture source needs its own policy.
// Local evidence ledger and route advisor. No network, no automatic routing, no config mutation.
// Usage:
//   node scripts/evidence.mjs add --kind check --text "verify passed" --target scripts/x.mjs
//   node scripts/evidence.mjs import runs/<id>/results.jsonl
//   node scripts/evidence.mjs list [--kind outcome] [--target T] [--harness H] [--model M] [--limit N] [--json]
//   node scripts/evidence.mjs rollup [--json]
//   node scripts/evidence.mjs advice [--min-samples 2] [--min-success 0.8] [--json]
//   node scripts/evidence.mjs --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { evidenceDir, withStoreLock, redactSecrets } from "./workspace-store.mjs";

export const EVIDENCE_SCHEMA_VERSION = 1;
const LEDGER_FILE = "events.jsonl";
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

export function evidencePath(env = process.env) {
  return path.join(evidenceDir(env), LEDGER_FILE);
}

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}
function flag(argv, name) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function clip(text, max) {
  const value = String(text ?? "");
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 3)) + "...";
}
function round(value, digits = 3) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function metricNumber(value) {
  if (finiteNumber(value) !== null) return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (finiteNumber(value.total) !== null) return value.total;
  const input = finiteNumber(value.input ?? value.inputTokens);
  const output = finiteNumber(value.output ?? value.outputTokens);
  if (input !== null && output !== null) return input + output;
  return null;
}
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
function redactDeep(value) {
  let redacted = 0;
  const walk = (item) => {
    if (typeof item === "string") {
      const result = redactSecrets(item);
      redacted += result.redacted;
      return result.text;
    }
    if (Array.isArray(item)) return item.map(walk);
    if (item && typeof item === "object") {
      const out = {};
      for (const [key, nested] of Object.entries(item)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
        out[key] = walk(nested);
      }
      return out;
    }
    return item;
  };
  return { value: walk(value), redacted };
}
function stringOrNull(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function stringList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === "string");
}
function validId(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(value);
}
function validKind(value) {
  return typeof value === "string" && /^[a-z][a-z0-9-]{0,39}$/i.test(value);
}

function outcomeId(record) {
  const identity = {
    runId: stringOrNull(record.runId),
    caseId: stringOrNull(record.caseId),
    signature: stringOrNull(record.signature),
    target: stringOrNull(record.target),
    harness: stringOrNull(record.harness),
    model: stringOrNull(record.model),
    ok: record.ok,
    processStatus: stringOrNull(record.processStatus),
    verifierExitCode: finiteNumber(record.verifierExitCode),
    factoryContentHash: stringOrNull(record.factoryContentHash),
    boundFactoryHash: stringOrNull(record.boundFactoryHash),
  };
  return `ev-${sha256(stableStringify(identity)).slice(0, 20)}`;
}

function normalizeOutcome(record, opts = {}) {
  const ok = typeof record.ok === "boolean" ? record.ok : null;
  if (ok === null) throw new Error("outcome evidence needs a boolean ok field");
  if (!stringOrNull(record.caseId) && !stringOrNull(record.signature) && !stringOrNull(record.target) && !stringOrNull(record.runId)) {
    throw new Error("outcome evidence needs caseId, signature, target or runId");
  }
  const raw = {
    source: stringOrNull(record.source) || opts.source || "outcome-eval",
    runId: stringOrNull(record.runId),
    caseId: stringOrNull(record.caseId),
    signature: stringOrNull(record.signature),
    target: stringOrNull(record.target),
    harness: stringOrNull(record.harness),
    harnessVersion: stringOrNull(record.harnessVersion),
    model: stringOrNull(record.model),
    ok,
    status: ok ? "passed" : "failed",
    processStatus: stringOrNull(record.processStatus),
    verifierExitCode: finiteNumber(record.verifierExitCode),
    elapsedMs: finiteNumber(record.elapsedMs),
    tokens: metricNumber(record.tokens),
    cost: metricNumber(record.cost),
    changedPaths: stringList(record.changedPaths),
    problems: stringList(record.problems),
    factoryRevision: stringOrNull(record.factoryRevision),
    factoryContentHash: stringOrNull(record.factoryContentHash),
    boundFactoryHash: stringOrNull(record.boundFactoryHash),
    selectedFactoryHashAfter: stringOrNull(record.selectedFactoryHashAfter),
  };
  const redacted = redactDeep(raw);
  const id = validId(record.id) && record.kind === "outcome" ? record.id : outcomeId(redacted.value);
  const capturedAt = typeof record.capturedAt === "string" && record.capturedAt ? record.capturedAt : new Date().toISOString();
  return {
    event: { schemaVersion: EVIDENCE_SCHEMA_VERSION, id, kind: "outcome", capturedAt, ...redacted.value },
    redacted: redacted.redacted,
  };
}

function normalizeGeneric(record, opts = {}) {
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("evidence record must be an object");
  const body = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "schemaVersion" || key === "id" || key === "capturedAt") continue;
    body[key] = value;
  }
  if (!validKind(body.kind)) throw new Error(`evidence kind must match /^[a-z][a-z0-9-]{0,39}$/i, got ${JSON.stringify(body.kind)}`);
  if (body.source === undefined && opts.source) body.source = opts.source;
  const redacted = redactDeep(body);
  const id = validId(record.id) ? record.id : `ev-${sha256(stableStringify(redacted.value)).slice(0, 20)}`;
  const capturedAt = typeof record.capturedAt === "string" && record.capturedAt ? record.capturedAt : new Date().toISOString();
  return {
    event: { schemaVersion: EVIDENCE_SCHEMA_VERSION, id, capturedAt, ...redacted.value },
    redacted: redacted.redacted,
  };
}

function normalizeRecord(record, opts = {}) {
  const kind = opts.kind || record.kind || "note";
  if (kind === "outcome") return normalizeOutcome(record, opts);
  return normalizeGeneric({ ...record, kind }, opts);
}

export function readEvidence(env = process.env) {
  const file = evidencePath(env);
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, "utf8");
  if (!text.trim()) return [];
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        throw new Error(`evidence ledger line ${index + 1} is not valid JSON: ${file}`);
      }
      if (!event || typeof event !== "object" || Array.isArray(event) || !validId(event.id) || !validKind(event.kind)) {
        throw new Error(`evidence ledger line ${index + 1} needs a valid id and kind: ${file}`);
      }
      return event;
    });
}

export function appendEvidence(records, opts = {}) {
  const env = opts.env || process.env;
  const file = evidencePath(env);
  const normalized = records.map((record) => normalizeRecord(record, opts));
  return withStoreLock(
    file,
    () => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const existing = readEvidence(env);
      const seen = new Set(existing.map((event) => event.id));
      const lines = [];
      const ids = [];
      let skipped = 0;
      let redacted = 0;
      for (const item of normalized) {
        if (seen.has(item.event.id)) {
          skipped++;
          continue;
        }
        seen.add(item.event.id);
        redacted += item.redacted;
        ids.push(item.event.id);
        lines.push(JSON.stringify(item.event));
      }
      if (lines.length) fs.appendFileSync(file, lines.join("\n") + "\n", "utf8");
      return { added: lines.length, skipped, ids, redacted, path: file };
    },
    { env }
  );
}

export function recordEvidence(record, opts = {}) {
  const result = appendEvidence([record], opts);
  return { ...result, id: result.ids[0] || null };
}

function collectImportFiles(source) {
  const resolved = path.resolve(source);
  if (!fs.existsSync(resolved)) throw new Error(`evidence source does not exist: ${resolved}`);
  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    if (stat.size > MAX_IMPORT_BYTES) throw new Error(`evidence source is larger than ${MAX_IMPORT_BYTES} bytes: ${resolved}`);
    return [resolved];
  }
  if (!stat.isDirectory()) throw new Error(`evidence source must be a file or directory: ${resolved}`);
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 4 || found.length >= 100) return;
    for (const name of fs.readdirSync(dir).sort()) {
      if (name === "node_modules" || name === ".git") continue;
      const full = path.join(dir, name);
      const lst = fs.lstatSync(full);
      if (lst.isSymbolicLink()) continue;
      if (lst.isDirectory()) walk(full, depth + 1);
      else if (lst.isFile() && name === "results.jsonl") found.push(full);
    }
  };
  walk(resolved, 0);
  if (!found.length) throw new Error(`no results.jsonl found under ${resolved}`);
  return found;
}

function parseImportFile(file) {
  const stat = fs.statSync(file);
  if (stat.size > MAX_IMPORT_BYTES) throw new Error(`evidence source is larger than ${MAX_IMPORT_BYTES} bytes: ${file}`);
  const text = fs.readFileSync(file, "utf8");
  if (!text.trim()) return [];
  if (file.endsWith(".json")) {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.records)) return parsed.records;
    return [parsed];
  }
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error(`${file}: line ${index + 1} is not valid JSON`);
      }
    });
}

export function importEvidence(source, opts = {}) {
  const files = collectImportFiles(source);
  const kind = opts.kind || "auto";
  if (kind !== "auto" && kind !== "outcome" && !validKind(kind)) throw new Error(`invalid evidence kind: ${kind}`);
  const records = [];
  for (const file of files) {
    for (const record of parseImportFile(file)) {
      if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error(`${file}: every evidence record must be an object`);
      let normalizedKind;
      if (kind !== "auto") normalizedKind = kind;
      else if (record.kind === "outcome" || (record.kind === undefined && typeof record.ok === "boolean" && (record.caseId || record.signature || record.target || record.runId))) {
        normalizedKind = "outcome";
      } else normalizedKind = record.kind || "note";
      records.push({ ...record, kind: normalizedKind });
    }
  }
  if (records.length > 10000) throw new Error(`refusing to import ${records.length} evidence records in one batch (max 10000)`);
  if (!records.length) return { added: 0, skipped: 0, ids: [], redacted: 0, files, path: evidencePath(opts.env || process.env), records: 0 };
  const result = appendEvidence(records, { ...opts, kind: undefined });
  return { ...result, files, records: records.length };
}

export function listEvidence(opts = {}) {
  const env = opts.env || process.env;
  const limit = Math.min(Math.max(Number(opts.limit) || 50, 1), 500);
  const events = readEvidence(env);
  const filtered = events.filter((event) => {
    if (opts.kind && event.kind !== opts.kind) return false;
    if (opts.target && event.target !== opts.target) return false;
    if (opts.harness && event.harness !== opts.harness) return false;
    if (opts.model && event.model !== opts.model) return false;
    return true;
  });
  filtered.sort((a, b) => String(b.capturedAt || "").localeCompare(String(a.capturedAt || "")));
  return { total: filtered.length, returned: Math.min(filtered.length, limit), events: filtered.slice(0, limit) };
}

function emptyBucket() {
  return { samples: 0, passed: 0, failed: 0, elapsed: [], tokens: [], cost: [], lastAt: null };
}

function summarizeBucket(route, target, harness, model, bucket) {
  const sum = (values) => values.reduce((total, value) => total + value, 0);
  const avg = (values, digits) => (values.length ? round(sum(values) / values.length, digits) : null);
  return {
    route,
    target: target || null,
    harness: harness || "unknown",
    model: model || "unknown",
    samples: bucket.samples,
    passed: bucket.passed,
    failed: bucket.failed,
    successRate: bucket.samples ? round(bucket.passed / bucket.samples, 3) : null,
    elapsedMs: { known: bucket.elapsed.length, avg: avg(bucket.elapsed, 1) },
    tokens: { known: bucket.tokens.length, total: bucket.tokens.length ? sum(bucket.tokens) : null, avg: avg(bucket.tokens, 1) },
    cost: { known: bucket.cost.length, total: bucket.cost.length ? round(sum(bucket.cost), 6) : null, avg: avg(bucket.cost, 6) },
    lastCapturedAt: bucket.lastAt,
  };
}

export function computeRollup(events) {
  const outcomes = events.filter((event) => event.kind === "outcome");
  const buckets = new Map();
  for (const event of outcomes) {
    const route = event.signature || event.caseId || event.target || event.runId || "unclassified";
    const harness = event.harness || "unknown";
    const model = event.model || "unknown";
    const key = `${route}\u0000${harness}\u0000${model}`;
    if (!buckets.has(key)) buckets.set(key, { route, target: event.target || null, harness, model, bucket: emptyBucket() });
    const entry = buckets.get(key);
    entry.bucket.samples++;
    if (event.ok) entry.bucket.passed++;
    else entry.bucket.failed++;
    if (finiteNumber(event.elapsedMs) !== null) entry.bucket.elapsed.push(event.elapsedMs);
    if (finiteNumber(event.tokens) !== null) entry.bucket.tokens.push(event.tokens);
    if (finiteNumber(event.cost) !== null) entry.bucket.cost.push(event.cost);
    if (!entry.bucket.lastAt || String(event.capturedAt || "") > entry.bucket.lastAt) entry.bucket.lastAt = event.capturedAt || null;
  }
  const variants = [...buckets.values()]
    .map((entry) => summarizeBucket(entry.route, entry.target, entry.harness, entry.model, entry.bucket))
    .sort((a, b) => a.route.localeCompare(b.route) || a.harness.localeCompare(b.harness) || a.model.localeCompare(b.model));
  const passed = outcomes.filter((event) => event.ok).length;
  let lastCapturedAt = "";
  for (const event of events) {
    const value = typeof event.capturedAt === "string" ? event.capturedAt : "";
    if (value > lastCapturedAt) lastCapturedAt = value;
  }
  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    total: events.length,
    outcomes: outcomes.length,
    passed,
    failed: outcomes.length - passed,
    successRate: outcomes.length ? round(passed / outcomes.length, 3) : null,
    otherKinds: events.length - outcomes.length,
    lastCapturedAt: lastCapturedAt || null,
    unknownTokenSamples: outcomes.filter((event) => finiteNumber(event.tokens) === null).length,
    unknownCostSamples: outcomes.filter((event) => finiteNumber(event.cost) === null).length,
    variants,
  };
}

function validateAdviceOptions(opts = {}) {
  const minSamples = opts.minSamples === undefined ? 2 : Number(opts.minSamples);
  const minSuccessRate = opts.minSuccessRate === undefined ? 0.8 : Number(opts.minSuccessRate);
  if (!Number.isInteger(minSamples) || minSamples < 1) throw new Error("minSamples must be a positive integer");
  if (!Number.isFinite(minSuccessRate) || minSuccessRate < 0 || minSuccessRate > 1) throw new Error("minSuccessRate must be between 0 and 1");
  return { minSamples, minSuccessRate };
}

export function adviseRoutes(events, opts = {}) {
  const { minSamples, minSuccessRate } = validateAdviceOptions(opts);
  const rollup = computeRollup(events);
  const routes = new Map();
  for (const variant of rollup.variants) {
    if (!routes.has(variant.route)) routes.set(variant.route, []);
    routes.get(variant.route).push(variant);
  }
  const advice = [];
  for (const [route, all] of [...routes.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const qualified = all.filter((variant) => variant.samples >= minSamples);
    const base = {
      route,
      target: all.find((variant) => variant.target)?.target || null,
      options: { minSamples, minSuccessRate, qualified: qualified.length, eligible: 0 },
      variants: all,
    };
    if (!qualified.length) {
      advice.push({
        ...base,
        status: "insufficient-evidence",
        recommendation: null,
        reason: `no variant has at least ${minSamples} outcome samples`,
      });
      continue;
    }
    const eligible = qualified.filter((variant) => variant.passed / variant.samples >= minSuccessRate);
    base.options.eligible = eligible.length;
    if (!eligible.length) {
      advice.push({
        ...base,
        status: "no-eligible-variant",
        recommendation: null,
        reason: `no variant with at least ${minSamples} samples reaches a ${minSuccessRate} success rate`,
      });
      continue;
    }
    const costed = eligible.filter((variant) => variant.cost.avg !== null);
    let pool = costed;
    let reason = "lowest known average cost among variants meeting the success threshold";
    if (!pool.length) {
      const timed = eligible.filter((variant) => variant.elapsedMs.avg !== null);
      pool = timed.length ? timed : eligible;
      reason = timed.length
        ? "lowest known average latency (no eligible variant has known cost)"
        : "no eligible variant has known cost or latency; lexical tie-break";
    }
    const ranked = [...pool].sort((a, b) => {
      if (costed.length && a.cost.avg !== b.cost.avg) return a.cost.avg - b.cost.avg;
      const aLatency = a.elapsedMs.avg === null ? Number.POSITIVE_INFINITY : a.elapsedMs.avg;
      const bLatency = b.elapsedMs.avg === null ? Number.POSITIVE_INFINITY : b.elapsedMs.avg;
      if (aLatency !== bLatency) return aLatency - bLatency;
      return a.harness.localeCompare(b.harness) || a.model.localeCompare(b.model);
    });
    const picked = ranked[0];
    advice.push({
      ...base,
      status: "recommend",
      recommendation: {
        harness: picked.harness,
        model: picked.model,
        samples: picked.samples,
        successRate: picked.successRate,
        avgCostUsd: picked.cost.avg,
        avgTokens: picked.tokens.avg,
        avgElapsedMs: picked.elapsedMs.avg,
        known: { costSamples: picked.cost.known, tokenSamples: picked.tokens.known, latencySamples: picked.elapsedMs.known },
      },
      reason,
    });
  }
  return { rollup, advice, options: { minSamples, minSuccessRate } };
}

export function adviceFromLedger(opts = {}) {
  const env = opts.env || process.env;
  const events = readEvidence(env);
  const result = adviseRoutes(events, opts);
  return {
    generatedAt: new Date().toISOString(),
    ledger: evidencePath(env),
    minSamples: result.options.minSamples,
    minSuccessRate: result.options.minSuccessRate,
    applied: false,
    configMutation: false,
    note: "Advice only: unknown metrics stay unknown and this tool never changes routing or configuration.",
    ...result,
  };
}

export function ledgerStatus(env = process.env) {
  const file = evidencePath(env);
  if (!fs.existsSync(file)) return { present: false, path: file, total: 0, outcomes: 0, lastCapturedAt: null };
  try {
    const events = readEvidence(env);
    return {
      present: true,
      valid: true,
      path: file,
      total: events.length,
      outcomes: events.filter((event) => event.kind === "outcome").length,
      lastCapturedAt: computeRollup(events).lastCapturedAt,
    };
  } catch (error) {
    return { present: true, valid: false, path: file, total: 0, outcomes: 0, lastCapturedAt: null, error: error.message };
  }
}

function formatAdvice(result) {
  const lines = [
    `Evidence route advice (${result.rollup.outcomes} outcomes from ${result.rollup.total} records; evidence only, no config changed)`,
    `Thresholds: min samples ${result.minSamples}, min success ${result.minSuccessRate}`,
  ];
  if (!result.advice.length) {
    lines.push("No outcome evidence yet. Import outcome results.jsonl or add evidence first.");
    return lines.join("\n");
  }
  for (const item of result.advice) {
    if (item.status !== "recommend") {
      lines.push(`- ${item.route}: ${item.status} - ${item.reason}`);
      continue;
    }
    const r = item.recommendation;
    lines.push(
      `- ${item.route}: recommend ${r.harness}/${r.model} - success ${Math.round(r.successRate * 100)}% (${r.samples}), avg cost ${r.avgCostUsd === null ? "unknown" : `$${r.avgCostUsd}`}, avg elapsed ${r.avgElapsedMs === null ? "unknown" : `${r.avgElapsedMs}ms`}; ${item.reason}`
    );
  }
  lines.push(result.note);
  return lines.join("\n");
}

function formatRollup(rollup) {
  const lines = [
    `Evidence rollup: ${rollup.total} records, ${rollup.outcomes} outcomes, success ${rollup.successRate === null ? "unknown" : `${Math.round(rollup.successRate * 100)}%`}`,
    `Unknown metrics: ${rollup.unknownTokenSamples} token, ${rollup.unknownCostSamples} cost`,
  ];
  for (const variant of rollup.variants) {
    lines.push(
      `- ${variant.route} | ${variant.harness}/${variant.model}: ${variant.passed}/${variant.samples} passed, avg cost ${variant.cost.avg === null ? "unknown" : variant.cost.avg}, avg tokens ${variant.tokens.avg === null ? "unknown" : variant.tokens.avg}, avg elapsed ${variant.elapsedMs.avg === null ? "unknown" : `${variant.elapsedMs.avg}ms`}`
    );
  }
  return lines.join("\n");
}

function formatEvent(event) {
  if (event.kind === "outcome") {
    return `- [${event.id}] ${event.capturedAt} outcome ${event.ok ? "PASS" : "FAIL"} ${event.signature || event.caseId || event.target || event.runId} ${event.harness || "unknown"}/${event.model || "unknown"}`;
  }
  const summary = event.text || event.summary || event.note || event.data ? String(event.text || event.summary || event.note || JSON.stringify(event.data)).replace(/\s+/g, " ") : "";
  return `- [${event.id}] ${event.capturedAt} ${event.kind} ${event.target || ""}${summary ? ` - ${clip(summary, 100)}` : ""}`;
}

function parseOptionalNumber(value, name) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`${name} must be a number`);
  return number;
}

function handleAdd(argv) {
  const kind = flag(argv, "--kind");
  const file = flag(argv, "--file");
  let record = {};
  if (file) {
    const resolved = path.resolve(file);
    if (!fs.existsSync(resolved)) throw new Error(`evidence file does not exist: ${resolved}`);
    const raw = fs.readFileSync(resolved, "utf8");
    if (resolved.endsWith(".json")) {
      record = JSON.parse(raw);
      if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("evidence JSON file must hold an object");
    } else record.text = raw;
  }
  if (has(argv, "--text")) record.text = argv[argv.indexOf("--text") + 1] || "";
  if (flag(argv, "--target")) record.target = flag(argv, "--target");
  if (flag(argv, "--harness")) record.harness = flag(argv, "--harness");
  if (flag(argv, "--model")) record.model = flag(argv, "--model");
  if (flag(argv, "--run-id")) record.runId = flag(argv, "--run-id");
  if (flag(argv, "--case-id")) record.caseId = flag(argv, "--case-id");
  if (flag(argv, "--signature")) record.signature = flag(argv, "--signature");
  if (flag(argv, "--source")) record.source = flag(argv, "--source");
  if (has(argv, "--ok")) record.ok = true;
  if (has(argv, "--fail")) record.ok = false;
  for (const [name, key] of [["--tokens", "tokens"], ["--cost", "cost"], ["--elapsed-ms", "elapsedMs"], ["--verifier-exit", "verifierExitCode"]]) {
    const value = parseOptionalNumber(flag(argv, name), name);
    if (value !== undefined) record[key] = value;
  }
  if (kind) record.kind = kind;
  return recordEvidence(record);
}

function runCheck() {
  const problems = [];
  const check = (label, condition, extra = "") => {
    if (!condition) {
      problems.push(label);
      console.error(`evidence --check: FAIL ${label} ${extra}`);
    }
  };
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-evidence-check-"));
  const env = { ...process.env, FACTORY_EVIDENCE_DIR: path.join(temp, "evidence") };
  try {
    const secret = ["api", "key"].join("_") + "=supersecret123";
    const records = [
      { runId: "run-c1", caseId: "case-a", signature: "outcome:a", target: "skill:a", harness: "cheap", model: "tiny", ok: true, verifierExitCode: 0, elapsedMs: 1000, tokens: 10, cost: 0.001 },
      { runId: "run-c2", caseId: "case-a", signature: "outcome:a", target: "skill:a", harness: "cheap", model: "tiny", ok: true, verifierExitCode: 0, elapsedMs: 1100, tokens: 12, cost: 0.001 },
      { runId: "run-c3", caseId: "case-a", signature: "outcome:a", target: "skill:a", harness: "cheap", model: "tiny", ok: false, verifierExitCode: 1, elapsedMs: 1200, tokens: 14, cost: 0.001, problems: ["failed check with " + secret] },
      { runId: "run-r1", caseId: "case-a", signature: "outcome:a", target: "skill:a", harness: "reliable", model: "good", ok: true, verifierExitCode: 0, elapsedMs: 500, tokens: 100, cost: 0.02 },
      { runId: "run-r2", caseId: "case-a", signature: "outcome:a", target: "skill:a", harness: "reliable", model: "good", ok: true, verifierExitCode: 0, elapsedMs: 520, tokens: 110, cost: 0.02 },
      { runId: "run-r3", caseId: "case-a", signature: "outcome:a", target: "skill:a", harness: "reliable", model: "good", ok: true, verifierExitCode: 0, elapsedMs: 540, tokens: 120, cost: 0.02 },
      { runId: "run-u1", caseId: "case-a", signature: "outcome:a", target: "skill:a", harness: "unknown-cost", model: "mystery", ok: true, verifierExitCode: 0, elapsedMs: 50, tokens: null, cost: null },
      { runId: "run-u2", caseId: "case-a", signature: "outcome:a", target: "skill:a", harness: "unknown-cost", model: "mystery", ok: true, verifierExitCode: 0, elapsedMs: 60, tokens: null, cost: null },
    ];
    const imported = path.join(temp, "results.jsonl");
    fs.writeFileSync(imported, records.map((record) => JSON.stringify(record)).join("\n") + "\n");
    const first = importEvidence(imported, { env });
    check("import adds outcome records", first.added === 8 && first.skipped === 0 && first.records === 8, JSON.stringify(first));
    check("import counts redactions only for added records", first.redacted === 1, JSON.stringify(first));
    const beforeDuplicate = fs.readFileSync(evidencePath(env), "utf8");
    const second = importEvidence(imported, { env });
    check("re-import is idempotent", second.added === 0 && second.skipped === 8, JSON.stringify(second));
    check("duplicate import reports no new redactions", second.redacted === 0, JSON.stringify(second));
    check("re-import does not rewrite the ledger", fs.readFileSync(evidencePath(env), "utf8") === beforeDuplicate, "ledger changed on duplicate import");

    const captured = recordEvidence(
      { kind: "check", text: `verify failed with ${secret}`, target: "scripts/check.mjs", ok: false, source: "unit" },
      { env }
    );
    const ledgerText = fs.readFileSync(evidencePath(env), "utf8");
    check("other evidence appends", captured.added === 1 && readEvidence(env).length === 9, JSON.stringify(captured));
    check("secrets are redacted before storage", captured.redacted === 1 && !ledgerText.includes("supersecret123") && ledgerText.includes("[REDACTED:credential]"), ledgerText.slice(-300));
    check("append keeps the existing ledger prefix", ledgerText.startsWith(beforeDuplicate), "ledger prefix rewrite detected");

    const configPaths = [
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "tiers.json"),
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "skills", "triaging-requests", "references", "route-table.md"),
    ];
    const configBefore = configPaths.map((file) => fs.readFileSync(file));
    const authoritative = adviceFromLedger({ env });
    const route = authoritative.advice[0];
    check("advisor requires enough samples and success", route && route.status === "recommend" && route.recommendation.harness === "reliable" && route.recommendation.model === "good", JSON.stringify(route));
    check("advisor ignores cheap failing variant and unknown cost", route.recommendation.harness !== "cheap" && route.recommendation.harness !== "unknown-cost" && route.recommendation.avgCostUsd === 0.02, JSON.stringify(route));
    check("advisor is non-mutating by contract", authoritative.applied === false && authoritative.configMutation === false && authoritative.note.includes("never changes"), JSON.stringify(authoritative));
    check("unknown metrics stay null", authoritative.rollup.unknownCostSamples === 2 && authoritative.rollup.unknownTokenSamples === 2, JSON.stringify(authoritative.rollup));
    const mystery = authoritative.rollup.variants.find((variant) => variant.harness === "unknown-cost");
    check("unknown cost is not counted as zero", mystery.cost.known === 0 && mystery.cost.avg === null && mystery.tokens.known === 0, JSON.stringify(mystery));

    const low = adviceFromLedger({ env, minSamples: 5 });
    check("minSamples reports insufficient evidence", low.advice[0].status === "insufficient-evidence" && low.advice[0].recommendation === null, JSON.stringify(low.advice[0]));
    const strict = adviceFromLedger({ env, minSamples: 2, minSuccessRate: 1 });
    check("success threshold is enforced", strict.advice[0].recommendation.harness === "reliable", JSON.stringify(strict.advice[0]));
    const metricsUnknown = adviseRoutes(
      ["alpha", "zeta"].flatMap((harness) => [1, 2].map((sample) => ({
        id: `ev-${harness}-${sample}`,
        kind: "outcome",
        capturedAt: `2026-12-17T00:00:0${sample}Z`,
        runId: `${harness}-${sample}`,
        caseId: "tie",
        signature: "outcome:tie",
        harness,
        model: "same",
        ok: true,
        tokens: null,
        cost: null,
        elapsedMs: null,
      })))
    );
    const tie = metricsUnknown.advice[0];
    check(
      "unknown cost and latency fall back to lexical tie-break",
      tie?.status === "recommend" && tie.recommendation.harness === "alpha" && tie.recommendation.avgCostUsd === null && tie.recommendation.avgElapsedMs === null && tie.reason.includes("lexical tie-break"),
      JSON.stringify(tie)
    );

    const filtered = listEvidence({ env, kind: "outcome", harness: "reliable", limit: 2 });
    check("list filters outcomes", filtered.total === 3 && filtered.returned === 2 && filtered.events.every((event) => event.harness === "reliable"), JSON.stringify(filtered));
    const status = ledgerStatus(env);
    check("ledger status summarizes records", status.present && status.total === 9 && status.outcomes === 8 && typeof status.lastCapturedAt === "string", JSON.stringify(status));

    const cli = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "advice", "--json"], { encoding: "utf8", env });
    let parsed = null;
    try {
      parsed = JSON.parse(cli.stdout);
    } catch {
      // checked below
    }
    check("CLI advice returns JSON", cli.status === 0 && parsed && parsed.applied === false && parsed.advice[0].recommendation.harness === "reliable", `${cli.status} ${cli.stdout} ${cli.stderr}`);

    const addFile = path.join(temp, "add-record.json");
    const addKind = (record, ...args) => {
      fs.writeFileSync(addFile, JSON.stringify(record));
      const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "add", "--file", addFile, ...args], { encoding: "utf8", env });
      if (run.status !== 0) return `exit ${run.status}: ${run.stderr}`;
      const { id } = JSON.parse(run.stdout);
      return readEvidence(env).find((event) => event.id === id)?.kind;
    };
    const fromFile = addKind({ kind: "outcome", ok: true, caseId: "add-file" });
    check("CLI add keeps the kind of a JSON file", fromFile === "outcome", String(fromFile));
    const overridden = addKind({ kind: "note", text: "override" }, "--kind", "check");
    check("CLI add --kind overrides the file", overridden === "check", String(overridden));
    addKind({ id: "ev-add-keeps-id", ok: true, caseId: "add-id" }, "--kind", "outcome");
    check("CLI add --kind outcome keeps a supplied id", readEvidence(env).some((event) => event.id === "ev-add-keeps-id"));
    const defaulted = addKind({ text: "no kind" });
    check("CLI add defaults to note", defaulted === "note", String(defaulted));

    const configAfter = configPaths.map((file) => fs.readFileSync(file));
    check(
      "advisor leaves tiers and route table unchanged",
      configBefore.every((buffer, index) => buffer.equals(configAfter[index])),
      "routing config changed"
    );
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
    console.error("evidence --check: FAIL exception", error);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) return 1;
  console.log("evidence --check: ok - idempotent import, append-only redaction, unknown metrics, rollup and non-mutating route advice pass");
  return 0;
}

function printUsage() {
  console.log("usage: node scripts/evidence.mjs add|import|list|rollup|advice [options] | --check");
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  const command = argv[0];
  if (!command || command === "--help" || command === "-h") {
    printUsage();
    return 0;
  }
  if (command === "add") {
    const result = handleAdd(argv.slice(1));
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  if (command === "import") {
    const source = argv[1];
    if (!source || source.startsWith("--")) throw new Error("import needs a results.jsonl file or run directory");
    const result = importEvidence(source, { env: process.env, kind: flag(argv, "--kind") || "auto", source: flag(argv, "--source") });
    if (has(argv, "--json")) console.log(JSON.stringify(result, null, 2));
    else console.log(`evidence import: added ${result.added}, skipped ${result.skipped}, redacted ${result.redacted} from ${result.files.length} file(s)`);
    return 0;
  }
  if (command === "list") {
    const result = listEvidence({
      env: process.env,
      kind: flag(argv, "--kind"),
      target: flag(argv, "--target"),
      harness: flag(argv, "--harness"),
      model: flag(argv, "--model"),
      limit: parseOptionalNumber(flag(argv, "--limit"), "--limit"),
    });
    if (has(argv, "--json")) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`Evidence: ${result.total} matching record(s), showing ${result.returned}`);
      for (const event of result.events) console.log(formatEvent(event));
    }
    return 0;
  }
  if (command === "rollup") {
    const rollup = computeRollup(readEvidence(process.env));
    console.log(has(argv, "--json") ? JSON.stringify(rollup, null, 2) : formatRollup(rollup));
    return 0;
  }
  if (command === "advice") {
    const result = adviceFromLedger({
      env: process.env,
      minSamples: parseOptionalNumber(flag(argv, "--min-samples"), "--min-samples"),
      minSuccessRate: parseOptionalNumber(flag(argv, "--min-success"), "--min-success"),
    });
    console.log(has(argv, "--json") ? JSON.stringify(result, null, 2) : formatAdvice(result));
    return 0;
  }
  throw new Error(`unknown evidence command: ${command}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`evidence: ${error.message}`);
    process.exitCode = 1;
  }
}
