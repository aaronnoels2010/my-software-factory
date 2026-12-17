// File-backed store for persistent memory, context, todo and goal records.
// No dependencies, no network. Shared by the CLIs and the knowledge MCP server.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

export const MEMORY_KINDS = ["fact", "preference", "decision", "learning", "note"];
export const MEMORY_SCOPES = ["global", "project"];
export const TODO_STATUSES = ["pending", "in_progress", "blocked", "completed"];
export const GOAL_STATUSES = ["active", "blocked", "completed"];
const STOP_WORDS = new Set(
  "a an and are as at be by do does did for from has have had how in is it its of on or that the this to was were what when where which who why with".split(" ")
);
const MAX_MEMORY_CHARS = 4000;
const MAX_CONTEXT_BYTES = 5 * 1024 * 1024;
const MAX_TODO_TITLE_CHARS = 300;
const MAX_TODO_NOTE_CHARS = 2000;
const MAX_GOAL_TEXT_CHARS = 500;
const MAX_GOAL_NOTE_CHARS = 2000;
const DEFAULT_LOCK_TIMEOUT_MS = 5000;
const DEFAULT_LOCK_STALE_MS = 30000;
const SECRET_PATTERNS = [
  // Credential assignments run first so a value like api_key=sk-... is consumed whole.
  { kind: "credential", re: /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*["']?[^\s"'`]{4,}/gi },
  { kind: "private key", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----)?/g },
  { kind: "AWS access key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: "GitHub token", re: /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { kind: "Slack token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { kind: "API key", re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/g },
  { kind: "bearer token", re: /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/gi },
];

export function factoryHome(env = process.env) {
  return env.FACTORY_HOME ? path.resolve(env.FACTORY_HOME) : path.join(os.homedir(), ".factory");
}
export function memoryDir(env = process.env) {
  return env.FACTORY_MEMORY_DIR ? path.resolve(env.FACTORY_MEMORY_DIR) : path.join(factoryHome(env), "memory");
}
export function contextDir(env = process.env) {
  return env.FACTORY_CONTEXT_DIR ? path.resolve(env.FACTORY_CONTEXT_DIR) : path.join(factoryHome(env), "context");
}
export function todoDir(env = process.env) {
  return env.FACTORY_TODO_DIR ? path.resolve(env.FACTORY_TODO_DIR) : path.join(factoryHome(env), "todo");
}
export function goalDir(env = process.env) {
  return env.FACTORY_GOAL_DIR ? path.resolve(env.FACTORY_GOAL_DIR) : path.join(factoryHome(env), "goal");
}
export function evidenceDir(env = process.env) {
  return env.FACTORY_EVIDENCE_DIR ? path.resolve(env.FACTORY_EVIDENCE_DIR) : path.join(factoryHome(env), "evidence");
}
export function contextIndexDir(env = process.env) {
  return env.FACTORY_CONTEXT_INDEX_DIR ? path.resolve(env.FACTORY_CONTEXT_INDEX_DIR) : path.join(factoryHome(env), "context-index");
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
function normalizeText(text) {
  return String(text).toLowerCase().replace(/\s+/g, " ").trim();
}
function tmpFile(file) {
  return `${file}.tmp-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
}

// Reject or redact credentials before they reach any store or handoff file.
export function scanSecrets(text) {
  const value = String(text ?? "");
  const kinds = [];
  for (const pattern of SECRET_PATTERNS) {
    pattern.re.lastIndex = 0;
    if (pattern.re.test(value)) kinds.push(pattern.kind);
  }
  return [...new Set(kinds)];
}
export function redactSecrets(text) {
  let out = String(text ?? "");
  let redacted = 0;
  for (const pattern of SECRET_PATTERNS) {
    pattern.re.lastIndex = 0;
    out = out.replace(pattern.re, () => {
      redacted++;
      return `[REDACTED:${pattern.kind}]`;
    });
  }
  return { text: out, redacted };
}
export function assertNoSecret(text, label = "value") {
  const kinds = scanSecrets(text);
  if (kinds.length) throw new Error(`refusing to store a possible ${kinds.join(", ")} in ${label}; remove or redact it first`);
  return text;
}

// Cross-process lock for read-modify-write store updates.
export function withStoreLock(target, fn, opts = {}) {
  const env = opts.env || process.env;
  const lock = `${target}.lock`;
  const timeoutMs = opts.timeoutMs ?? (Number(env.FACTORY_LOCK_TIMEOUT_MS) || DEFAULT_LOCK_TIMEOUT_MS);
  const staleMs = opts.staleMs ?? (Number(env.FACTORY_LOCK_STALE_MS) || DEFAULT_LOCK_STALE_MS);
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const started = Date.now();
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(lock, "wx");
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > staleMs) {
          fs.unlinkSync(lock);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - started >= timeoutMs) throw new Error(`store is busy (lock ${lock}); another agent may be writing`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
    try { fs.unlinkSync(lock); } catch { /* ignore */ }
  }
}

// ------------------------------------------------------------------ memory --

function memoryPath(env) {
  return path.join(memoryDir(env), "memory.jsonl");
}
function memoryDigestPath(env) {
  return path.join(memoryDir(env), "digest.md");
}
function writeMemoryFile(env, entries) {
  fs.mkdirSync(memoryDir(env), { recursive: true });
  const file = memoryPath(env);
  const tmp = tmpFile(file);
  fs.writeFileSync(tmp, entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : ""));
  fs.renameSync(tmp, file);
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

export function digestMemory(opts = {}) {
  const env = opts.env || process.env;
  const entries = readMemoryFile(env).filter((entry) => entry.scope === "global");
  const rank = { preference: 0, decision: 1, fact: 2, learning: 3, note: 4 };
  entries.sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const lines = [
    "# Memory digest",
    "",
    `Generated: ${new Date().toISOString()}`,
    "Global durable memory. Project memory is recalled on demand.",
    "",
  ];
  for (const entry of entries) {
    const tags = entry.tags && entry.tags.length ? ` (#${entry.tags.join(" #")})` : "";
    lines.push(`- [${entry.kind}] ${entry.text}${tags}`);
  }
  if (entries.length === 0) lines.push("- (none yet)");
  let text = redactSecrets(lines.join("\n")).text;
  const max = opts.maxChars || 6000;
  if (text.length > max) text = text.slice(0, max - 45) + "\n- (digest truncated; use recall for the rest)";
  const file = memoryDigestPath(env);
  fs.mkdirSync(memoryDir(env), { recursive: true });
  const tmp = tmpFile(file);
  fs.writeFileSync(tmp, text + "\n");
  fs.renameSync(tmp, file);
  return { path: file, count: entries.length, text };
}

export function remember(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new Error('"text" must be a non-empty string');
  if (text.length > MAX_MEMORY_CHARS) throw new Error(`"text" is ${text.length} chars, max ${MAX_MEMORY_CHARS}`);
  assertNoSecret(text, "memory text");
  const kind = input.kind || "note";
  if (!MEMORY_KINDS.includes(kind)) throw new Error(`"kind" must be one of ${MEMORY_KINDS.join(", ")}`);
  const scope = input.scope || "global";
  if (!MEMORY_SCOPES.includes(scope)) throw new Error(`"scope" must be one of ${MEMORY_SCOPES.join(", ")}`);
  const project = path.resolve(opts.project || input.project || process.cwd());
  const tags = (Array.isArray(input.tags) ? input.tags : String(input.tags || "").split(","))
    .map((t) => String(t).trim().toLowerCase())
    .filter(Boolean);
  assertNoSecret(tags.join(" "), "memory tags");
  const id = memoryId(scope, text, project);
  return withStoreLock(memoryPath(env), () => {
    const entries = readMemoryFile(env);
    const existing = entries.find((e) => e.id === id);
    if (existing) return { ...existing, duplicate: true };
    const conflict = scope === "project" ? entries.find((e) => e.scope === "global" && normalizeText(e.text) === normalizeText(text)) : null;
    const entry = {
      id,
      createdAt: new Date().toISOString(),
      kind,
      scope,
      ...(scope === "project" ? { project } : {}),
      text,
      tags: [...new Set(tags)],
      source: input.source || "agent",
      ...(conflict ? { conflictWith: conflict.id } : {}),
    };
    fs.mkdirSync(memoryDir(env), { recursive: true });
    fs.appendFileSync(memoryPath(env), JSON.stringify(entry) + "\n");
    digestMemory({ env });
    return { ...entry, duplicate: false };
  }, { env });
}

export function forgetMemory(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const id = typeof input === "string" ? input : input.id;
  if (typeof id !== "string" || !id) throw new Error('"id" is required');
  return withStoreLock(memoryPath(env), () => {
    const entries = readMemoryFile(env);
    const next = entries.filter((entry) => entry.id !== id);
    if (next.length === entries.length) throw new Error(`memory not found: ${id}`);
    writeMemoryFile(env, next);
    digestMemory({ env });
    return { removed: id, remaining: next.length };
  }, { env });
}

export function updateMemory(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const id = typeof input.id === "string" ? input.id : "";
  if (!id) throw new Error('"id" is required');
  const fields = ["text", "kind", "scope", "tags", "source"];
  if (!fields.some((f) => input[f] !== undefined)) throw new Error("no fields to update");
  return withStoreLock(memoryPath(env), () => {
    const entries = readMemoryFile(env);
    const idx = entries.findIndex((entry) => entry.id === id);
    if (idx < 0) throw new Error(`memory not found: ${id}`);
    const cur = entries[idx];
    const text = input.text === undefined ? cur.text : typeof input.text === "string" ? input.text.trim() : "";
    if (!text) throw new Error('"text" must be a non-empty string');
    if (text.length > MAX_MEMORY_CHARS) throw new Error(`"text" is ${text.length} chars, max ${MAX_MEMORY_CHARS}`);
    assertNoSecret(text, "memory text");
    const kind = input.kind === undefined ? cur.kind : input.kind;
    if (!MEMORY_KINDS.includes(kind)) throw new Error(`"kind" must be one of ${MEMORY_KINDS.join(", ")}`);
    const scope = input.scope === undefined ? cur.scope : input.scope;
    if (!MEMORY_SCOPES.includes(scope)) throw new Error(`"scope" must be one of ${MEMORY_SCOPES.join(", ")}`);
    const project = scope === "project" ? path.resolve(opts.project || input.project || cur.project || process.cwd()) : undefined;
    const tags = input.tags === undefined ? cur.tags || [] : (Array.isArray(input.tags) ? input.tags : String(input.tags).split(","))
      .map((t) => String(t).trim().toLowerCase())
      .filter(Boolean);
    assertNoSecret(tags.join(" "), "memory tags");
    const newId = memoryId(scope, text, project);
    if (newId !== id && entries.some((entry, i) => i !== idx && entry.id === newId)) {
      throw new Error(`update would collide with existing memory ${newId}`);
    }
    const next = {
      ...cur,
      id: newId,
      kind,
      scope,
      text,
      tags: [...new Set(tags)],
      source: input.source === undefined ? cur.source : input.source,
      updatedAt: new Date().toISOString(),
    };
    if (scope === "project") next.project = project;
    else delete next.project;
    entries[idx] = next;
    writeMemoryFile(env, entries);
    digestMemory({ env });
    return { ...next, previousId: id };
  }, { env });
}

export function exportMemory(opts = {}) {
  const env = opts.env || process.env;
  const entries = readMemoryFile(env);
  return { count: entries.length, jsonl: entries.map((entry) => JSON.stringify(entry)).join("\n") + (entries.length ? "\n" : "") };
}

export function importMemory(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const text = typeof input === "string" ? input : typeof input.jsonl === "string" ? input.jsonl : "";
  if (!text.trim()) throw new Error("import is empty");
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  return withStoreLock(memoryPath(env), () => {
    const entries = readMemoryFile(env);
    const seen = new Set(entries.map((entry) => entry.id));
    let added = 0;
    let skipped = 0;
    lines.forEach((line, i) => {
      let raw;
      try {
        raw = JSON.parse(line);
      } catch {
        throw new Error(`invalid import line ${i + 1}: not JSON`);
      }
      if (!raw || typeof raw.text !== "string" || !raw.text.trim()) throw new Error(`invalid import line ${i + 1}: missing text`);
      const scope = MEMORY_SCOPES.includes(raw.scope) ? raw.scope : "global";
      const kind = MEMORY_KINDS.includes(raw.kind) ? raw.kind : "note";
      const project = scope === "project" ? raw.project || path.resolve(opts.project || process.cwd()) : undefined;
      const normalized = raw.text.trim();
      if (normalized.length > MAX_MEMORY_CHARS) throw new Error(`invalid import line ${i + 1}: text is too long`);
      assertNoSecret(normalized, `import line ${i + 1}`);
      const id = memoryId(scope, normalized, project);
      if (seen.has(id)) {
        skipped++;
        return;
      }
      const tags = (Array.isArray(raw.tags) ? raw.tags : []).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
      const entry = {
        id,
        createdAt: raw.createdAt || new Date().toISOString(),
        kind,
        scope,
        ...(scope === "project" ? { project } : {}),
        text: normalized,
        tags: [...new Set(tags)],
        source: raw.source || "import",
        ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
      };
      seen.add(id);
      entries.push(entry);
      added++;
    });
    if (added > 0) {
      writeMemoryFile(env, entries);
      digestMemory({ env });
    }
    return { added, skipped, total: lines.length };
  }, { env });
}

export function pruneMemory(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const olderThanDays = input.olderThanDays;
  const maxEntries = input.maxEntries;
  if (olderThanDays === undefined && maxEntries === undefined) throw new Error("either olderThanDays or maxEntries is required");
  if (olderThanDays !== undefined && (typeof olderThanDays !== "number" || !Number.isFinite(olderThanDays) || olderThanDays < 0)) throw new Error('"olderThanDays" must be a number of at least 0');
  if (maxEntries !== undefined && (!Number.isInteger(maxEntries) || maxEntries < 0)) throw new Error('"maxEntries" must be an integer of at least 0');
  const scope = input.scope || "all";
  if (!["all", ...MEMORY_SCOPES].includes(scope)) throw new Error('"scope" must be one of all, global, project');
  const project = path.resolve(opts.project || input.project || process.cwd());
  return withStoreLock(memoryPath(env), () => {
    const entries = readMemoryFile(env);
    const inScope = entries.filter((entry) => scope === "all" ? true : scope === "global" ? entry.scope === "global" : entry.scope === "project" && entry.project === project);
    const remove = new Set();
    if (olderThanDays !== undefined) {
      const cutoff = Date.now() - olderThanDays * 86400000;
      for (const entry of inScope) {
        const ts = Date.parse(entry.updatedAt || entry.createdAt);
        if (!Number.isFinite(ts) || ts < cutoff) remove.add(entry.id);
      }
    }
    if (maxEntries !== undefined) {
      const remaining = inScope.filter((entry) => !remove.has(entry.id)).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
      for (const entry of remaining.slice(maxEntries)) remove.add(entry.id);
    }
    const next = entries.filter((entry) => !remove.has(entry.id));
    const removed = entries.length - next.length;
    if (removed > 0) {
      writeMemoryFile(env, next);
      digestMemory({ env });
    }
    return { removed, remaining: next.length };
  }, { env });
}

export function compactMemory(opts = {}) {
  const env = opts.env || process.env;
  return withStoreLock(memoryPath(env), () => {
    const entries = readMemoryFile(env);
    const sorted = [...entries].sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
    const seen = new Set();
    const kept = [];
    for (const entry of sorted) {
      const key = `${entry.scope}|${entry.scope === "project" ? entry.project : ""}|${normalizeText(entry.text)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(entry);
    }
    const globals = new Map(kept.filter((entry) => entry.scope === "global").map((entry) => [`${normalizeText(entry.text)}|${entry.kind}|${(entry.tags || []).join(",")}`, entry]));
    const final = kept.filter((entry) => {
      if (entry.scope !== "project") return true;
      const key = `${normalizeText(entry.text)}|${entry.kind}|${(entry.tags || []).join(",")}`;
      return !globals.has(key);
    });
    const removed = entries.length - final.length;
    if (removed > 0) {
      writeMemoryFile(env, final);
      digestMemory({ env });
    }
    return { removed, remaining: final.length, before: entries.length, after: final.length };
  }, { env });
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
  const projectTexts = new Set(scored.filter(({ entry }) => entry.scope === "project").map(({ entry }) => normalizeText(entry.text)));
  const seenTexts = new Set();
  const deduped = scored.filter(({ entry }) => {
    const key = normalizeText(entry.text);
    if (entry.scope === "global" && projectTexts.has(key)) return false;
    if (seenTexts.has(key)) return false;
    seenTexts.add(key);
    return true;
  });
  return {
    total: deduped.length,
    count: Math.min(limit, deduped.length),
    results: deduped.slice(0, limit).map(({ entry }) => ({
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

function contextTtlDays(opts, env) {
  const raw = opts.ttlDays !== undefined ? opts.ttlDays : env.FACTORY_CONTEXT_TTL_DAYS;
  if (raw === undefined || raw === null || raw === "") return undefined;
  const days = Number(raw);
  if (!Number.isFinite(days) || days <= 0) throw new Error('"ttlDays" must be a positive number of days');
  return days;
}
function expiredContext(entry, now = Date.now()) {
  return Boolean(entry.expiresAt && Number.isFinite(Date.parse(entry.expiresAt)) && Date.parse(entry.expiresAt) <= now);
}

export function addContext(text, opts = {}) {
  const env = opts.env || process.env;
  if (typeof text !== "string" || text.trim().length === 0) throw new Error("context text is empty");
  const guarded = redactSecrets(text);
  const stored = guarded.text;
  const bytes = Buffer.byteLength(stored);
  if (bytes > MAX_CONTEXT_BYTES) throw new Error(`context is ${bytes} bytes, max ${MAX_CONTEXT_BYTES}`);
  const ttlDays = contextTtlDays(opts, env);
  return withStoreLock(path.join(contextDir(env), ".store"), () => {
    const id = "c-" + Date.now().toString(36) + "-" + crypto.randomBytes(3).toString("hex");
    const lines = stored.split(/\r?\n/).length;
    const createdAt = new Date().toISOString();
    const expiresAt = ttlDays ? new Date(Date.now() + ttlDays * 86400000).toISOString() : undefined;
    const entry = {
      id,
      label: typeof opts.label === "string" ? opts.label.trim() : "",
      createdAt,
      bytes,
      lines,
      text: stored,
      ...(ttlDays ? { ttlDays, expiresAt } : {}),
    };
    fs.mkdirSync(contextDir(env), { recursive: true });
    const file = contextPath(env, id);
    const tmp = tmpFile(file);
    fs.writeFileSync(tmp, JSON.stringify(entry));
    fs.renameSync(tmp, file);
    return {
      id,
      label: entry.label,
      createdAt,
      bytes,
      lines,
      ...(expiresAt ? { expiresAt } : {}),
      ...(guarded.redacted ? { redacted: guarded.redacted } : {}),
      preview: summarizeContext(stored, opts.maxChars || 1200),
      hint: `Search with context_search(id="${id}", query) or context.mjs search <query> --id ${id}; read slices with context.mjs show ${id}.`,
    };
  }, { env });
}

function loadContext(env, id) {
  const file = contextPath(env, id);
  if (!fs.existsSync(file)) throw new Error(`context not found: ${id}`);
  const entry = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!entry || typeof entry.text !== "string") throw new Error(`context is corrupt: ${id}`);
  if (expiredContext(entry)) throw new Error(`context expired: ${id}`);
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
        if (!opts.includeExpired && expiredContext(entry)) continue;
        entries.push({
          id: entry.id,
          label: entry.label || "",
          createdAt: entry.createdAt || "",
          bytes: entry.bytes ?? Buffer.byteLength(entry.text),
          lines: entry.lines ?? entry.text.split(/\r?\n/).length,
          ...(entry.expiresAt ? { expiresAt: entry.expiresAt } : {}),
        });
      }
    } catch {
      // Ignore a corrupt entry.
    }
  }
  entries.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { entries: entries.slice(0, limit) };
}

export function pruneContext(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const olderThanDays = input.olderThanDays;
  const maxBytes = input.maxBytes;
  const expired = Boolean(input.expired);
  if (input.expired !== undefined && typeof input.expired !== "boolean") throw new Error('"expired" must be a boolean');
  if (olderThanDays === undefined && maxBytes === undefined && !expired) throw new Error("one of expired, olderThanDays or maxBytes is required");
  if (olderThanDays !== undefined && (typeof olderThanDays !== "number" || !Number.isFinite(olderThanDays) || olderThanDays < 0)) throw new Error('"olderThanDays" must be a number of at least 0');
  if (maxBytes !== undefined && (!Number.isInteger(maxBytes) || maxBytes < 0)) throw new Error('"maxBytes" must be an integer of at least 0');
  const dir = contextDir(env);
  if (!fs.existsSync(dir)) return { removed: 0, kept: 0, bytesFreed: 0, keptBytes: 0, expiredRemoved: 0 };
  return withStoreLock(path.join(dir, ".store"), () => {
    const now = Date.now();
    const all = [];
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith(".json")) continue;
      const file = path.join(dir, name);
      try {
        const entry = JSON.parse(fs.readFileSync(file, "utf8"));
        if (entry && typeof entry.id === "string" && typeof entry.text === "string") {
          all.push({
            file,
            bytes: typeof entry.bytes === "number" ? entry.bytes : Buffer.byteLength(entry.text),
            ts: Date.parse(entry.createdAt),
            expired: expiredContext(entry, now),
          });
        }
      } catch {
        // Ignore a corrupt entry.
      }
    }
    const expiredRemoved = expired ? all.filter((entry) => entry.expired).length : 0;
    let keep = all.filter((entry) => !(expired && entry.expired));
    if (olderThanDays !== undefined) {
      const cutoff = now - olderThanDays * 86400000;
      keep = keep.filter((entry) => Number.isFinite(entry.ts) && entry.ts >= cutoff);
    }
    if (maxBytes !== undefined) {
      keep.sort((a, b) => (b.ts || 0) - (a.ts || 0));
      const chosen = [];
      let used = 0;
      for (const entry of keep) {
        if (used + entry.bytes <= maxBytes) {
          chosen.push(entry);
          used += entry.bytes;
        }
      }
      keep = chosen;
    }
    const keepSet = new Set(keep.map((entry) => entry.file));
    let removed = 0;
    let bytesFreed = 0;
    let keptBytes = 0;
    for (const entry of all) {
      if (keepSet.has(entry.file)) keptBytes += entry.bytes;
      else {
        fs.unlinkSync(entry.file);
        removed++;
        bytesFreed += entry.bytes;
      }
    }
    return { removed, kept: keep.length, bytesFreed, keptBytes, expiredRemoved };
  }, { env });
}

export function readMemoryRaw(env = process.env) {
  return readMemoryFile(env);
}

// -------------------------------------------------------------------- todo --

function todoPath(env) {
  return path.join(todoDir(env), "todos.jsonl");
}
function readTodoFile(env) {
  const file = todoPath(env);
  if (!fs.existsSync(file)) return [];
  const entries = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      if (entry && typeof entry.id === "string" && typeof entry.title === "string" && TODO_STATUSES.includes(entry.status)) {
        entries.push(entry);
      }
    } catch {
      // Skip a corrupt line; the rest of the list stays readable.
    }
  }
  return entries;
}
function writeTodoFile(env, entries) {
  fs.mkdirSync(todoDir(env), { recursive: true });
  const file = todoPath(env);
  const tmp = tmpFile(file);
  fs.writeFileSync(tmp, entries.map((entry) => JSON.stringify(entry)).join("\n") + (entries.length ? "\n" : ""));
  fs.renameSync(tmp, file);
}
function todoTitle(value) {
  const title = typeof value === "string" ? value.trim() : "";
  if (!title) throw new Error('"title" must be a non-empty string');
  if (title.length > MAX_TODO_TITLE_CHARS) throw new Error(`"title" is ${title.length} chars, max ${MAX_TODO_TITLE_CHARS}`);
  assertNoSecret(title, "todo title");
  return title;
}
function todoNote(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error('"note" must be a string');
  const note = value.trim();
  if (note.length > MAX_TODO_NOTE_CHARS) throw new Error(`"note" is ${note.length} chars, max ${MAX_TODO_NOTE_CHARS}`);
  assertNoSecret(note, "todo note");
  return note;
}
function todoProject(opts, input) {
  return path.resolve(opts.project || input.project || process.cwd());
}

export function addTodo(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const title = todoTitle(input.title);
  const status = input.status || "pending";
  if (!TODO_STATUSES.includes(status)) throw new Error(`"status" must be one of ${TODO_STATUSES.join(", ")}`);
  const note = todoNote(input.note);
  const project = todoProject(opts, input);
  return withStoreLock(todoPath(env), () => {
    const entries = readTodoFile(env);
    let id;
    do {
      id = "t-" + crypto.randomBytes(4).toString("hex");
    } while (entries.some((entry) => entry.id === id));
    const now = new Date().toISOString();
    const entry = {
      id,
      title,
      status,
      project,
      ...(note ? { note } : {}),
      createdAt: now,
      updatedAt: now,
      ...(status === "completed" ? { completedAt: now } : {}),
    };
    entries.push(entry);
    writeTodoFile(env, entries);
    return entry;
  }, { env });
}

export function listTodos(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const status = input.status === undefined ? "open" : input.status;
  const allowed = ["open", "all", ...TODO_STATUSES];
  if (!allowed.includes(status)) throw new Error(`"status" must be one of ${allowed.join(", ")}`);
  const allProjects = Boolean(input.allProjects === undefined ? input.all : input.allProjects);
  const project = todoProject(opts, input);
  const order = { in_progress: 0, pending: 1, blocked: 2, completed: 3 };
  const todos = readTodoFile(env)
    .filter((entry) => {
      if (!allProjects && entry.project !== project) return false;
      if (status === "open") return entry.status !== "completed";
      if (status === "all") return true;
      return entry.status === status;
    })
    .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id));
  return { project, total: todos.length, todos };
}

export function updateTodo(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) throw new Error('"id" is required');
  if (!["title", "status", "note"].some((field) => input[field] !== undefined)) throw new Error("no fields to update");
  return withStoreLock(todoPath(env), () => {
    const entries = readTodoFile(env);
    const idx = entries.findIndex((entry) => entry.id === id);
    if (idx < 0) throw new Error(`todo not found: ${id}`);
    const cur = entries[idx];
    const next = { ...cur };
    if (input.title !== undefined) next.title = todoTitle(input.title);
    if (input.status !== undefined) {
      if (!TODO_STATUSES.includes(input.status)) throw new Error(`"status" must be one of ${TODO_STATUSES.join(", ")}`);
      next.status = input.status;
    }
    if (input.note !== undefined) {
      const note = todoNote(input.note);
      if (note) next.note = note;
      else delete next.note;
    }
    const now = new Date().toISOString();
    next.updatedAt = now;
    if (next.status === "completed" && cur.status !== "completed") next.completedAt = now;
    if (next.status !== "completed") delete next.completedAt;
    entries[idx] = next;
    writeTodoFile(env, entries);
    return next;
  }, { env });
}

export function removeTodo(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const id = typeof input === "string" ? input : input.id;
  if (typeof id !== "string" || !id.trim()) throw new Error('"id" is required');
  return withStoreLock(todoPath(env), () => {
    const entries = readTodoFile(env);
    const next = entries.filter((entry) => entry.id !== id);
    if (next.length === entries.length) throw new Error(`todo not found: ${id}`);
    writeTodoFile(env, next);
    return { removed: id, remaining: next.length };
  }, { env });
}

export function clearTodos(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const allProjects = Boolean(input.allProjects);
  const project = todoProject(opts, input);
  return withStoreLock(todoPath(env), () => {
    const entries = readTodoFile(env);
    const remaining = entries.filter((entry) => !(entry.status === "completed" && (allProjects || entry.project === project)));
    const removed = entries.length - remaining.length;
    if (removed > 0) writeTodoFile(env, remaining);
    return { removed, remaining: remaining.length };
  }, { env });
}

// -------------------------------------------------------------------- goal --

function goalPath(env) {
  return path.join(goalDir(env), "goals.jsonl");
}
function readGoalFile(env) {
  const file = goalPath(env);
  if (!fs.existsSync(file)) return [];
  const entries = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      if (entry && typeof entry.id === "string" && typeof entry.objective === "string" && GOAL_STATUSES.includes(entry.status)) {
        entries.push(entry);
      }
    } catch {
      // Skip a corrupt line; the rest of the list stays readable.
    }
  }
  return entries;
}
function writeGoalFile(env, entries) {
  fs.mkdirSync(goalDir(env), { recursive: true });
  const file = goalPath(env);
  const tmp = tmpFile(file);
  fs.writeFileSync(tmp, entries.map((entry) => JSON.stringify(entry)).join("\n") + (entries.length ? "\n" : ""));
  fs.renameSync(tmp, file);
}
function goalText(value, field, max, required = false) {
  if (value === undefined || value === null) {
    if (required) throw new Error(`\"${field}\" must be a non-empty string`);
    return "";
  }
  if (typeof value !== "string") throw new Error(`\"${field}\" must be a string`);
  const text = value.trim();
  if (required && !text) throw new Error(`\"${field}\" must be a non-empty string`);
  if (text.length > max) throw new Error(`\"${field}\" is ${text.length} chars, max ${max}`);
  if (text) assertNoSecret(text, `goal ${field}`);
  return text;
}
function goalProject(opts, input) {
  return path.resolve(opts.project || input.project || process.cwd());
}

export function addGoal(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const objective = goalText(input.objective, "objective", MAX_GOAL_TEXT_CHARS, true);
  const status = input.status || "active";
  if (!GOAL_STATUSES.includes(status)) throw new Error(`\"status\" must be one of ${GOAL_STATUSES.join(", ")}`);
  const exitTest = goalText(input.exitTest, "exitTest", MAX_GOAL_TEXT_CHARS);
  const nextStep = goalText(input.nextStep, "nextStep", MAX_GOAL_TEXT_CHARS);
  const note = goalText(input.note, "note", MAX_GOAL_NOTE_CHARS);
  const project = goalProject(opts, input);
  return withStoreLock(goalPath(env), () => {
    const entries = readGoalFile(env);
    let id;
    do {
      id = "g-" + crypto.randomBytes(4).toString("hex");
    } while (entries.some((entry) => entry.id === id));
    const now = new Date().toISOString();
    const entry = {
      id,
      objective,
      status,
      project,
      ...(exitTest ? { exitTest } : {}),
      ...(nextStep ? { nextStep } : {}),
      ...(note ? { note } : {}),
      createdAt: now,
      updatedAt: now,
      ...(status === "completed" ? { completedAt: now } : {}),
    };
    entries.push(entry);
    writeGoalFile(env, entries);
    return entry;
  }, { env });
}

export function listGoals(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const status = input.status === undefined ? "open" : input.status;
  const allowed = ["open", "all", ...GOAL_STATUSES];
  if (!allowed.includes(status)) throw new Error(`\"status\" must be one of ${allowed.join(", ")}`);
  const allProjects = Boolean(input.allProjects === undefined ? input.all : input.allProjects);
  const project = goalProject(opts, input);
  const order = { active: 0, blocked: 1, completed: 2 };
  const goals = readGoalFile(env)
    .filter((entry) => {
      if (!allProjects && entry.project !== project) return false;
      if (status === "open") return entry.status !== "completed";
      if (status === "all") return true;
      return entry.status === status;
    })
    .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || String(a.createdAt).localeCompare(String(b.createdAt)) || a.id.localeCompare(b.id));
  return { project, total: goals.length, goals };
}

export function updateGoal(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) throw new Error('\"id\" is required');
  if (!["objective", "status", "exitTest", "nextStep", "note"].some((field) => input[field] !== undefined)) throw new Error("no fields to update");
  return withStoreLock(goalPath(env), () => {
    const entries = readGoalFile(env);
    const idx = entries.findIndex((entry) => entry.id === id);
    if (idx < 0) throw new Error(`goal not found: ${id}`);
    const cur = entries[idx];
    const next = { ...cur };
    if (input.objective !== undefined) next.objective = goalText(input.objective, "objective", MAX_GOAL_TEXT_CHARS, true);
    if (input.status !== undefined) {
      if (!GOAL_STATUSES.includes(input.status)) throw new Error(`\"status\" must be one of ${GOAL_STATUSES.join(", ")}`);
      next.status = input.status;
    }
    if (input.exitTest !== undefined) {
      const exitTest = goalText(input.exitTest, "exitTest", MAX_GOAL_TEXT_CHARS);
      if (exitTest) next.exitTest = exitTest;
      else delete next.exitTest;
    }
    if (input.nextStep !== undefined) {
      const nextStep = goalText(input.nextStep, "nextStep", MAX_GOAL_TEXT_CHARS);
      if (nextStep) next.nextStep = nextStep;
      else delete next.nextStep;
    }
    if (input.note !== undefined) {
      const note = goalText(input.note, "note", MAX_GOAL_NOTE_CHARS);
      if (note) next.note = note;
      else delete next.note;
    }
    const now = new Date().toISOString();
    next.updatedAt = now;
    if (next.status === "completed" && cur.status !== "completed") next.completedAt = now;
    if (next.status !== "completed") delete next.completedAt;
    entries[idx] = next;
    writeGoalFile(env, entries);
    return next;
  }, { env });
}

export function removeGoal(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const id = typeof input === "string" ? input : input.id;
  if (typeof id !== "string" || !id.trim()) throw new Error('\"id\" is required');
  return withStoreLock(goalPath(env), () => {
    const entries = readGoalFile(env);
    const next = entries.filter((entry) => entry.id !== id);
    if (next.length === entries.length) throw new Error(`goal not found: ${id}`);
    writeGoalFile(env, next);
    return { removed: id, remaining: next.length };
  }, { env });
}

export function clearGoals(input = {}, opts = {}) {
  const env = opts.env || process.env;
  const allProjects = Boolean(input.allProjects);
  const project = goalProject(opts, input);
  return withStoreLock(goalPath(env), () => {
    const entries = readGoalFile(env);
    const remaining = entries.filter((entry) => !(entry.status === "completed" && (allProjects || entry.project === project)));
    const removed = entries.length - remaining.length;
    if (removed > 0) writeGoalFile(env, remaining);
    return { removed, remaining: remaining.length };
  }, { env });
}
