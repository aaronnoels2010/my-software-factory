// File-backed store for persistent memory and stored context.
// No dependencies, no network. Shared by the CLIs and the knowledge MCP server.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

export const MEMORY_KINDS = ["fact", "preference", "decision", "learning", "note"];
export const MEMORY_SCOPES = ["global", "project"];
const STOP_WORDS = new Set(
  "a an and are as at be by do does did for from has have had how in is it its of on or that the this to was were what when where which who why with".split(" ")
);
const MAX_MEMORY_CHARS = 4000;
const MAX_CONTEXT_BYTES = 5 * 1024 * 1024;

export function factoryHome(env = process.env) {
  return env.FACTORY_HOME ? path.resolve(env.FACTORY_HOME) : path.join(os.homedir(), ".factory");
}
export function memoryDir(env = process.env) {
  return env.FACTORY_MEMORY_DIR ? path.resolve(env.FACTORY_MEMORY_DIR) : path.join(factoryHome(env), "memory");
}
export function contextDir(env = process.env) {
  return env.FACTORY_CONTEXT_DIR ? path.resolve(env.FACTORY_CONTEXT_DIR) : path.join(factoryHome(env), "context");
}

function tokenize(text) {
  return [...new Set(String(text).toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !STOP_WORDS.has(t)))];
}
function occurrences(haystack, term) {
  let count = 0;
  let index = 0;
  for (;;) {
    index = haystack.indexOf(term, index);
    if (index === -1) return count;
    count++;
    index += term.length;
  }
}
function clip(text, max) {
  return text.length <= max ? text : text.slice(0, Math.max(0, max - 3)) + "...";
}

// ------------------------------------------------------------------ memory --

function memoryPath(env) {
  return path.join(memoryDir(env), "memory.jsonl");
}
function readMemoryFile(env) {
  const file = memoryPath(env);
  if (!fs.existsSync(file)) return [];
  const entries = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      if (entry && typeof entry.id === "string" && typeof entry.text === "string") entries.push(entry);
    } catch {
      // Skip a corrupt line; the rest of the store stays readable.
    }
  }
  return entries;
}
export function memoryId(scope, text, project) {
  const key = `${scope}\u0000${scope === "project" ? project : ""}\u0000${text.toLowerCase().replace(/\s+/g, " ").trim()}`;
  return "m-" + crypto.createHash("sha256").update(key).digest("hex").slice(0, 12);
}

export function remember(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new Error('"text" must be a non-empty string');
  if (text.length > MAX_MEMORY_CHARS) throw new Error(`"text" is ${text.length} chars, max ${MAX_MEMORY_CHARS}`);
  const kind = input.kind || "note";
  if (!MEMORY_KINDS.includes(kind)) throw new Error(`"kind" must be one of ${MEMORY_KINDS.join(", ")}`);
  const scope = input.scope || "global";
  if (!MEMORY_SCOPES.includes(scope)) throw new Error(`"scope" must be one of ${MEMORY_SCOPES.join(", ")}`);
  const project = path.resolve(opts.project || input.project || process.cwd());
  const tags = (Array.isArray(input.tags) ? input.tags : String(input.tags || "").split(","))
    .map((t) => String(t).trim().toLowerCase())
    .filter(Boolean);
  const id = memoryId(scope, text, project);
  const existing = readMemoryFile(env).find((e) => e.id === id);
  if (existing) return { ...existing, duplicate: true };
  const entry = {
    id,
    createdAt: new Date().toISOString(),
    kind,
    scope,
    ...(scope === "project" ? { project } : {}),
    text,
    tags: [...new Set(tags)],
    source: input.source || "agent",
  };
  fs.mkdirSync(memoryDir(env), { recursive: true });
  fs.appendFileSync(memoryPath(env), JSON.stringify(entry) + "\n");
  return { ...entry, duplicate: false };
}

export function recall(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const scope = input.scope || "all";
  if (!["all", ...MEMORY_SCOPES].includes(scope)) throw new Error('"scope" must be one of all, global, project');
  const kind = input.kind;
  if (kind !== undefined && !MEMORY_KINDS.includes(kind)) throw new Error(`"kind" must be one of ${MEMORY_KINDS.join(", ")}`);
  const limit = input.limit === undefined ? 5 : input.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('"limit" must be an integer from 1 to 20');
  const query = typeof input.query === "string" ? input.query.trim() : "";
  const project = path.resolve(opts.project || input.project || process.cwd());
  const terms = tokenize(query);
  const candidates = readMemoryFile(env).filter((entry) => {
    if (kind && entry.kind !== kind) return false;
    if (scope === "global") return entry.scope === "global";
    if (scope === "project") return entry.scope === "project" && entry.project === project;
    return entry.scope === "global" || entry.project === project;
  });
  const scored = candidates
    .map((entry) => {
      if (terms.length === 0) return { entry, score: 1 };
      const haystack = `${entry.text} ${entry.kind} ${(entry.tags || []).join(" ")}`.toLowerCase();
      const matched = terms.filter((t) => haystack.includes(t));
      if (matched.length === 0) return null;
      const score = matched.length * 10 + terms.reduce((sum, t) => sum + occurrences(haystack, t), 0);
      return { entry, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || String(b.entry.createdAt).localeCompare(String(a.entry.createdAt)));
  return {
    total: scored.length,
    count: Math.min(limit, scored.length),
    results: scored.slice(0, limit).map(({ entry }) => ({
      id: entry.id,
      kind: entry.kind,
      scope: entry.scope,
      ...(entry.project ? { project: entry.project } : {}),
      createdAt: entry.createdAt,
      text: entry.text,
      tags: entry.tags || [],
    })),
  };
}

// ----------------------------------------------------------------- context --

function contextPath(env, id) {
  if (!/^[A-Za-z0-9._-]+$/.test(String(id || ""))) throw new Error('"id" must contain only letters, digits, dot, dash or underscore');
  return path.join(contextDir(env), `${id}.json`);
}
export function summarizeContext(text, maxChars = 1200) {
  const lines = text.split(/\r?\n/);
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  const pick = (list, n) => {
    const seen = new Set();
    const out = [];
    for (const line of list) {
      const clipped = clip(line, 200);
      if (seen.has(clipped)) continue;
      seen.add(clipped);
      out.push(clipped);
      if (out.length >= n) break;
    }
    return out;
  };
  const headings = pick(lines.filter((l) => /^\s{0,3}#{1,6}\s+\S/.test(l)), 8);
  const signals = pick(lines.filter((l) => /\b(error|failed|failure|exception|warning|denied|passed|summary|total)\b/i.test(l)), 5);
  const first = pick(nonEmpty, 4);
  const last = pick([...nonEmpty].reverse(), 3).reverse();
  const parts = [];
  if (first.length) parts.push("first lines:\n" + first.map((l) => "  " + l).join("\n"));
  if (headings.length) parts.push("headings:\n" + headings.map((l) => "  " + l).join("\n"));
  if (signals.length) parts.push("signal lines:\n" + signals.map((l) => "  " + l).join("\n"));
  if (last.length) parts.push("last lines:\n" + last.map((l) => "  " + l).join("\n"));
  return clip(parts.join("\n"), maxChars);
}

export function addContext(text, opts = {}) {
  const env = opts.env || process.env;
  if (typeof text !== "string" || text.trim().length === 0) throw new Error("context text is empty");
  const bytes = Buffer.byteLength(text);
  if (bytes > MAX_CONTEXT_BYTES) throw new Error(`context is ${bytes} bytes, max ${MAX_CONTEXT_BYTES}`);
  const id = "c-" + Date.now().toString(36) + "-" + crypto.randomBytes(3).toString("hex");
  const lines = text.split(/\r?\n/).length;
  const entry = {
    id,
    label: typeof opts.label === "string" ? opts.label.trim() : "",
    createdAt: new Date().toISOString(),
    bytes,
    lines,
    text,
  };
  fs.mkdirSync(contextDir(env), { recursive: true });
  fs.writeFileSync(contextPath(env, id), JSON.stringify(entry));
  return {
    id,
    label: entry.label,
    createdAt: entry.createdAt,
    bytes,
    lines,
    preview: summarizeContext(text, opts.maxChars || 1200),
    hint: `Search with context_search(id="${id}", query) or context.mjs search <query> --id ${id}; read slices with context.mjs show ${id}.`,
  };
}

function loadContext(env, id) {
  const file = contextPath(env, id);
  if (!fs.existsSync(file)) throw new Error(`context not found: ${id}`);
  const entry = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!entry || typeof entry.text !== "string") throw new Error(`context is corrupt: ${id}`);
  return entry;
}

export function searchContext(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const query = typeof input.query === "string" ? input.query.trim() : "";
  const terms = tokenize(query);
  if (terms.length === 0) throw new Error('"query" must contain at least one search term');
  const limit = input.limit === undefined ? 5 : input.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error('"limit" must be an integer from 1 to 10');
  const maxChars = input.maxChars === undefined ? 1600 : input.maxChars;
  const ids = input.id ? [input.id] : listContext({ limit: 50, env }).entries.map((e) => e.id);
  const hits = [];
  for (const id of ids) {
    let entry;
    try {
      entry = loadContext(env, id);
    } catch {
      continue;
    }
    const lines = entry.text.split(/\r?\n/);
    lines.forEach((line, index) => {
      const lower = line.toLowerCase();
      const matched = terms.filter((t) => lower.includes(t));
      if (matched.length === 0) return;
      const score = matched.length * 10 + terms.reduce((sum, t) => sum + occurrences(lower, t), 0);
      hits.push({ id: entry.id, label: entry.label || "", line: index + 1, text: clip(line.trim(), 240), score });
    });
  }
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id) || a.line - b.line);
  const results = [];
  let used = 0;
  for (const hit of hits) {
    const size = hit.text.length + hit.id.length + 16;
    if (results.length >= limit) break;
    if (results.length > 0 && used + size > maxChars) break;
    results.push({ id: hit.id, label: hit.label, line: hit.line, text: hit.text });
    used += size;
  }
  const reply = { results, truncated: results.length < hits.length };
  if (results.length === 0) {
    reply.hint = "No stored context matched. Add output with context.mjs add or context_add, then search again.";
  }
  return reply;
}

export function getContext(input = {}, opts = {}) {
  const env = opts.env || process.env;
  if (typeof input.id !== "string" || !input.id) throw new Error('"id" is required');
  const offset = input.offset === undefined ? 1 : input.offset;
  const lines = input.lines === undefined ? 60 : input.lines;
  const maxChars = input.maxChars === undefined ? 2000 : input.maxChars;
  if (!Number.isInteger(offset) || offset < 1) throw new Error('"offset" must be an integer of at least 1');
  if (!Number.isInteger(lines) || lines < 1 || lines > 200) throw new Error('"lines" must be an integer from 1 to 200');
  const entry = loadContext(env, input.id);
  const all = entry.text.split(/\r?\n/);
  const slice = [];
  let used = 0;
  for (let i = offset - 1; i < all.length && slice.length < lines; i++) {
    const line = all[i];
    if (slice.length > 0 && used + line.length + 1 > maxChars) break;
    slice.push(line);
    used += line.length + 1;
  }
  const endLine = offset - 1 + slice.length;
  return {
    id: entry.id,
    label: entry.label || "",
    startLine: offset,
    endLine,
    totalLines: all.length,
    truncated: offset - 1 + slice.length < all.length,
    text: slice.join("\n"),
  };
}

export function listContext(opts = {}) {
  const env = opts.env || process.env;
  const limit = opts.limit === undefined ? 50 : opts.limit;
  const dir = contextDir(env);
  if (!fs.existsSync(dir)) return { entries: [] };
  const entries = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      if (entry && typeof entry.id === "string" && typeof entry.text === "string") {
        entries.push({
          id: entry.id,
          label: entry.label || "",
          createdAt: entry.createdAt || "",
          bytes: entry.bytes ?? Buffer.byteLength(entry.text),
          lines: entry.lines ?? entry.text.split(/\r?\n/).length,
        });
      }
    } catch {
      // Ignore a corrupt entry.
    }
  }
  entries.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { entries: entries.slice(0, limit) };
}

export function readMemoryRaw(env = process.env) {
  return readMemoryFile(env);
}
