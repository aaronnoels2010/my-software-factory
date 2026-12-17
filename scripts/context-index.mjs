// SIZE_OK: cohesive local SQLite/FTS5 context index, pack compiler and impact CLI.
// No dependencies, no network. Uses Node 24's built-in node:sqlite.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  contextIndexDir,
  redactSecrets,
} from "./workspace-store.mjs";

export const CONTEXT_INDEX_SCHEMA_VERSION = 1;
const META_FORMAT = "factory-context-index";
const MAX_FILE_BYTES = 512 * 1024;
const MAX_CHUNK_CHARS = 2400;
const MAX_CHUNK_LINES = 60;
const MAX_DEPTH = 30;
const MAX_IMPACT_NODES = 5000;
const INDEX_GLOBS = [
  "AGENTS.md",
  "VERSION",
  "README.md",
  ".repo-map.jsonc",
  "docs/**/*.md",
  "skills/**/*.md",
  "knowledge/**/*.md",
  "scripts/**/*.mjs",
  "evals/**/*.md",
  ".github/**/*.yml",
  ".github/**/*.yaml",
];
const IGNORE_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  ".omo",
  ".remember",
  ".factory",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".venv",
  "__pycache__",
]);

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function clip(text, max = 300) {
  const value = String(text);
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 3)) + "...";
}

function clampInt(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function normalizeRoot(root = process.cwd()) {
  const resolved = path.resolve(root);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

export function contextIndexPath(root = process.cwd(), env = process.env) {
  if (env.FACTORY_CONTEXT_INDEX_DB) return path.resolve(env.FACTORY_CONTEXT_INDEX_DB);
  const key = sha256(normalizeRoot(root)).slice(0, 12);
  return path.join(contextIndexDir(env), `index-${key}.sqlite`);
}

function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else {
          re += ".*";
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else if (/[.+^${}()|[\]\\]/.test(c)) {
      re += "\\" + c;
    } else {
      re += c;
    }
  }
  return new RegExp(`^${re}$`);
}

const INDEX_RES = INDEX_GLOBS.map(globToRegExp);

function isIndexable(rel) {
  return INDEX_RES.some((re) => re.test(rel));
}

function sourceKind(rel) {
  if (rel.endsWith(".md")) return "markdown";
  if (/\.(?:mjs|js|cjs)$/.test(rel)) return "script";
  if (/\.(?:jsonc|json)$/.test(rel)) return "json";
  if (/\.(?:ya?ml)$/.test(rel)) return "yaml";
  return "text";
}

function walk(root, relDir, files, skipped) {
  const dir = relDir ? path.join(root, relDir) : root;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    skipped.push({ path: relDir || ".", reason: `unreadable: ${err.code || err.message}` });
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      let directoryLink = false;
      try {
        directoryLink = fs.statSync(path.join(dir, entry.name)).isDirectory();
      } catch {
        // Broken symlinks are still skipped.
      }
      if (isIndexable(rel) || directoryLink) {
        skipped.push({ path: rel, reason: "symlink" });
      }
      continue;
    }
    if (entry.isDirectory()) {
      if (
        IGNORE_DIRS.has(entry.name) ||
        (entry.name.startsWith(".") && entry.name !== ".github")
      ) {
        continue;
      }
      walk(root, rel, files, skipped);
      continue;
    }
    if (!entry.isFile() || !isIndexable(rel)) continue;
    const abs = path.join(root, rel);
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch (err) {
      skipped.push({ path: rel, reason: `stat: ${err.code || err.message}` });
      continue;
    }
    if (st.size > MAX_FILE_BYTES) {
      skipped.push({ path: rel, reason: `over ${MAX_FILE_BYTES} bytes` });
      continue;
    }
    files.push({ rel, abs });
  }
}

function redactTextPreservingLines(text) {
  const lines = text.split(/\r?\n/);
  let inKey = false;
  let redacted = 0;
  const out = lines.map((line) => {
    const begin = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(line);
    const end = /-----END [A-Z0-9 ]*PRIVATE KEY-----/.test(line);
    if (inKey || begin) {
      redacted++;
      inKey = !end;
      return "[REDACTED:private key]";
    }
    const cleaned = redactSecrets(line);
    if (cleaned.redacted) {
      redacted += cleaned.redacted;
      return cleaned.text;
    }
    return line;
  });
  return { text: out.join("\n"), redacted };
}

function prepareSources(root) {
  const files = [];
  const skipped = [];
  walk(root, "", files, skipped);
  const loaded = [];
  const knownPaths = new Set();
  for (const file of files) {
    let raw;
    try {
      raw = fs.readFileSync(file.abs);
    } catch (err) {
      skipped.push({ path: file.rel, reason: `read: ${err.code || err.message}` });
      continue;
    }
    if (raw.includes(0)) {
      skipped.push({ path: file.rel, reason: "binary" });
      continue;
    }
    const rawText = raw.toString("utf8");
    const cleaned = redactTextPreservingLines(rawText);
    let lines = cleaned.text.split(/\r?\n/);
    if (rawText.length === 0) lines = [];
    else if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    loaded.push({
      path: file.rel,
      abs: file.abs,
      sha256: sha256(raw),
      size: raw.length,
      lineCount: lines.length,
      kind: sourceKind(file.rel),
      text: cleaned.text,
      lines,
      redacted: cleaned.redacted,
    });
    knownPaths.add(file.rel);
  }
  loaded.sort((a, b) => a.path.localeCompare(b.path));
  skipped.sort((a, b) => a.path.localeCompare(b.path));
  return { loaded, skipped, knownPaths };
}

function emitBlock(chunks, sourcePath, heading, startIndex, lines) {
  let current = [];
  let chars = 0;
  let startLine = startIndex + 1;
  const push = (from, to, text) => {
    if (!text.trim()) return;
    chunks.push({
      path: sourcePath,
      startLine: from,
      endLine: to,
      heading,
      text,
      tokens: Math.max(1, Math.ceil(text.length / 4)),
      sha256: sha256(text),
    });
  };
  const flush = () => {
    if (!current.length) return;
    push(startLine, startLine + current.length - 1, current.join("\n"));
    current = [];
    chars = 0;
  };
  for (let j = 0; j < lines.length; j++) {
    const line = lines[j];
    const lineNo = startIndex + 1 + j;
    if (line.length > MAX_CHUNK_CHARS) {
      flush();
      for (let off = 0; off < line.length; off += MAX_CHUNK_CHARS) {
        push(lineNo, lineNo, line.slice(off, off + MAX_CHUNK_CHARS));
      }
      continue;
    }
    const extra = (current.length ? 1 : 0) + line.length;
    if (
      current.length &&
      (current.length >= MAX_CHUNK_LINES ||
        chars + extra > MAX_CHUNK_CHARS)
    ) {
      flush();
    }
    if (!current.length) startLine = lineNo;
    current.push(line);
    chars += (current.length > 1 ? 1 : 0) + line.length;
  }
  flush();
}

function chunksFor(source) {
  const chunks = [];
  if (!source.lines.length) return chunks;
  if (source.kind !== "markdown") {
    emitBlock(chunks, source.path, "", 0, source.lines);
    return chunks;
  }
  let blockStart = 0;
  let heading = "";
  let fence = null;
  const flushBlock = (end) => {
    if (end <= blockStart) return;
    emitBlock(chunks, source.path, heading, blockStart, source.lines.slice(blockStart, end));
  };
  for (let i = 0; i < source.lines.length; i++) {
    const line = source.lines[i];
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fence) fence = { char: marker[0], size: marker.length };
      else if (
        marker[0] === fence.char &&
        marker.length >= fence.size &&
        line.trim().split("").every((char) => char === fence.char)
      ) {
        fence = null;
      }
      continue;
    }
    if (fence) continue;
    const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    flushBlock(i);
    blockStart = i;
    heading = match[2].trim().slice(0, 180);
  }
  flushBlock(source.lines.length);
  return chunks;
}

function normalizeRel(raw) {
  let value = String(raw || "").trim().replace(/\\/g, "/");
  if (!value) return null;
  value = value.replace(/^\.\/+/, "");
  if (value.startsWith("/") || /^[A-Za-z]:\//.test(value)) return null;
  const normalized = path.posix.normalize(value).replace(/\/+$/, "");
  if (!normalized || normalized === "." || normalized === ".." || normalized.startsWith("../")) {
    return null;
  }
  return normalized;
}

function resolveRelative(from, target) {
  let value = String(target || "").trim();
  if (!value || value.startsWith("#") || value.startsWith("/")) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  value = value.split("#")[0].split("?")[0];
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep the undecoded path if it is not valid URL encoding.
  }
  value = value.replace(/\\/g, "/");
  const joined = path.posix.join(path.posix.dirname(from), value);
  return normalizeRel(joined);
}

function resolveKnown(target, knownPaths) {
  if (!target) return null;
  const suffixes = ["", ".md", ".mjs", ".js", ".cjs", ".json", ".yml", ".yaml"];
  for (const suffix of suffixes) {
    if (knownPaths.has(target + suffix)) return target + suffix;
  }
  if (!/\.[A-Za-z0-9]+$/.test(target)) {
    for (const suffix of [".md", ".mjs", ".js", ".json"]) {
      if (knownPaths.has(`${target}/index${suffix}`)) return `${target}/index${suffix}`;
    }
  }
  return target;
}

const MARKDOWN_LINK_SOURCE = String.raw`!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)`;
const BASIS_REF_SOURCE = "(?:^|[\\s,;:(\\[`\"'|])([A-Za-z0-9_./-]+\\.[A-Za-z0-9]+)@([0-9a-f]{12,64})\\b";
const IMPORT_SOURCE = String.raw`(?:^|[^\w$])(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)`;

function extractLinks(source, knownPaths) {
  const links = [];
  const seen = new Set();
  const add = (target, kind, lineNo) => {
    if (!target || target === source.path) return;
    const key = `${target}\0${kind}\0${lineNo}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ source: source.path, target, kind, line: lineNo });
  };
  const isMarkdown = source.path.endsWith(".md");
  const isScript = /\.(?:mjs|js|cjs)$/.test(source.path);
  for (let i = 0; i < source.lines.length; i++) {
    const line = source.lines[i];
    const lineNo = i + 1;
    for (const match of line.matchAll(new RegExp(BASIS_REF_SOURCE, "g"))) {
      add(normalizeRel(match[1]), "basis", lineNo);
    }
    if (isMarkdown) {
      for (const match of line.matchAll(new RegExp(MARKDOWN_LINK_SOURCE, "g"))) {
        const resolved = resolveRelative(source.path, match[1]);
        add(resolveKnown(resolved, knownPaths), "link", lineNo);
      }
    }
    if (isScript) {
      for (const match of line.matchAll(new RegExp(IMPORT_SOURCE, "g"))) {
        const spec = match[1] || match[2];
        if (!spec || !spec.startsWith(".")) continue;
        const resolved = resolveRelative(source.path, spec);
        add(resolveKnown(resolved, knownPaths), "import", lineNo);
      }
    }
  }
  return links;
}

function createSchema(db) {
  db.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE sources (
      path TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL,
      size INTEGER NOT NULL,
      lines INTEGER NOT NULL,
      kind TEXT NOT NULL,
      redacted INTEGER NOT NULL DEFAULT 0,
      indexed_at TEXT NOT NULL
    );
    CREATE TABLE chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL,
      start_line INTEGER NOT NULL,
      end_line INTEGER NOT NULL,
      heading TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      tokens INTEGER NOT NULL,
      sha256 TEXT NOT NULL
    );
    CREATE INDEX chunks_path_idx ON chunks(path);
    CREATE VIRTUAL TABLE chunks_fts USING fts5(
      path UNINDEXED,
      heading,
      text,
      tokenize='unicode61'
    );
    CREATE TABLE links (
      source TEXT NOT NULL,
      target TEXT NOT NULL,
      kind TEXT NOT NULL,
      line INTEGER NOT NULL,
      PRIMARY KEY (source, target, kind, line)
    );
    CREATE INDEX links_target_idx ON links(target);
    CREATE INDEX links_source_idx ON links(source);
  `);
}

function makeStatements(db) {
  return {
    insertSource: db.prepare(
      "INSERT INTO sources(path,sha256,size,lines,kind,redacted,indexed_at) VALUES (?,?,?,?,?,?,?)"
    ),
    insertChunk: db.prepare(
      "INSERT INTO chunks(path,start_line,end_line,heading,text,tokens,sha256) VALUES (?,?,?,?,?,?,?)"
    ),
    insertFts: db.prepare(
      "INSERT INTO chunks_fts(rowid,path,heading,text) VALUES (?,?,?,?)"
    ),
    insertLink: db.prepare(
      "INSERT OR IGNORE INTO links(source,target,kind,line) VALUES (?,?,?,?)"
    ),
    deleteFts: db.prepare("DELETE FROM chunks_fts WHERE rowid = ?"),
    deleteChunks: db.prepare("DELETE FROM chunks WHERE path = ?"),
    deleteLinks: db.prepare("DELETE FROM links WHERE source = ?"),
    deleteSource: db.prepare("DELETE FROM sources WHERE path = ?"),
  };
}

function insertSource(stmts, source, chunks, links, now) {
  stmts.insertSource.run(
    source.path,
    source.sha256,
    source.size,
    source.lineCount,
    source.kind,
    source.redacted,
    now
  );
  for (const chunk of chunks) {
    const result = stmts.insertChunk.run(
      chunk.path,
      chunk.startLine,
      chunk.endLine,
      chunk.heading,
      chunk.text,
      chunk.tokens,
      chunk.sha256
    );
    stmts.insertFts.run(Number(result.lastInsertRowid), source.path, chunk.heading, chunk.text);
  }
  for (const link of links) {
    stmts.insertLink.run(link.source, link.target, link.kind, link.line);
  }
  return { chunks: chunks.length, links: links.length };
}

function deleteSource(db, stmts, sourcePath) {
  for (const row of db.prepare("SELECT id FROM chunks WHERE path = ?").all(sourcePath)) {
    stmts.deleteFts.run(row.id);
  }
  stmts.deleteChunks.run(sourcePath);
  stmts.deleteLinks.run(sourcePath);
  stmts.deleteSource.run(sourcePath);
}

function setMeta(db, entries) {
  const stmt = db.prepare(
    "INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
  );
  for (const [key, value] of Object.entries(entries)) stmt.run(key, String(value));
}

function getMeta(db) {
  const out = {};
  for (const row of db.prepare("SELECT key,value FROM meta").all()) {
    out[row.key] = row.value;
  }
  return out;
}

function summarizeMeta(meta) {
  if (!meta) return null;
  return {
    builtAt: meta.builtAt || null,
    files: Number(meta.fileCount || 0),
    chunks: Number(meta.chunkCount || 0),
    links: Number(meta.linkCount || 0),
    mode: meta.mode || null,
  };
}

function countRows(db, table, aggregate = "COUNT(*)") {
  return Number(db.prepare(`SELECT ${aggregate} AS n FROM ${table}`).get().n);
}

function fullBuild(root, dbPath, prepared, started) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const tmp = `${dbPath}.tmp-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
  fs.rmSync(tmp, { force: true });
  const now = new Date().toISOString();
  let db;
  try {
    db = new DatabaseSync(tmp);
    db.exec("BEGIN");
    createSchema(db);
    const stmts = makeStatements(db);
    let chunks = 0;
    let links = 0;
    let redacted = 0;
    for (const source of prepared.loaded) {
      const sourceChunks = chunksFor(source);
      const sourceLinks = extractLinks(source, prepared.knownPaths);
      insertSource(stmts, source, sourceChunks, sourceLinks, now);
      chunks += sourceChunks.length;
      links += sourceLinks.length;
      redacted += source.redacted;
    }
    setMeta(db, {
      schemaVersion: CONTEXT_INDEX_SCHEMA_VERSION,
      format: META_FORMAT,
      root,
      builtAt: now,
      fileCount: prepared.loaded.length,
      chunkCount: chunks,
      linkCount: links,
      redactedCount: redacted,
      skippedCount: prepared.skipped.length,
      mode: "full",
      tokenizer: "unicode61",
      chunker: "section-v1",
    });
    db.exec("COMMIT");
    db.close();
    db = null;
    fs.renameSync(tmp, dbPath);
    return {
      mode: "full",
      dbPath,
      files: prepared.loaded.length,
      chunks,
      links,
      redacted,
      skipped: prepared.skipped.length,
      skippedFiles: prepared.skipped.slice(0, 50),
      changed: prepared.loaded.length,
      removed: 0,
      unchanged: 0,
      builtAt: now,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    if (db) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // ignore rollback errors on a broken or not-yet-open database
      }
      try {
        db.close();
      } catch {
        // ignore close errors
      }
    }
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

function incrementalBuild(root, dbPath, prepared, started) {
  const db = new DatabaseSync(dbPath);
  let inTransaction = false;
  try {
    db.exec("BEGIN");
    inTransaction = true;
    const stmts = makeStatements(db);
    const oldRows = db.prepare("SELECT path,sha256 FROM sources").all();
    const old = new Map(oldRows.map((row) => [row.path, row.sha256]));
    const current = new Map(prepared.loaded.map((source) => [source.path, source]));
    const changed = [];
    const removed = [];
    for (const source of prepared.loaded) {
      if (old.get(source.path) !== source.sha256) changed.push(source);
    }
    for (const oldPath of old.keys()) {
      if (!current.has(oldPath)) removed.push(oldPath);
    }
    const now = new Date().toISOString();
    if (!changed.length && !removed.length) {
      const meta = getMeta(db);
      db.exec("ROLLBACK");
      inTransaction = false;
      db.close();
      return {
        mode: "incremental",
        dbPath,
        files: prepared.loaded.length,
        chunks: Number(meta.chunkCount || 0),
        links: Number(meta.linkCount || 0),
        redacted: Number(meta.redactedCount || 0),
        skipped: prepared.skipped.length,
        skippedFiles: prepared.skipped.slice(0, 50),
        changed: 0,
        removed: 0,
        unchanged: prepared.loaded.length,
        builtAt: meta.builtAt || null,
        durationMs: Date.now() - started,
      };
    }
    for (const sourcePath of removed) deleteSource(db, stmts, sourcePath);
    for (const source of changed) {
      deleteSource(db, stmts, source.path);
      const sourceChunks = chunksFor(source);
      const sourceLinks = extractLinks(source, prepared.knownPaths);
      insertSource(stmts, source, sourceChunks, sourceLinks, now);
    }
    const added = changed.filter((source) => !old.has(source.path));
    if (added.length || removed.length) {
      for (const source of prepared.loaded) {
        stmts.deleteLinks.run(source.path);
        for (const link of extractLinks(source, prepared.knownPaths)) {
          stmts.insertLink.run(link.source, link.target, link.kind, link.line);
        }
      }
    }
    const fileCount = countRows(db, "sources");
    const chunkCount = countRows(db, "chunks");
    const linkCount = countRows(db, "links");
    const redactedCount = countRows(db, "sources", "COALESCE(SUM(redacted),0)");
    setMeta(db, {
      builtAt: now,
      fileCount,
      chunkCount,
      linkCount,
      redactedCount,
      skippedCount: prepared.skipped.length,
      mode: "incremental",
    });
    db.exec("COMMIT");
    inTransaction = false;
    db.close();
    return {
      mode: "incremental",
      dbPath,
      files: fileCount,
      chunks: chunkCount,
      links: linkCount,
      redacted: redactedCount,
      skipped: prepared.skipped.length,
      skippedFiles: prepared.skipped.slice(0, 50),
      changed: changed.length,
      removed: removed.length,
      unchanged: prepared.loaded.length - changed.length,
      builtAt: now,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    if (inTransaction) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // ignore rollback errors
      }
    }
    try {
      db.close();
    } catch {
      // ignore close errors
    }
    throw err;
  }
}

function readIndexMeta(dbPath) {
  if (!fs.existsSync(dbPath)) return null;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    return getMeta(db);
  } catch {
    return null;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close errors
      }
    }
  }
}

export function buildIndex(opts = {}) {
  const started = Date.now();
  const root = normalizeRoot(opts.root || process.cwd());
  const env = opts.env || process.env;
  const dbPath = opts.dbPath
    ? path.resolve(opts.dbPath)
    : contextIndexPath(root, env);
  const prepared = prepareSources(root);
  const meta = opts.incremental ? readIndexMeta(dbPath) : null;
  if (
    opts.incremental &&
    meta &&
    meta.format === META_FORMAT &&
    Number(meta.schemaVersion) === CONTEXT_INDEX_SCHEMA_VERSION &&
    meta.root === root
  ) {
    return incrementalBuild(root, dbPath, prepared, started);
  }
  return fullBuild(root, dbPath, prepared, started);
}

function openReadOnly(dbPath) {
  if (!fs.existsSync(dbPath)) {
    throw new Error(
      `context index not found at ${dbPath}; run "node scripts/context-index.mjs build"`
    );
  }
  try {
    return new DatabaseSync(dbPath, { readOnly: true });
  } catch (err) {
    throw new Error(`cannot open context index at ${dbPath}: ${err.message}`);
  }
}

function assertMeta(meta, dbPath) {
  if (meta.format !== META_FORMAT || Number(meta.schemaVersion) !== CONTEXT_INDEX_SCHEMA_VERSION) {
    throw new Error(`context index schema mismatch at ${dbPath}; rebuild the index`);
  }
}

function freshnessFor(root, rel, indexedSha) {
  try {
    const abs = path.join(root, rel);
    const st = fs.lstatSync(abs);
    if (!st.isFile()) {
      return {
        fresh: false,
        indexedSha256: indexedSha,
        currentSha256: null,
        freshness: "not-a-file",
      };
    }
    const current = sha256(fs.readFileSync(abs));
    if (current === indexedSha) {
      return { fresh: true, indexedSha256: indexedSha, currentSha256: current, freshness: "fresh" };
    }
    return {
      fresh: false,
      indexedSha256: indexedSha,
      currentSha256: current,
      freshness: "changed",
    };
  } catch (err) {
    return {
      fresh: false,
      indexedSha256: indexedSha,
      currentSha256: null,
      freshness: err.code === "ENOENT" ? "missing" : "unreadable",
    };
  }
}

function staleForRows(root, rows) {
  return rows
    .map((row) => {
      const fr = freshnessFor(root, row.path, row.sha256);
      if (fr.fresh) return null;
      return {
        path: row.path,
        reason: fr.freshness,
        indexedSha256: fr.indexedSha256,
        currentSha256: fr.currentSha256,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.path.localeCompare(b.path));
}

function normalizeFilter(value) {
  if (value === undefined || value === null) return null;
  let raw = String(value).trim();
  if (!raw) return null;
  raw = raw.replace(/\/\*\*$/, "").replace(/\/?\*$/, "").replace(/\/+$/, "");
  const normalized = normalizeRel(raw);
  if (!normalized) throw new Error(`filter must be a project-relative path prefix: ${value}`);
  return normalized;
}

function ftsQuery(query, mode) {
  const terms = (String(query || "").toLowerCase().match(/[\p{L}\p{N}_]+/gu) || []);
  const unique = [];
  const seen = new Set();
  for (const term of terms) {
    if (seen.has(term)) continue;
    seen.add(term);
    unique.push(term);
    if (unique.length >= 12) break;
  }
  if (!unique.length) return "";
  const joiner = String(mode || "any").toLowerCase() === "all" ? " AND " : " OR ";
  return unique.map((term) => `"${term.replace(/"/g, '""')}"`).join(joiner);
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function citationFor(pathValue, startLine, endLine) {
  return startLine === endLine
    ? `${pathValue}#L${startLine}`
    : `${pathValue}#L${startLine}-${endLine}`;
}

export function searchIndex(opts = {}) {
  const root = normalizeRoot(opts.root || process.cwd());
  const env = opts.env || process.env;
  const dbPath = opts.dbPath
    ? path.resolve(opts.dbPath)
    : contextIndexPath(root, env);
  const query = String(opts.query ?? opts.q ?? "").trim();
  if (!query) throw new Error("query is required");
  const limit = clampInt(opts.limit, 8, 1, 50);
  const filter = normalizeFilter(opts.filter);
  const match = ftsQuery(query, opts.mode);
  if (!match) {
    return {
      schemaVersion: CONTEXT_INDEX_SCHEMA_VERSION,
      query,
      filter: filter || null,
      results: [],
      index: summarizeMeta(readIndexMeta(dbPath)),
    };
  }
  const db = openReadOnly(dbPath);
  try {
    const meta = getMeta(db);
    assertMeta(meta, dbPath);
    let sql = `
      SELECT c.id AS id, c.path AS path, c.start_line AS start_line,
             c.end_line AS end_line, c.heading AS heading, c.text AS text,
             c.tokens AS tokens, s.sha256 AS source_sha256,
             bm25(chunks_fts) AS score
      FROM chunks_fts
      JOIN chunks c ON c.id = chunks_fts.rowid
      JOIN sources s ON s.path = c.path
      WHERE chunks_fts MATCH ?`;
    const params = [match];
    if (filter) {
      sql += " AND (c.path = ? OR c.path LIKE ? ESCAPE '\\')";
      params.push(filter, `${escapeLike(filter)}/%`);
    }
    sql += " ORDER BY bm25(chunks_fts), c.path, c.start_line LIMIT ?";
    params.push(limit);
    const rows = db.prepare(sql).all(...params);
    const cache = new Map();
    const results = rows.map((row) => {
      const pathValue = row.path;
      let fr = cache.get(pathValue);
      if (!fr) {
        fr = freshnessFor(root, pathValue, row.source_sha256);
        cache.set(pathValue, fr);
      }
      return {
        path: pathValue,
        startLine: Number(row.start_line),
        endLine: Number(row.end_line),
        heading: row.heading || "",
        text: row.text,
        tokens: Number(row.tokens),
        score: Number(row.score),
        citation: citationFor(pathValue, Number(row.start_line), Number(row.end_line)),
        fresh: fr.fresh,
        indexedSha256: fr.indexedSha256,
        currentSha256: fr.currentSha256,
        freshness: fr.freshness,
      };
    });
    return {
      schemaVersion: CONTEXT_INDEX_SCHEMA_VERSION,
      query,
      filter: filter || null,
      results,
      index: summarizeMeta(meta),
    };
  } finally {
    db.close();
  }
}

export function contextPack(opts = {}) {
  const root = normalizeRoot(opts.root || process.cwd());
  const env = opts.env || process.env;
  const dbPath = opts.dbPath
    ? path.resolve(opts.dbPath)
    : contextIndexPath(root, env);
  const rawQueries = opts.queries ?? (opts.query !== undefined ? [opts.query] : []);
  const queries = (Array.isArray(rawQueries) ? rawQueries : [rawQueries])
    .map((query) => String(query || "").trim())
    .filter(Boolean);
  if (!queries.length) throw new Error("at least one query is required");
  const budgetTokens = clampInt(opts.budgetTokens ?? opts.budget, 4000, 1, 20000);
  const maxResults = clampInt(opts.maxResults, 12, 1, 40);
  const fused = new Map();
  const queryInfo = [];
  for (const query of queries) {
    const result = searchIndex({
      root,
      env,
      dbPath,
      query,
      limit: Math.max(maxResults * 2, 10),
      filter: opts.filter,
    });
    queryInfo.push({ query, resultCount: result.results.length });
    result.results.forEach((row, index) => {
      const key = row.citation;
      let item = fused.get(key);
      if (!item) {
        item = {
          ...row,
          queries: [],
          rrf: 0,
          bestRank: index + 1,
        };
        fused.set(key, item);
      }
      item.queries.push(query);
      item.bestRank = Math.min(item.bestRank, index + 1);
      item.rrf += 1 / (60 + index + 1);
    });
  }
  const candidates = [...fused.values()].sort(
    (a, b) =>
      b.rrf - a.rrf ||
      a.bestRank - b.bestRank ||
      a.path.localeCompare(b.path) ||
      a.startLine - b.startLine
  );
  const chunks = [];
  let usedTokens = 0;
  let omitted = 0;
  for (const candidate of candidates) {
    if (chunks.length >= maxResults || usedTokens + candidate.tokens > budgetTokens) {
      omitted++;
      continue;
    }
    usedTokens += candidate.tokens;
    chunks.push({
      citation: candidate.citation,
      path: candidate.path,
      startLine: candidate.startLine,
      endLine: candidate.endLine,
      heading: candidate.heading,
      text: candidate.text,
      tokens: candidate.tokens,
      score: candidate.score,
      queries: candidate.queries,
      fresh: candidate.fresh,
      indexedSha256: candidate.indexedSha256,
      currentSha256: candidate.currentSha256,
      freshness: candidate.freshness,
    });
  }
  return {
    schemaVersion: CONTEXT_INDEX_SCHEMA_VERSION,
    dbPath,
    budgetTokens,
    usedTokens,
    remainingTokens: budgetTokens - usedTokens,
    maxResults,
    queries: queryInfo,
    chunks,
    omittedCandidates: omitted,
    index: summarizeMeta(readIndexMeta(dbPath)),
  };
}

function impactTarget(root, target) {
  const raw = String(target || "").trim();
  if (!raw) throw new Error("target is required");
  let rel;
  if (path.isAbsolute(raw)) {
    rel = normalizeRel(path.relative(root, normalizeRoot(raw)).replace(/\\/g, "/"));
  } else {
    rel = normalizeRel(raw);
  }
  if (!rel) throw new Error(`target must be a project-relative path: ${raw}`);
  return rel;
}

function addAdjacent(map, key, value) {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(value);
}

function traverse(start, adjacency, maxDepth) {
  const distance = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const current = queue.shift();
    const depth = distance.get(current);
    if (depth >= maxDepth) continue;
    for (const next of adjacency.get(current) || []) {
      if (distance.has(next)) continue;
      distance.set(next, depth + 1);
      queue.push(next);
      if (distance.size >= MAX_IMPACT_NODES) {
        queue.length = 0;
        break;
      }
    }
  }
  return [...distance.entries()]
    .filter(([key]) => key !== start)
    .map(([key, depth]) => ({ path: key, depth }))
    .sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));
}

export function impactQuery(target, opts = {}) {
  const root = normalizeRoot(opts.root || process.cwd());
  const env = opts.env || process.env;
  const dbPath = opts.dbPath
    ? path.resolve(opts.dbPath)
    : contextIndexPath(root, env);
  const rel = impactTarget(root, target);
  const maxDepth = clampInt(opts.maxDepth ?? opts.depth, 12, 1, MAX_DEPTH);
  const db = openReadOnly(dbPath);
  try {
    const meta = getMeta(db);
    assertMeta(meta, dbPath);
    const sourceRows = db.prepare("SELECT path,sha256 FROM sources").all();
    const edgeRows = db
      .prepare("SELECT source,target,kind,line FROM links ORDER BY source,target,kind,line")
      .all();
    const outgoingMap = new Map();
    const incomingMap = new Map();
    const outgoing = [];
    const incoming = [];
    for (const edge of edgeRows) {
      addAdjacent(outgoingMap, edge.source, edge.target);
      addAdjacent(incomingMap, edge.target, edge.source);
      if (edge.source === rel) {
        outgoing.push({ path: edge.target, kind: edge.kind, line: Number(edge.line) });
      }
      if (edge.target === rel) {
        incoming.push({ path: edge.source, kind: edge.kind, line: Number(edge.line) });
      }
    }
    outgoing.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.kind.localeCompare(b.kind));
    incoming.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.kind.localeCompare(b.kind));
    const staleFiles = staleForRows(root, sourceRows);
    return {
      schemaVersion: CONTEXT_INDEX_SCHEMA_VERSION,
      target: rel,
      direct: { outgoing, incoming },
      reachable: {
        outgoing: traverse(rel, outgoingMap, maxDepth),
        incoming: traverse(rel, incomingMap, maxDepth),
      },
      basis: {
        outgoing: outgoing.filter((edge) => edge.kind === "basis"),
        incoming: incoming.filter((edge) => edge.kind === "basis"),
      },
      stale: staleFiles.length > 0,
      staleFiles: staleFiles.slice(0, 100),
      index: summarizeMeta(meta),
    };
  } finally {
    db.close();
  }
}

export function contextIndexStatus(opts = {}) {
  const root = normalizeRoot(opts.root || process.cwd());
  const env = opts.env || process.env;
  const dbPath = opts.dbPath
    ? path.resolve(opts.dbPath)
    : contextIndexPath(root, env);
  const status = {
    dbPath,
    exists: fs.existsSync(dbPath),
    schemaOk: false,
    rootMatches: false,
    fresh: false,
    stale: false,
    staleCount: 0,
    staleFiles: [],
    builtAt: null,
    files: 0,
    chunks: 0,
    links: 0,
    redactedCount: 0,
    error: null,
  };
  if (!status.exists) {
    status.error = "not built";
    return status;
  }
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const meta = getMeta(db);
    status.schemaOk =
      meta.format === META_FORMAT &&
      Number(meta.schemaVersion) === CONTEXT_INDEX_SCHEMA_VERSION;
    status.rootMatches = meta.root === root;
    status.builtAt = meta.builtAt || null;
    status.files = Number(meta.fileCount || 0);
    status.chunks = Number(meta.chunkCount || 0);
    status.links = Number(meta.linkCount || 0);
    status.redactedCount = Number(meta.redactedCount || 0);
    if (!status.schemaOk || !status.rootMatches) {
      status.stale = true;
      status.error = !status.schemaOk ? "schema mismatch" : "root mismatch";
      return status;
    }
    const rows = db.prepare("SELECT path,sha256 FROM sources").all();
    const prepared = prepareSources(root);
    const current = new Map(prepared.loaded.map((source) => [source.path, source.sha256]));
    const old = new Map(rows.map((row) => [row.path, row.sha256]));
    const changed = [];
    const missing = [];
    const added = [];
    for (const [sourcePath, hash] of old) {
      if (!current.has(sourcePath)) missing.push(sourcePath);
      else if (current.get(sourcePath) !== hash) changed.push(sourcePath);
    }
    for (const sourcePath of current.keys()) {
      if (!old.has(sourcePath)) added.push(sourcePath);
    }
    const staleFiles = [
      ...changed.map((sourcePath) => ({ path: sourcePath, reason: "changed" })),
      ...missing.map((sourcePath) => ({ path: sourcePath, reason: "missing" })),
      ...added.map((sourcePath) => ({ path: sourcePath, reason: "new" })),
    ].sort((a, b) => a.path.localeCompare(b.path));
    status.changed = changed;
    status.missing = missing;
    status.added = added;
    status.staleFiles = staleFiles.slice(0, 50);
    status.staleCount = staleFiles.length;
    status.stale = staleFiles.length > 0;
    status.fresh = !status.stale;
    status.currentFiles = current.size;
    status.skipped = prepared.skipped.length;
    return status;
  } catch (err) {
    status.error = err.message;
    status.fresh = false;
    status.stale = true;
    return status;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close errors
      }
    }
  }
}

function check(condition, message) {
  if (!condition) throw new Error(`context-index check failed: ${message}`);
}

export function runCheck() {
  const started = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-context-index-"));
  const root = path.join(tmp, "project");
  const outsideDir = path.join(tmp, "outside");
  const env = {
    ...process.env,
    FACTORY_CONTEXT_INDEX_DIR: path.join(tmp, "store"),
    FACTORY_CONTEXT_INDEX_DB: "",
  };
  const write = (rel, content) => {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return sha256(Buffer.from(content));
  };
  let checks = 0;
  const assert = (condition, message) => {
    check(condition, message);
    checks++;
  };
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    const outside = path.join(outsideDir, "outside.md");
    fs.writeFileSync(outside, "# Outside\noutsideonly marker\n");
    const helperContent = [
      "export function helper(value) {",
      "  return `handled ${value}`;",
      "}",
      "",
    ].join("\n");
    const helperHash = write("scripts/helper.mjs", helperContent);
    const guideContent = [
      "# Guide",
      "",
      "Intro line for this project.",
      "",
      "## Search",
      "The guide explains context packs and feature routing.",
      "### Hit",
      "Unique token zanzibar appears here.",
      "Basis: `scripts/helper.mjs@" + helperHash + "`.",
      'Credential: api_key = "sk-abcdefghijklmnopqrstuvwxyz012345"',
      'Link: [helper](../scripts/helper.mjs).',
      "",
    ].join("\n");
    const guideHash = write("docs/guide.md", guideContent);
    write(
      "AGENTS.md",
      [
        "# Demo project",
        "Read [the guide](docs/guide.md) before editing. Entry: [app](scripts/app.mjs). Future: [later](docs/future).",
        `Basis: docs/guide.md@${guideHash}.`,
        "",
      ].join("\n")
    );
    write(
      "scripts/app.mjs",
      [
        'import { helper } from "./helper.mjs";',
        'import fs from "node:fs";',
        'export function run() { return helper("pack"); }',
        "",
      ].join("\n")
    );
    write(
      "docs/secret.md",
      [
        "# Secret",
        "-----BEGIN PRIVATE KEY-----",
        "YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=",
        "-----END PRIVATE KEY-----",
        "After key line.",
        "```sh",
        "# not a heading",
        "fenceonly marker",
        "```",
        "",
      ].join("\n")
    );
    write(".github/workflows/ci.yml", "name: ci\non: [push]\n");
    write("notes.txt", "outsideonly not indexed\n");
    write(".git/hidden.md", "# Hidden\noutsideonly\n");
    fs.symlinkSync(outside, path.join(root, "docs/escape.md"));

    const first = buildIndex({ root, env });
    assert(first.mode === "full", "initial build is full");
    assert(first.files === 6, "six indexed text files");
    assert(first.chunks > 0 && first.links > 0, "chunks and links populated");
    assert(first.redacted >= 4, "secret lines were redacted");
    assert(
      first.skippedFiles.some((entry) => entry.path === "docs/escape.md" && entry.reason === "symlink"),
      "symlink skipped"
    );
    const status0 = contextIndexStatus({ root, env });
    assert(status0.exists && status0.schemaOk && status0.rootMatches, "status schema/root match");
    assert(status0.fresh && !status0.stale && status0.staleCount === 0, "fresh after build");
    assert(status0.files === 6 && status0.chunks === first.chunks, "status counts match build");

    const hit = searchIndex({ root, env, query: "zanzibar" });
    assert(hit.results.length === 1, "unique token returns one result");
    const hitResult = hit.results[0];
    assert(hitResult.path === "docs/guide.md" && hitResult.heading === "Hit", "hit heading and path");
    assert(hitResult.citation === "docs/guide.md#L7-11", "line citation spans Hit section");
    assert(hitResult.fresh, "fresh result");
    assert(hitResult.text.includes("[REDACTED"), "credential marker present in chunk");
    assert(!hitResult.text.includes("sk-abcdefghijklmnopqrstuvwxyz012345"), "raw credential absent");
    assert(searchIndex({ root, env, query: "outsideonly" }).results.length === 0, "symlink and ignored file absent");
    assert(searchIndex({ root, env, query: "YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo" }).results.length === 0, "private key body absent");
    const redactedSearch = searchIndex({ root, env, query: "REDACTED" });
    assert(redactedSearch.results.length > 0, "secret page remains searchable via marker");
    assert(
      redactedSearch.results.every((result) => !result.text.includes("BEGIN PRIVATE KEY")),
      "private key header absent"
    );
    const fenceHit = searchIndex({ root, env, query: "fenceonly" });
    assert(
      fenceHit.results.length === 1 && fenceHit.results[0].heading === "Secret",
      "markdown headings inside code fences are ignored"
    );
    assert(
      searchIndex({ root, env, query: "zanzibar routing", mode: "all" }).results.length === 0,
      "all-mode requires every term"
    );
    assert(
      searchIndex({ root, env, query: "zanzibar routing", mode: "any" }).results.length > 0,
      "any-mode accepts one term"
    );
    const filtered = searchIndex({ root, env, query: "handled", filter: "scripts" });
    assert(filtered.results.length > 0, "path filter returns script result");
    assert(filtered.results.every((result) => result.path.startsWith("scripts/")), "path filter applied");
    let invalidFilterRejected = false;
    try {
      searchIndex({ root, env, query: "handled", filter: "../outside" });
    } catch {
      invalidFilterRejected = true;
    }
    assert(invalidFilterRejected, "invalid filter is rejected instead of widening scope");
    assert(searchIndex({ root, env, query: "REDACTED", limit: 1 }).results.length <= 1, "limit applied");

    const impactHelper = impactQuery("scripts/helper.mjs", { root, env });
    assert(!impactHelper.stale && impactHelper.staleFiles.length === 0, "impact fresh initially");
    assert(
      impactHelper.direct.incoming.some((edge) => edge.path === "scripts/app.mjs" && edge.kind === "import"),
      "import edge into helper"
    );
    assert(
      impactHelper.direct.incoming.some((edge) => edge.path === "docs/guide.md" && edge.kind === "link"),
      "markdown link edge into helper"
    );
    assert(
      impactHelper.basis.incoming.some((edge) => edge.path === "docs/guide.md" && edge.kind === "basis"),
      "basis edge into helper"
    );
    assert(
      impactHelper.reachable.incoming.some((entry) => entry.path === "AGENTS.md" && entry.depth === 2),
      "transitive reverse reachability"
    );
    const impactGuide = impactQuery("docs/guide.md", { root, env });
    assert(
      impactGuide.basis.incoming.some((edge) => edge.path === "AGENTS.md") &&
        impactGuide.basis.outgoing.some((edge) => edge.path === "scripts/helper.mjs"),
      "basis edges in both directions"
    );
    assert(
      impactQuery(path.join(root, "scripts/app.mjs"), { root, env }).target === "scripts/app.mjs",
      "absolute target resolves inside root"
    );
    let rejected = false;
    try {
      impactQuery("../outside", { root, env });
    } catch {
      rejected = true;
    }
    assert(rejected, "outside relative target rejected");
    rejected = false;
    try {
      impactQuery(outside, { root, env });
    } catch {
      rejected = true;
    }
    assert(rejected, "outside absolute target rejected");

    const pack = contextPack({
      root,
      env,
      queries: ["zanzibar", "zanzibar"],
      budgetTokens: 2000,
      maxResults: 5,
    });
    assert(pack.chunks.length === 1, "duplicate query does not duplicate chunk");
    assert(pack.chunks[0].citation === hitResult.citation, "pack citation matches search");
    assert(pack.chunks[0].fresh && pack.usedTokens <= pack.budgetTokens, "pack fresh and in budget");
    assert(pack.queries.length === 2 && pack.index && pack.index.files === 6, "pack query and index metadata");
    assert(!pack.chunks[0].text.includes("sk-abcdefghijklmnopqrstuvwxyz012345"), "pack is redacted");
    const tight = contextPack({ root, env, query: "routing", budgetTokens: 1 });
    assert(tight.chunks.length === 0 && tight.usedTokens === 0, "tight budget returns no chunks");
    assert(tight.omittedCandidates > 0, "tight budget reports omitted candidates");

    const noop = buildIndex({ root, env, incremental: true });
    assert(noop.mode === "incremental" && noop.changed === 0 && noop.removed === 0, "incremental no-op");
    assert(noop.builtAt === first.builtAt, "no-op keeps build timestamp");
    assert(noop.chunks === first.chunks && noop.links === first.links, "no-op counts stable");

    write("docs/future.md", "# Future\n\nNew token quokka appears here.\n");
    const statusAdded = contextIndexStatus({ root, env });
    assert(statusAdded.stale && statusAdded.added.includes("docs/future.md"), "new file detected");
    assert(searchIndex({ root, env, query: "quokka" }).results.length === 0, "new file not yet indexed");
    const addedBuild = buildIndex({ root, env, incremental: true });
    assert(addedBuild.mode === "incremental" && addedBuild.changed === 1 && addedBuild.removed === 0, "incremental add");
    assert(addedBuild.files === 7 && addedBuild.unchanged === 6, "incremental add counts");
    assert(searchIndex({ root, env, query: "quokka" }).results.length === 1, "new file searchable after build");
    assert(
      impactQuery("docs/future.md", { root, env }).direct.incoming.some(
        (edge) => edge.path === "AGENTS.md" && edge.kind === "link"
      ),
      "incremental add re-resolves links to a new target"
    );
    assert(contextIndexStatus({ root, env }).fresh, "fresh after incremental add");

    fs.appendFileSync(path.join(root, "scripts/helper.mjs"), '\nexport const version = "v2";\n');
    const statusChanged = contextIndexStatus({ root, env });
    assert(statusChanged.stale && statusChanged.changed.includes("scripts/helper.mjs"), "changed file detected");
    assert(searchIndex({ root, env, query: "version" }).results.length === 0, "changed content not indexed yet");
    assert(impactQuery("scripts/helper.mjs", { root, env }).stale, "impact reports stale source");
    const changedBuild = buildIndex({ root, env, incremental: true });
    assert(changedBuild.mode === "incremental" && changedBuild.changed === 1, "incremental change");
    assert(searchIndex({ root, env, query: "version" }).results.length === 1, "changed content searchable");
    assert(!impactQuery("scripts/helper.mjs", { root, env }).stale, "impact fresh after rebuild");

    fs.rmSync(path.join(root, "docs/guide.md"));
    const statusMissing = contextIndexStatus({ root, env });
    assert(statusMissing.stale && statusMissing.missing.includes("docs/guide.md"), "missing file detected");
    const staleHit = searchIndex({ root, env, query: "zanzibar" });
    assert(staleHit.results.length === 1 && !staleHit.results[0].fresh, "deleted source chunk marked stale");
    assert(staleHit.results[0].freshness === "missing", "deleted source freshness reason");
    const stalePack = contextPack({ root, env, query: "zanzibar" });
    assert(stalePack.chunks.length === 1 && !stalePack.chunks[0].fresh, "pack retains stale marker");
    const staleImpact = impactQuery("scripts/helper.mjs", { root, env });
    assert(staleImpact.stale && staleImpact.staleFiles.some((entry) => entry.path === "docs/guide.md"), "impact stale file listed");
    const removedBuild = buildIndex({ root, env, incremental: true });
    assert(removedBuild.mode === "incremental" && removedBuild.removed === 1 && removedBuild.files === 6, "incremental remove");
    assert(searchIndex({ root, env, query: "zanzibar" }).results.length === 0, "removed chunks deleted");
    assert(contextIndexStatus({ root, env }).fresh, "fresh after incremental remove");

    const corruptPath = path.join(tmp, "corrupt.sqlite");
    fs.writeFileSync(corruptPath, "not a sqlite database");
    const recovered = buildIndex({ root, env, dbPath: corruptPath });
    assert(recovered.mode === "full" && recovered.files === 6, "corrupt index recovered by full rebuild");
    assert(contextIndexStatus({ root, env, dbPath: corruptPath }).fresh, "recovered index healthy");

    return { ok: true, checks, durationMs: Date.now() - started };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const BOOLEAN_FLAGS = new Set(["incremental", "json", "help", "all"]);

function parseArgv(argv) {
  const positionals = [];
  const opts = {};
  const queries = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    let key;
    let value;
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      key = arg.slice(2, eq);
      value = arg.slice(eq + 1);
    } else {
      key = arg.slice(2);
      if (BOOLEAN_FLAGS.has(key)) value = true;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) value = argv[++i];
      else value = true;
    }
    if (key === "query") {
      if (value !== true) queries.push(String(value));
    } else {
      opts[key] = value;
    }
  }
  return { positionals, opts, queries };
}

function usage() {
  console.log(`Usage:
  node scripts/context-index.mjs build [--root DIR] [--db FILE] [--incremental]
  node scripts/context-index.mjs search <query> [--mode any|all] [--limit N] [--filter PREFIX] [--json]
  node scripts/context-index.mjs pack --query TEXT [--query TEXT ...] [--budget N] [--max-results N] [--filter PREFIX] [--json]
  node scripts/context-index.mjs impact <target> [--depth N] [--json]
  node scripts/context-index.mjs status [--root DIR] [--json]
  node scripts/context-index.mjs --check

The index is stored under FACTORY_CONTEXT_INDEX_DIR (default the factory home).
Secrets are redacted before chunks are written; symlinks and ignored directories
are not indexed. Chunks retain project-relative paths and line ranges.`);
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

function main(argv = process.argv.slice(2)) {
  if (argv.includes("--check")) {
    const result = runCheck();
    console.log(`context-index check ok (${result.checks} checks, ${result.durationMs}ms)`);
    return;
  }
  const parsed = parseArgv(argv);
  const opts = parsed.opts;
  if (opts.help || !parsed.positionals.length) {
    usage();
    return;
  }
  const root = opts.root ? path.resolve(String(opts.root)) : process.cwd();
  const env = process.env;
  const dbPath = opts.db ? path.resolve(String(opts.db)) : undefined;
  const command = parsed.positionals[0];
  if (command === "build") {
    const result = buildIndex({ root, env, dbPath, incremental: Boolean(opts.incremental) });
    if (opts.json) printJson(result);
    else {
      console.log(
        `${result.mode} build: ${result.files} files, ${result.chunks} chunks, ${result.links} links, ` +
          `${result.redacted} redacted lines, ${result.changed} changed, ${result.removed} removed, ` +
          `${result.skipped} skipped (${result.durationMs}ms)`
      );
      console.log(result.dbPath);
    }
    return;
  }
  if (command === "search") {
    const query = parsed.positionals[1] || parsed.queries[0] || opts.query;
    const result = searchIndex({
      root,
      env,
      dbPath,
      query,
      mode: opts.mode,
      limit: opts.limit,
      filter: opts.filter,
    });
    if (opts.json) printJson(result);
    else if (!result.results.length) console.log(`no results for "${result.query}"`);
    else {
      for (const row of result.results) {
        console.log(
          `${row.citation} [${row.heading || "no heading"}; ${row.tokens} est tokens; ` +
            `${row.fresh ? "fresh" : "STALE:" + row.freshness}]`
        );
        console.log(`  ${clip(row.text, 240).replace(/\n/g, " ")}`);
      }
    }
    return;
  }
  if (command === "pack") {
    const queries = [...parsed.queries];
    if (parsed.positionals[1]) queries.push(parsed.positionals[1]);
    const result = contextPack({
      root,
      env,
      dbPath,
      queries,
      budgetTokens: opts.budget,
      maxResults: opts["max-results"],
      filter: opts.filter,
    });
    if (opts.json) printJson(result);
    else {
      console.log(
        `# Context pack (${result.chunks.length} chunks; ${result.usedTokens}/${result.budgetTokens} est tokens)`
      );
      for (const chunk of result.chunks) {
        console.log(`\n## ${chunk.citation}${chunk.heading ? ` — ${chunk.heading}` : ""}`);
        if (!chunk.fresh) console.log(`> STALE: ${chunk.freshness}`);
        console.log(chunk.text);
      }
      if (result.omittedCandidates) console.log(`\n(${result.omittedCandidates} candidates omitted)`);
    }
    return;
  }
  if (command === "impact") {
    const result = impactQuery(parsed.positionals[1] || opts.target, {
      root,
      env,
      dbPath,
      maxDepth: opts.depth,
    });
    if (opts.json) printJson(result);
    else {
      console.log(`target: ${result.target}${result.stale ? " (STALE)" : ""}`);
      for (const [label, edges] of [
        ["outgoing", result.direct.outgoing],
        ["incoming", result.direct.incoming],
      ]) {
        console.log(`${label}: ${edges.length}`);
        for (const edge of edges) console.log(`  ${edge.path} [${edge.kind}] line ${edge.line}`);
      }
      console.log(`reachable outgoing: ${result.reachable.outgoing.length}`);
      console.log(`reachable incoming: ${result.reachable.incoming.length}`);
      for (const file of result.staleFiles) console.log(`stale: ${file.path} (${file.reason})`);
    }
    return;
  }
  if (command === "status") {
    const result = contextIndexStatus({ root, env, dbPath });
    if (opts.json) printJson(result);
    else {
      console.log(
        `context index ${result.dbPath}: ${result.exists ? "exists" : "missing"}; ` +
          `schema=${result.schemaOk ? "ok" : "bad"}; ${result.fresh ? "fresh" : "stale"}` +
          `${result.staleCount ? ` (${result.staleCount} stale)` : ""}`
      );
      if (result.error) console.log(`  ${result.error}`);
      for (const file of result.staleFiles) console.log(`  ${file.path} (${file.reason})`);
    }
    return;
  }
  throw new Error(`unknown command: ${command}`);
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    main();
  } catch (err) {
    console.error(`context-index: ${err.message}`);
    process.exitCode = 1;
  }
}
