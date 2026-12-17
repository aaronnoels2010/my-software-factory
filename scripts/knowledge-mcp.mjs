#!/usr/bin/env node
// Read-only stdio MCP server over knowledge/, skills/, runs/ and the repo map.
// Usage:
//   node scripts/knowledge-mcp.mjs           serve on stdin/stdout
//   node scripts/knowledge-mcp.mjs --check   run the self test
// Design: runs/20261209-knowledge-mcp/DESIGN.md, runs/20261209-repo-map/DESIGN.md

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import readline from "node:readline";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { remember, recall, addContext, searchContext, getContext, addTodo, listTodos, updateTodo, removeTodo, addGoal, listGoals, updateGoal, removeGoal, MEMORY_KINDS, MEMORY_SCOPES, TODO_STATUSES, GOAL_STATUSES } from "./workspace-store.mjs";
import { buildStatus } from "./status.mjs";
import { recordEvidence, listEvidence, computeRollup, readEvidence, adviceFromLedger } from "./evidence.mjs";
import { buildIndex, searchIndex, contextPack, impactQuery, contextIndexStatus } from "./context-index.mjs";

const SERVER_NAME = "factory-knowledge";
const SERVER_VERSION = "1.6.0";
const SUPPORTED_PROTOCOLS = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];
const GATES = ["plan", "protection", "evidence", "second-opinion", "report"];
const SCOPES = ["all", "modules", "decisions", "skills", "runs", "facets"];
const KINDS = ["page", "skill", "run"];
const CONFIG_NAME = ".repo-map.jsonc";
const STOP_WORDS = new Set(
  "a an and are as at be by do does did for from has have had how in is it its of on or that the this to was were what when where which who why with live lives".split(
    " "
  )
);

const root = process.cwd();
const cache = new Map();

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Files

function realpathOrNull(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

function isInside(base, target) {
  const rel = path.relative(base, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function splitRow(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function isSeparator(cells) {
  return cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c));
}

function kindOf(rel, rootDir) {
  const top = rel.split("/")[0];
  if (top === "knowledge") return "page";
  if (top === "skills") return "skill";
  if (top === "runs") return "run";
  if (rootDir) {
    const map = mapFolderOf(rootDir);
    if (map && (rel === map || rel.startsWith(`${map}/`))) return "page";
  }
  return "other";
}

function parseFrontmatter(text) {
  if (!text.startsWith("---")) return {};
  const end = text.indexOf("\n---", 3);
  if (end === -1) return {};
  const out = {};
  for (const line of text.slice(3, end).split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
  }
  return out;
}

function safeFile(workRoot, rel) {
  if (typeof rel !== "string" || path.isAbsolute(rel)) return null;
  const real = realpathOrNull(path.resolve(workRoot, rel));
  const base = realpathOrNull(workRoot) || workRoot;
  if (!real || !isInside(base, real)) return null;
  try {
    if (!fs.statSync(real).isFile()) return null;
  } catch {
    return null;
  }
  return real;
}

function readTextSafe(workRoot, rel) {
  const real = safeFile(workRoot, rel);
  if (!real) return null;
  try {
    return fs.readFileSync(real, "utf8");
  } catch {
    return null;
  }
}

function parseBasis(text) {
  const lines = text.split(/\r?\n/);
  let raw = null;
  for (const line of lines) if (/^Basis:/i.test(line.trim())) raw = line.trim();
  if (!raw) return { present: false, line: null, pairs: [] };
  const body = raw.replace(/^Basis:\s*/i, "").trim();
  const pairs = body
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = entry.match(/^(.+)@([0-9a-fA-F]{12})$/);
      return m
        ? { raw: entry, path: m[1], hash: m[2].toLowerCase() }
        : { raw: entry, path: entry, hash: null };
    });
  if (pairs.length === 0) {
    return { present: true, line: raw, pairs: [{ raw: "(empty Basis line)", path: "", hash: null }] };
  }
  return { present: true, line: raw, pairs };
}

function hashContent(workRoot, content) {
  const isGit = fs.existsSync(path.join(workRoot, ".git"));
  const h = isGit
    ? crypto.createHash("sha1").update(`blob ${content.length}\0`)
    : crypto.createHash("sha256");
  return h.update(content).digest("hex");
}

// git hashes the LF form of a text file. A checkout with core.autocrlf (Windows) holds CRLF.
function lfForm(content) {
  if (content.includes(0) || !content.includes("\r\n")) return content;
  return Buffer.from(content.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
}

function basisVerdict(workRoot, pair) {
  if (!pair.hash || pair.hash.length !== 12) return "missing";
  const real = safeFile(workRoot, pair.path);
  if (!real) return "missing";
  let content;
  try {
    content = fs.readFileSync(real);
  } catch {
    return "missing";
  }
  const matches = (bytes) => hashContent(workRoot, bytes).slice(0, 12) === pair.hash;
  return matches(content) || matches(lfForm(content)) ? "fresh" : "stale";
}

function worstVerdict(rootDir, record) {
  if (record.kind !== "page" || !record.basisPresent) return "n/a";
  if (record.basisPairs.length === 0) return "missing";
  const verdicts = record.basisPairs.map((p) => basisVerdict(rootDir, p));
  if (verdicts.includes("missing")) return "missing";
  if (verdicts.includes("stale")) return "stale";
  return "fresh";
}

function walk(rootDir, rel, files, warnings, seen, deferred, deferSymlinks) {
  const abs = path.join(rootDir, rel);
  const realDir = realpathOrNull(abs);
  if (!realDir) {
    warnings.push(`${rel}: cannot resolve folder`);
    return;
  }
  if (seen.has(realDir)) {
    warnings.push(`${rel}: directory cycle or shared target`);
    return;
  }
  seen.add(realDir);

  let entries;
  try {
    entries = fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    if (rel) warnings.push(`${rel}: cannot read folder`);
    return;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "TO-READ.md") continue;
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    const childAbs = path.join(rootDir, childRel);
    const lstat = (() => {
      try {
        return fs.lstatSync(childAbs);
      } catch {
        return null;
      }
    })();
    if (!lstat) continue;

    let stat = lstat;
    let linkTarget = null;
    if (lstat.isSymbolicLink()) {
      const real = realpathOrNull(childAbs);
      if (!real || !isInside(realpathOrNull(rootDir) || rootDir, real)) {
        warnings.push(`${childRel}: symlink leaves the repo root`);
        continue;
      }
      linkTarget = real;
      stat = (() => {
        try {
          return fs.statSync(real);
        } catch {
          return null;
        }
      })();
      if (!stat) continue;
    }

    if (stat.isDirectory()) {
      if (entry.name.startsWith("_")) continue;
      if (linkTarget && deferSymlinks) {
        deferred.push({ rel: childRel, real: linkTarget });
        continue;
      }
      walk(rootDir, childRel, files, warnings, seen, deferred, deferSymlinks);
    } else if (stat.isFile() && entry.name.endsWith(".md")) {
      files.push(childRel);
    }
  }
}

function readRecord(rootDir, rel) {
  const real = safeFile(rootDir, rel);
  if (!real) return null;
  let stat;
  try {
    stat = fs.statSync(real);
  } catch {
    return null;
  }
  const key = `${path.resolve(rootDir)}\0${rel}`;
  const hit = cache.get(key);
  if (
    hit &&
    hit.mtimeMs === stat.mtimeMs &&
    hit.ctimeMs === stat.ctimeMs &&
    hit.ino === stat.ino &&
    hit.size === stat.size
  ) {
    return hit.record;
  }

  let text;
  try {
    text = fs.readFileSync(real, "utf8");
  } catch {
    return null;
  }
  const lines = text.split(/\r?\n/);
  const headings = [];
  let title = path.basename(rel, ".md");
  for (const line of lines) {
    const m = line.match(/^#+\s+(.+?)\s*$/);
    if (m) {
      headings.push(m[1]);
      if (line.startsWith("# ") && title === path.basename(rel, ".md")) title = m[1];
    }
  }
  const frontmatter = parseFrontmatter(text);
  const basis = parseBasis(text);
  const record = {
    rel,
    abs: real,
    kind: kindOf(rel, rootDir),
    title,
    headings,
    frontmatter,
    description: frontmatter.description || "",
    text,
    lines,
    basisPresent: basis.present,
    basisLine: basis.line,
    basisPairs: basis.pairs,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
  };
  cache.set(key, {
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
    ino: stat.ino,
    size: stat.size,
    record,
  });
  return record;
}

function scan(rootDir, warnings) {
  const files = [];
  const seen = new Set();
  const deferred = [];
  const base = realpathOrNull(rootDir) || rootDir;
  // Canonical folders first, so an alias cannot hide the real tree.
  for (const top of ["skills", "runs", "knowledge"]) {
    const abs = path.join(rootDir, top);
    const real = realpathOrNull(abs);
    if (!real) {
      if (top === "knowledge") warnings.push("knowledge: missing folder");
      continue;
    }
    if (!isInside(base, real)) {
      warnings.push(`${top}: leaves the repo root`);
      continue;
    }
    const lstat = (() => {
      try {
        return fs.lstatSync(abs);
      } catch {
        return null;
      }
    })();
    const stat = (() => {
      try {
        return fs.statSync(real);
      } catch {
        return null;
      }
    })();
    if (!lstat || !stat) continue;
    if (lstat.isSymbolicLink()) {
      if (stat.isDirectory()) deferred.push({ rel: top, real });
      continue;
    }
    if (!stat.isDirectory()) continue;
    walk(rootDir, top, files, warnings, seen, deferred, true);
  }
  // A configured map folder outside the three trees must be indexed too.
  const mapFolder = mapFolderOf(rootDir);
  if (mapFolder && !["skills", "runs", "knowledge"].some((top) => mapFolder === top || mapFolder.startsWith(`${top}/`))) {
    const abs = path.join(rootDir, mapFolder);
    const real = realpathOrNull(abs);
    if (!real) {
      warnings.push(`${mapFolder}: map folder is absent`);
    } else if (isInside(base, real)) {
      walk(rootDir, mapFolder, files, warnings, seen, deferred, true);
    } else {
      warnings.push(`${mapFolder}: map folder leaves the repo root`);
    }
  }
  // Alias pass: index a symlinked tree only when canonical paths missed it.
  for (const item of deferred) {
    const real = realpathOrNull(path.join(rootDir, item.rel));
    if (!real || seen.has(real)) continue;
    walk(rootDir, item.rel, files, warnings, seen, deferred, false);
  }

  const prefix = `${path.resolve(rootDir)}\0`;
  const present = new Set(files.map((rel) => `${prefix}${rel}`));
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix) && !present.has(key)) cache.delete(key);
  }

  const records = [];
  for (const rel of files) {
    const record = readRecord(rootDir, rel);
    if (record) records.push(record);
    else warnings.push(`${rel}: cannot read file`);
  }
  return records;
}

// ---------------------------------------------------------------------------
// MAP.md tables

function parseTable(text, expected) {
  const lines = text.split(/\r?\n/);
  const first = expected[0];
  const start = lines.findIndex((line) => {
    const t = line.trim();
    if (!t.startsWith("|")) return false;
    const cells = splitRow(t);
    return cells.length > 0 && cells[0].toLowerCase() === first.toLowerCase();
  });
  if (start === -1) return { error: "header not found" };
  const header = splitRow(lines[start].trim());
  if (header.length !== expected.length) {
    return { error: `header must have ${expected.length} columns` };
  }
  for (let i = 0; i < expected.length; i++) {
    if (header[i].toLowerCase() !== expected[i].toLowerCase()) {
      return { error: `header column ${i + 1} must be "${expected[i]}"` };
    }
  }
  const sepLine = lines[start + 1] ? lines[start + 1].trim() : "";
  if (!sepLine.startsWith("|")) return { error: "separator missing" };
  const sep = splitRow(sepLine);
  if (sep.length !== header.length || !isSeparator(sep)) {
    return { error: "separator malformed" };
  }
  const rows = [];
  const bad = [];
  for (let i = start + 2; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t.startsWith("|")) break;
    const cells = splitRow(t);
    if (isSeparator(cells)) continue;
    if (cells.length !== header.length) {
      bad.push({ line: i + 1, columns: cells.length });
      continue;
    }
    rows.push(cells);
  }
  return { rows, bad };
}

function field(text, label) {
  if (!text) return undefined;
  const line = text
    .split(/\r?\n/)
    .find((l) => l.trim().toLowerCase().startsWith(label.toLowerCase() + ":"));
  return line ? line.slice(line.indexOf(":") + 1).trim() : undefined;
}

function stripTicks(value) {
  return (value || "").replace(/`/g, "").trim();
}

function mapModules(mapText, warnings) {
  if (mapText === null) {
    warnings.push("knowledge/MAP.md: missing");
    return [];
  }
  const table = parseTable(mapText, ["Module", "Owns", "Entry point", "Page"]);
  if (table.error) {
    warnings.push(`knowledge/MAP.md: module table ${table.error}`);
    return [];
  }
  for (const row of table.bad) {
    warnings.push(`knowledge/MAP.md: module row at line ${row.line} has ${row.columns} columns`);
  }
  return table.rows.map((cells) => {
    const page = stripTicks(cells[3]);
    return {
      name: cells[0],
      entry: stripTicks(cells[2]),
      page: page.startsWith("knowledge/") ? page : `knowledge/${page}`,
    };
  });
}

function mapDecisions(mapText, warnings) {
  if (mapText === null) return [];
  const table = parseTable(mapText, ["Id", "Decision", "Status"]);
  if (table.error) {
    warnings.push(`knowledge/MAP.md: decision table ${table.error}`);
    return [];
  }
  for (const row of table.bad) {
    warnings.push(`knowledge/MAP.md: decision row at line ${row.line} has ${row.columns} columns`);
  }
  return table.rows.map((cells) => ({ id: cells[0], title: cells[1], status: cells[2] }));
}

function mapSkills(records) {
  return records
    .filter((r) => /^skills\/[^/]+\/SKILL\.md$/.test(r.rel))
    .map((r) => {
      const folder = r.rel.split("/")[1];
      const description = r.description || "";
      const at = description.search(/use when/i);
      return {
        name: r.frontmatter.name || folder,
        trigger: at >= 0 ? description.slice(at).trim() : description,
      };
    });
}

function parseGates(runText) {
  return (runText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|"))
    .map(splitRow)
    .filter((cells) => cells.length >= 3 && GATES.includes(cells[0].toLowerCase()))
    .map((cells) => ({
      gate: cells[0].toLowerCase(),
      result: (cells[1] || "").toLowerCase(),
      evidence: cells[2],
    }));
}

function mapRuns(rootDir) {
  const dir = path.join(rootDir, "runs");
  const real = realpathOrNull(dir);
  const base = realpathOrNull(rootDir) || rootDir;
  if (!real || !isInside(base, real)) return [];
  let entries;
  try {
    entries = fs.readdirSync(real, { withFileTypes: true });
  } catch {
    return [];
  }
  const runs = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
    const base = `runs/${entry.name}`;
    const brief = readTextSafe(rootDir, `${base}/BRIEF.md`);
    const run = readTextSafe(rootDir, `${base}/RUN.md`);
    if (brief === null && run === null) continue;
    const byGate = new Map();
    for (const gate of parseGates(run)) byGate.set(gate.gate, gate);
    const passed = [...byGate.values()].filter((g) => g.result === "pass").length;
    const complete = GATES.every((name) => byGate.get(name)?.result === "pass");
    runs.push({
      id: entry.name,
      type: field(brief || "", "Type") || "unknown",
      level: field(brief || "", "Level") || "unknown",
      status: complete ? "done" : "open",
      gates: `${passed}/${GATES.length}`,
    });
  }
  return runs;
}

function buildMap(workRoot, scope = "all") {
  const warnings = [];
  const records = scan(workRoot, warnings);
  const mapText = readTextSafe(workRoot, "knowledge/MAP.md");
  const result = { workspace: path.basename(workRoot) };

  const modules = mapModules(mapText, warnings);
  const decisions = mapDecisions(mapText, warnings);
  const skills = mapSkills(records);
  const runs = mapRuns(workRoot);
  const stale = [];
  for (const record of records) {
    if (record.kind !== "page") continue;
    for (const pair of record.basisPairs) {
      const verdict = basisVerdict(workRoot, pair);
      if (verdict !== "fresh") stale.push({ page: record.rel, basis: pair.raw, verdict });
    }
  }

  if (scope === "all" || scope === "modules") result.modules = modules;
  if (scope === "all" || scope === "decisions") result.decisions = decisions;
  if (scope === "all" || scope === "skills") result.skills = skills;
  if (scope === "all" || scope === "runs") result.runs = runs;
  const config = loadMapConfig(workRoot);
  if (config && (scope === "all" || scope === "facets")) {
    const { facets, partial } = mapFacets(workRoot, config, warnings);
    if (facets) result.facets = facets;
    result.partial = partial;
  }
  const fault = mapConfigFault(workRoot);
  if (fault) warnings.push(fault);
  result.stale = stale;
  result.warnings = warnings;
  return result;
}

// ---------------------------------------------------------------------------
// Search

function tokenize(query) {
  return [
    ...new Set(
      query
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    ),
  ];
}

function termCount(text, terms) {
  if (!text) return 0;
  const lower = text.toLowerCase();
  let n = 0;
  for (const term of terms) if (lower.includes(term)) n++;
  return n;
}

function scoreRecord(record, query, base, extra) {
  const weigh = (text, factor) =>
    termCount(text, base) * factor + termCount(text, extra) * factor * 0.25;
  let score = 0;
  score += weigh(record.title, 5);
  score += weigh(record.rel, 4);
  score += weigh(record.headings.join(" "), 3);
  score += weigh(record.description, 3);
  score += weigh(record.text, 1);
  if (record.text.toLowerCase().includes(query.toLowerCase())) score += 6;
  return score;
}

function frontmatterEnd(record) {
  if (!record.text.startsWith("---")) return 0;
  const close = record.lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  return close === -1 ? 0 : close + 1;
}

function bestLine(record, terms, extra = []) {
  const metadata = frontmatterEnd(record);
  const scan = (words) => {
    if (words.length === 0) return null;
    let best = null;
    record.lines.forEach((text, index) => {
      const trimmed = text.trim();
      if (!trimmed || trimmed === "---") return;
      let hits = termCount(text, words);
      if (hits > 0 && index >= metadata) hits *= 2;
      if (hits > 0 && (!best || hits > best.hits)) best = { line: index + 1, text, hits };
    });
    return best;
  };
  const hit = scan(terms) || scan(extra);
  if (hit) return { line: hit.line, text: hit.text.trim().slice(0, 240) };
  const first = record.lines.findIndex((line, index) => index >= metadata && line.trim() && line.trim() !== "---");
  const at = first === -1 ? 0 : first;
  return { line: at + 1, text: (record.lines[at] || "").trim().slice(0, 240) };
}

function searchRepo(workRoot, query, kind, limit, terms) {
  const warnings = [];
  const records = scan(workRoot, warnings);
  const base = terms ? terms.base : tokenize(query);
  const extra = terms ? terms.extra : [];
  const scored = [];
  for (const record of records) {
    if (kind && record.kind !== kind) continue;
    const score = scoreRecord(record, query, base, extra);
    if (score <= 0) continue;
    scored.push({ record, score });
  }
  scored.sort((a, b) => b.score - a.score || a.record.rel.localeCompare(b.record.rel));
  const results = scored.slice(0, limit).map(({ record, score }) => {
    const line = bestLine(record, base, extra);
    return {
      path: record.rel,
      kind: record.kind,
      title: record.title,
      line: line.line,
      text: line.text,
      verdict: worstVerdict(workRoot, record),
      score: Math.round(score * 10) / 10,
    };
  });
  if (results.length === 0) {
    return {
      results,
      warnings,
      hint:
        "No page, skill or run matched. Search the repo with `rg`, or add a knowledge page when the answer is missing.",
    };
  }
  return { results, warnings };
}

// ---------------------------------------------------------------------------
// Repo map

function stripJsonc(text) {
  let out = "";
  let i = 0;
  let inString = false;
  let escaped = false;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      i += 1;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      i += 1;
      continue;
    }
    if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (c === "/" && n === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

function globToRegExp(glob) {
  const escape = (c) => (/[.*+?^${}()|[\]\\]/.test(c) ? `\\${c}` : c);
  let source = glob.endsWith("/") ? `${glob}**` : glob;
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === "*" && source[i + 1] === "*") {
      if (source[i + 2] === "/") {
        out += "(?:.*/)?";
        i += 3;
        continue;
      }
      out += ".*";
      i += 2;
      continue;
    }
    if (c === "*") {
      out += "[^/]*";
      i += 1;
      continue;
    }
    if (c === "?") {
      out += "[^/]";
      i += 1;
      continue;
    }
    if (c === "[") {
      const end = source.indexOf("]", i);
      if (end !== -1) {
        let body = source.slice(i + 1, end);
        const negated = body.startsWith("!") || body.startsWith("^");
        if (negated) body = body.slice(1);
        out += `[${negated ? "^" : ""}${body.replace(/\\/g, "\\\\").replace(/\]/g, "\\]")}]`;
        i = end + 1;
        continue;
      }
    }
    if (c === "{") {
      const end = source.indexOf("}", i);
      if (end !== -1) {
        out += `(?:${source.slice(i + 1, end).split(",").map((p) => p.split("").map(escape).join("")).join("|")})`;
        i = end + 1;
        continue;
      }
    }
    out += escape(c);
    i += 1;
  }
  return new RegExp(`^${out}$`);
}

const compileGlobs = (globs) => globs.map((glob) => globToRegExp(glob));

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const mapFolderCache = new Map();

function mapFolderOf(workRoot) {
  const at = path.join(workRoot, CONFIG_NAME);
  let stamp = "missing";
  try {
    const stat = fs.statSync(at);
    stamp = `${stat.mtimeMs}:${stat.size}`;
  } catch {
    stamp = "missing";
  }
  const entry = mapFolderCache.get(workRoot);
  if (entry && entry.stamp === stamp) return entry.map;
  const config = loadMapConfig(workRoot);
  const map = config ? config.map : null;
  mapFolderCache.set(workRoot, { stamp, map });
  return map;
}

function mapConfigFault(workRoot) {
  const at = path.join(workRoot, CONFIG_NAME);
  if (!fs.existsSync(at)) return null;
  let parsed;
  try {
    parsed = JSON.parse(stripJsonc(fs.readFileSync(at, "utf8")));
  } catch (error) {
    return `${CONFIG_NAME}: ${error.message}`;
  }
  if (!isPlainObject(parsed)) return `${CONFIG_NAME}: must hold one JSON object`;
  if (!Array.isArray(parsed.code) || parsed.code.length === 0) return `${CONFIG_NAME}: "code" must be a non-empty array`;
  if (parsed.code.some((g) => typeof g !== "string")) return `${CONFIG_NAME}: "code" must hold glob strings`;
  if (parsed.ignore !== undefined && !Array.isArray(parsed.ignore)) return `${CONFIG_NAME}: "ignore" must be an array`;
  if (parsed.cap !== undefined && !isPlainObject(parsed.cap)) return `${CONFIG_NAME}: "cap" must be an object`;
  if (parsed.facets !== undefined && !isPlainObject(parsed.facets)) return `${CONFIG_NAME}: "facets" must be an object`;
  if (parsed.synonyms !== undefined && !isPlainObject(parsed.synonyms)) {
    return `${CONFIG_NAME}: "synonyms" must be an object`;
  }
  for (const [key, value] of Object.entries(parsed.synonyms || {})) {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      return `${CONFIG_NAME}: synonym "${key}" must be an array of strings`;
    }
  }
  if (parsed.map !== undefined && typeof parsed.map !== "string") return `${CONFIG_NAME}: "map" must be a string`;
  return null;
}

function loadMapConfig(workRoot) {
  if (mapConfigFault(workRoot)) return null;
  const at = path.join(workRoot, CONFIG_NAME);
  if (!fs.existsSync(at)) return null;
  const parsed = JSON.parse(stripJsonc(fs.readFileSync(at, "utf8")));
  return {
    map: parsed.map || ".repo-map",
    code: parsed.code,
    ignore: [
      "**/.git/**",
      "**/node_modules/**",
      "**/vendor/**",
      "**/dist/**",
      "**/build/**",
      "**/.repo-map/**",
      ...(parsed.ignore || []),
    ],
    cap: { pages: 8, rows: 200, aiFiles: 200, ...(parsed.cap || {}) },
    facets: parsed.facets || {},
    synonyms: parsed.synonyms || {},
  };
}

function countTableRows(text) {
  let n = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("|")) continue;
    const cells = splitRow(line);
    if (cells.length < 3) continue;
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (cells[0].toLowerCase() === "location") continue;
    if (cells[0] === "-") continue;
    n += 1;
  }
  return n;
}

function mapFacets(workRoot, config, warnings) {
  if (!config) return { partial: false };
  const facets = [];
  for (const name of Object.keys(config.facets)) {
    const rel = `${config.map}/${name}.md`;
    const text = readTextSafe(workRoot, rel);
    if (text === null) {
      warnings.push(`${rel}: no facet page - run the repo map scan`);
      continue;
    }
    const basis = parseBasis(text);
    const verdicts = basis.pairs.map((pair) => basisVerdict(workRoot, pair));
    const verdict =
      verdicts.length === 0
        ? "missing"
        : verdicts.includes("missing")
          ? "missing"
          : verdicts.includes("stale")
            ? "stale"
            : "fresh";
    facets.push({ name, page: rel, rows: countTableRows(text), verdict });
    if (countTableRows(text) === 0) warnings.push(`${rel}: the facet page has 0 rows - run the repo map scan`);
  }
  const todo = readTextSafe(workRoot, `${config.map}/TO-READ.md`) || "";
  const m = todo.match(/Files:\s*(\d+)\s+of\s+(\d+)/);
  return { facets, partial: Boolean(m) && Number(m[1]) < Number(m[2]) };
}

function walkCode(workRoot, config) {
  const ignore = compileGlobs(config.ignore);
  const include = compileGlobs(config.code);
  const out = [];
  const visit = (rel) => {
    let entries;
    try {
      entries = fs.readdirSync(path.join(workRoot, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (ignore.some((re) => re.test(child) || re.test(`${child}/x`))) continue;
        visit(child);
        continue;
      }
      if (!entry.isFile()) continue;
      if (ignore.some((re) => re.test(child))) continue;
      if (!include.some((re) => re.test(child))) continue;
      out.push(child);
    }
  };
  visit("");
  return out.sort();
}

function queryTerms(query, config) {
  const base = tokenize(query);
  const extra = new Set();
  if (config) {
    for (const term of base) {
      for (const synonym of config.synonyms[term] || []) {
        for (const part of tokenize(synonym)) if (!base.includes(part)) extra.add(part);
      }
    }
  }
  return { base, extra: [...extra] };
}

function nameTerms(rel) {
  return rel
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

function searchNames(workRoot, config, terms, query, limit) {
  const scored = [];
  for (const rel of walkCode(workRoot, config)) {
    const parts = nameTerms(rel);
    let hits = 0;
    for (const term of terms) {
      if (parts.some((p) => p.includes(term) || term.includes(p))) hits += 1;
    }
    if (hits === 0) continue;
    let score = hits * 3;
    if (rel.toLowerCase().includes(query.toLowerCase())) score += 6;
    scored.push({ rel, score });
  }
  scored.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
  return scored.slice(0, limit).map(({ rel, score }) => ({
    path: rel,
    kind: "code",
    title: rel.split("/").pop(),
    line: 0,
    text: rel,
    verdict: "n/a",
    score,
    tier: 1,
  }));
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function searchBodies(workRoot, config, terms, limit) {
  if (!config || terms.length === 0) return { results: [], truncated: false };
  const include = compileGlobs(config.code);
  const ignore = compileGlobs(config.ignore);
  const pattern = terms.map(escapeRegex).join("|");
  const args = ["--json", "-i", "-m", "1", "--no-messages"];
  for (const glob of config.code) args.push("-g", glob);
  for (const glob of config.ignore) args.push("-g", `!${glob}`);
  args.push("-e", pattern, ".");
  const rg = spawnSync("rg", args, { cwd: workRoot, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const results = [];
  if (!rg.error && (rg.status === 0 || rg.status === 1)) {
    const files = new Set();
    let bytes = 0;
    let truncated = false;
    for (const line of (rg.stdout || "").split(/\r?\n/)) {
      if (!line) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.type !== "match") continue;
      const rel = path
        .relative(workRoot, path.resolve(workRoot, event.data.path.text))
        .split(path.sep)
        .join("/");
      if (!include.some((re) => re.test(rel))) continue;
      if (ignore.some((re) => re.test(rel))) continue;
      files.add(rel);
      bytes += (event.data.lines.text || "").length;
      if (files.size > config.cap.aiFiles || bytes > 30 * 1024 * 1024) {
        truncated = true;
        break;
      }
      results.push(bodyResult(rel, event.data.line_number, (event.data.lines.text || "").trim()));
      if (results.length >= limit) break;
    }
    return { results, truncated };
  }
  let truncated = false;
  let bytes = 0;
  for (const rel of walkCode(workRoot, config)) {
    if (results.length >= limit) break;
    if (bytes > 30 * 1024 * 1024) {
      truncated = true;
      break;
    }
    let text;
    try {
      text = fs.readFileSync(path.join(workRoot, rel), "utf8");
    } catch {
      continue;
    }
    bytes += text.length;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (!terms.some((term) => lines[i].toLowerCase().includes(term))) continue;
      if (results.length >= config.cap.aiFiles) return { results, truncated: true };
      results.push(bodyResult(rel, i + 1, lines[i].trim()));
      break;
    }
  }
  return { results, truncated };
}

function bodyResult(rel, line, text) {
  return {
    path: rel,
    kind: "code",
    title: rel.split("/").pop(),
    line,
    text: text.slice(0, 240),
    verdict: "n/a",
    score: 2,
    tier: 2,
  };
}

function searchTiered(workRoot, query, kind, limit, forcedTier) {
  const fault = mapConfigFault(workRoot);
  const config = fault ? null : loadMapConfig(workRoot);
  const { base, extra } = queryTerms(query, config);
  const terms = [...base, ...extra];
  const mode = forcedTier === undefined ? "auto" : String(forcedTier);
  const results = [];
  const warnings = [];
  if (fault) warnings.push(fault);
  let tier = 0;
  let truncated = false;
  let hint;

  if (mode === "auto" || mode === "0") {
    const pageReply = searchRepo(workRoot, query, kind, limit, { base, extra });
    warnings.push(...pageReply.warnings);
    results.push(...pageReply.results.map((result) => ({ ...result, tier: 0 })));
    hint = pageReply.hint;
  }

  if (config && !kind && terms.length && limit - results.length > 0) {
    if (mode === "1" || (mode === "auto" && results.length === 0)) {
      tier = Math.max(tier, 1);
      results.push(...searchNames(workRoot, config, terms, query, limit - results.length));
    }
  }

  const wantsBodies =
    mode === "2" || (mode === "auto" && results.length === 0 && config && !kind && terms.length > 0);
  if (wantsBodies && limit - results.length > 0) {
    tier = 2;
    const bodies = searchBodies(workRoot, config, terms, limit - results.length);
    results.push(...bodies.results);
    truncated = bodies.truncated;
  }

  const seen = new Set();
  const merged = results.filter((result) => {
    if (seen.has(result.path)) return false;
    seen.add(result.path);
    return true;
  });
  const reply = { results: merged.slice(0, limit), tier, warnings };
  if (truncated) reply.truncated = true;
  if (reply.results.length === 0) {
    reply.hint =
      hint ||
      "No page, skill, run or code name matched. Search the repo with `rg`, or add a knowledge page when the answer is missing.";
  }
  return reply;
}

// ---------------------------------------------------------------------------
// Tools

const TOOLS = [
  {
    name: "map",
    description:
      "Orient in this repo. Returns modules, decisions, skills, runs, repo-map facets and stale pages as pointers and counts, not page bodies.",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: SCOPES, description: 'Limit the groups. Default "all".' },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search",
    description:
      "Answer where a behavior lives. Tier 0 ranks knowledge pages, skills and runs. Tier 1 matches code paths and names. Tier 2 reads code bodies when the first tiers miss. Each hit is marked fresh, stale or missing.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2 },
        kind: { type: "string", enum: KINDS, description: "Limit tier 0 to one record kind." },
        limit: { type: "integer", minimum: 1, maximum: 10, default: 5 },
        tier: { type: "integer", enum: [0, 1, 2], description: "Force a search tier. Omit to let the server choose." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "status",
    description:
      "Return one compact factory status: open goals and todos for the current folder, memory and digest state, recent context, stale knowledge pages and install health.",
    inputSchema: {
      type: "object",
      properties: {
        includeInstall: { type: "boolean", description: "Run the doctor checks. Default true." },
        includeKnowledge: { type: "boolean", description: "Scan knowledge Basis hashes. Default true." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "remember",
    description:
      "Store one durable memory entry across sessions and agents. Use scope global for user preferences and general facts, project for facts tied to the current folder. Never store secrets.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", minLength: 1 },
        kind: { type: "string", enum: MEMORY_KINDS },
        scope: { type: "string", enum: MEMORY_SCOPES },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "recall",
    description:
      "Search persistent memory from earlier sessions and other agents. Returns compact entries from global memory and the current project.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        scope: { type: "string", enum: ["all", ...MEMORY_SCOPES] },
        kind: { type: "string", enum: MEMORY_KINDS },
        limit: { type: "integer", minimum: 1, maximum: 20, default: 5 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "context_add",
    description:
      "Store long text or command output outside the context window. Returns a bounded preview and an id for context_search and context_get.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", minLength: 1 },
        label: { type: "string" },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "context_search",
    description:
      "Search stored context entries by query. Returns bounded matching lines with line numbers.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2 },
        id: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 10, default: 5 },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "context_get",
    description: "Read a bounded line range of one stored context entry.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1 },
        offset: { type: "integer", minimum: 1, default: 1 },
        lines: { type: "integer", minimum: 1, maximum: 200, default: 60 },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "todo_add",
    description:
      "Add one todo item for the current project. Todos persist across sessions and agents, so a later session can pick up unfinished work.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1 },
        note: { type: "string" },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "todo_list",
    description:
      "List todos for the current project. Defaults to open items (pending, in_progress, blocked), ordered in_progress first. Use status all for history.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "all", ...TODO_STATUSES] },
        allProjects: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "todo_update",
    description:
      "Update a todo item's status, title or note. Move it to in_progress before working, done or blocked when it changes, and keep the status current as you execute.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1 },
        title: { type: "string", minLength: 1 },
        status: { type: "string", enum: TODO_STATUSES },
        note: { type: "string" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "todo_remove",
    description: "Remove one todo item by id.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1 },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "goal_add",
    description:
      "Record one durable, project-scoped goal for this folder. Goals persist across sessions and agents so later work can resume from the same objective, exit test and next step. Never store secrets.",
    inputSchema: {
      type: "object",
      properties: {
        objective: { type: "string", minLength: 1 },
        exitTest: { type: "string" },
        nextStep: { type: "string" },
        note: { type: "string" },
      },
      required: ["objective"],
      additionalProperties: false,
    },
  },
  {
    name: "goal_list",
    description:
      "List goals for the current project. Defaults to open goals (active, blocked), active first. Use status all for history.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "all", ...GOAL_STATUSES] },
        allProjects: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "goal_update",
    description:
      "Update a goal's objective, exit test, next step, note or status. Keep objective, exitTest and nextStep current as work proceeds; use goal_done when the exit test is met and goal_update with status blocked with a note when stuck.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1 },
        objective: { type: "string", minLength: 1 },
        status: { type: "string", enum: GOAL_STATUSES },
        exitTest: { type: "string" },
        nextStep: { type: "string" },
        note: { type: "string" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "goal_done",
    description: "Mark a goal completed after its exit test is verified, with an optional closing note.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1 },
        note: { type: "string" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "goal_remove",
    description: "Remove one goal by id.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1 },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "evidence_add",
    description:
      "Append one local evidence record (outcome or generic) with secret redaction and idempotent deduplication. Never mutates routing or configuration.",
    inputSchema: {
      type: "object",
      properties: {
        record: {
          type: "object",
          description:
            "Evidence record. Outcome records need a boolean ok plus caseId, signature, target or runId.",
        },
      },
      required: ["record"],
      additionalProperties: false,
    },
  },
  {
    name: "evidence_list",
    description: "List recent local evidence records, optionally filtered by kind, target, harness or model.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string" },
        target: { type: "string" },
        harness: { type: "string" },
        model: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 500, default: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "evidence_rollup",
    description: "Summarize local outcome evidence with pass rates and known latency, token and cost metrics. Unknown metrics stay null.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "evidence_advice",
    description:
      "Return read-only, evidence-only route advice from local outcome records. Never changes routing or configuration.",
    inputSchema: {
      type: "object",
      properties: {
        minSamples: { type: "integer", minimum: 1, default: 2 },
        minSuccessRate: { type: "number", minimum: 0, maximum: 1, default: 0.8 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "context_index_build",
    description:
      "Build or incrementally refresh the local, secret-redacted SQLite/FTS context index for the current project. Writes only the local index store.",
    inputSchema: {
      type: "object",
      properties: {
        incremental: { type: "boolean", default: false },
      },
      additionalProperties: false,
    },
  },
  {
    name: "context_index_status",
    description: "Report context index schema, freshness and stale source files without rebuilding it.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "context_index_search",
    description:
      "Search the local context index. Returns cited line ranges, freshness markers and estimated tokens without dumping whole files.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 2 },
        mode: { type: "string", enum: ["any", "all"], default: "any" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 8 },
        filter: { type: "string", description: "Path or prefix filter." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "context_pack",
    description:
      "Assemble a bounded context pack for one or more queries with citations, freshness markers and a token budget.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        queries: { type: "array", items: { type: "string" } },
        budgetTokens: { type: "integer", minimum: 1, maximum: 20000, default: 4000 },
        maxResults: { type: "integer", minimum: 1, maximum: 40, default: 12 },
        filter: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "context_impact",
    description:
      "List direct and transitive incoming/outgoing links and Basis references for a project-relative source file.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", minLength: 1 },
        maxDepth: { type: "integer", minimum: 1, maximum: 12, default: 12 },
      },
      required: ["target"],
      additionalProperties: false,
    },
  },
];

function asObject(value, name) {
  if (value === undefined) return {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new RpcError(-32602, `"${name}" must be an object`);
  }
  return value;
}

function rejectUnknown(args, allowed) {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw new RpcError(-32602, `unknown argument "${key}"`);
  }
}

function requireString(value, name, min = 1) {
  if (typeof value !== "string" || value.trim().length < min) {
    throw new RpcError(-32602, `"${name}" must be a string of at least ${min} character(s)`);
  }
  return value.trim();
}

function toolMap(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["scope"]);
  const scope = args.scope === undefined ? "all" : args.scope;
  if (!SCOPES.includes(scope)) {
    throw new RpcError(-32602, `"scope" must be one of ${SCOPES.join(", ")}`);
  }
  return buildMap(root, scope);
}

function toolSearch(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["query", "kind", "limit", "tier"]);
  const query = requireString(args.query, "query", 2);
  const kind = args.kind;
  if (kind !== undefined && !KINDS.includes(kind)) {
    throw new RpcError(-32602, `"kind" must be one of ${KINDS.join(", ")}`);
  }
  const limit = args.limit === undefined ? 5 : args.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    throw new RpcError(-32602, '"limit" must be an integer from 1 to 10');
  }
  const tier = args.tier;
  if (tier !== undefined && ![0, 1, 2].includes(tier)) {
    throw new RpcError(-32602, '"tier" must be 0, 1 or 2');
  }
  return searchTiered(root, query, kind, limit, tier);
}

function fromStore(fn) {
  try {
    return fn();
  } catch (error) {
    throw new RpcError(-32602, error.message);
  }
}

function toolRemember(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["text", "kind", "scope", "tags"]);
  const text = requireString(args.text, "text", 1);
  if (args.kind !== undefined && !MEMORY_KINDS.includes(args.kind)) {
    throw new RpcError(-32602, `"kind" must be one of ${MEMORY_KINDS.join(", ")}`);
  }
  if (args.scope !== undefined && !MEMORY_SCOPES.includes(args.scope)) {
    throw new RpcError(-32602, `"scope" must be one of ${MEMORY_SCOPES.join(", ")}`);
  }
  if (args.tags !== undefined && (!Array.isArray(args.tags) || args.tags.some((t) => typeof t !== "string"))) {
    throw new RpcError(-32602, '"tags" must be an array of strings');
  }
  return fromStore(() => remember({ text, kind: args.kind, scope: args.scope, tags: args.tags }, { env: process.env }));
}

function toolRecall(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["query", "scope", "kind", "limit"]);
  if (args.query !== undefined && typeof args.query !== "string") {
    throw new RpcError(-32602, '"query" must be a string');
  }
  const scope = args.scope === undefined ? "all" : args.scope;
  if (!["all", ...MEMORY_SCOPES].includes(scope)) {
    throw new RpcError(-32602, '"scope" must be one of all, global, project');
  }
  if (args.kind !== undefined && !MEMORY_KINDS.includes(args.kind)) {
    throw new RpcError(-32602, `"kind" must be one of ${MEMORY_KINDS.join(", ")}`);
  }
  const limit = args.limit === undefined ? 5 : args.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new RpcError(-32602, '"limit" must be an integer from 1 to 20');
  }
  return fromStore(() => recall({ query: args.query, scope, kind: args.kind, limit }, { env: process.env }));
}

function toolContextAdd(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["text", "label"]);
  if (typeof args.text !== "string" || args.text.trim().length === 0) {
    throw new RpcError(-32602, '"text" must be a non-empty string');
  }
  if (args.label !== undefined && typeof args.label !== "string") {
    throw new RpcError(-32602, '"label" must be a string');
  }
  return fromStore(() => addContext(args.text, { label: args.label, env: process.env }));
}

function toolContextSearch(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["query", "id", "limit"]);
  const query = requireString(args.query, "query", 2);
  if (args.id !== undefined && typeof args.id !== "string") {
    throw new RpcError(-32602, '"id" must be a string');
  }
  const limit = args.limit === undefined ? 5 : args.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    throw new RpcError(-32602, '"limit" must be an integer from 1 to 10');
  }
  return fromStore(() => searchContext({ query, id: args.id, limit }, { env: process.env }));
}

function toolContextGet(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["id", "offset", "lines"]);
  const id = requireString(args.id, "id", 1);
  const offset = args.offset === undefined ? 1 : args.offset;
  const lines = args.lines === undefined ? 60 : args.lines;
  if (!Number.isInteger(offset) || offset < 1) {
    throw new RpcError(-32602, '"offset" must be an integer of at least 1');
  }
  if (!Number.isInteger(lines) || lines < 1 || lines > 200) {
    throw new RpcError(-32602, '"lines" must be an integer from 1 to 200');
  }
  return fromStore(() => getContext({ id, offset, lines }, { env: process.env }));
}

function toolTodoAdd(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["title", "note"]);
  const title = requireString(args.title, "title", 1);
  if (args.note !== undefined && typeof args.note !== "string") {
    throw new RpcError(-32602, '"note" must be a string');
  }
  return fromStore(() => addTodo({ title, note: args.note }, { env: process.env }));
}

function toolTodoList(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["status", "allProjects"]);
  const status = args.status === undefined ? "open" : args.status;
  if (!["open", "all", ...TODO_STATUSES].includes(status)) {
    throw new RpcError(-32602, `"status" must be one of open, all, ${TODO_STATUSES.join(", ")}`);
  }
  if (args.allProjects !== undefined && typeof args.allProjects !== "boolean") {
    throw new RpcError(-32602, '"allProjects" must be a boolean');
  }
  return fromStore(() => listTodos({ status, allProjects: args.allProjects }, { env: process.env }));
}

function toolTodoUpdate(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["id", "title", "status", "note"]);
  const id = requireString(args.id, "id", 1);
  if (args.title !== undefined && (typeof args.title !== "string" || args.title.trim().length === 0)) {
    throw new RpcError(-32602, '"title" must be a non-empty string');
  }
  if (args.status !== undefined && !TODO_STATUSES.includes(args.status)) {
    throw new RpcError(-32602, `"status" must be one of ${TODO_STATUSES.join(", ")}`);
  }
  if (args.note !== undefined && typeof args.note !== "string") {
    throw new RpcError(-32602, '"note" must be a string');
  }
  return fromStore(() => updateTodo({ id, title: args.title, status: args.status, note: args.note }, { env: process.env }));
}

function toolTodoRemove(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["id"]);
  const id = requireString(args.id, "id", 1);
  return fromStore(() => removeTodo({ id }, { env: process.env }));
}

function toolGoalAdd(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["objective", "exitTest", "nextStep", "note"]);
  const objective = requireString(args.objective, "objective", 1);
  for (const field of ["exitTest", "nextStep", "note"]) {
    if (args[field] !== undefined && typeof args[field] !== "string") {
      throw new RpcError(-32602, `"${field}" must be a string`);
    }
  }
  return fromStore(() => addGoal({ objective, exitTest: args.exitTest, nextStep: args.nextStep, note: args.note }, { env: process.env }));
}

function toolGoalList(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["status", "allProjects"]);
  const status = args.status === undefined ? "open" : args.status;
  if (!["open", "all", ...GOAL_STATUSES].includes(status)) {
    throw new RpcError(-32602, `"status" must be one of open, all, ${GOAL_STATUSES.join(", ")}`);
  }
  if (args.allProjects !== undefined && typeof args.allProjects !== "boolean") {
    throw new RpcError(-32602, '"allProjects" must be a boolean');
  }
  return fromStore(() => listGoals({ status, allProjects: args.allProjects }, { env: process.env }));
}

function toolGoalUpdate(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["id", "objective", "status", "exitTest", "nextStep", "note"]);
  const id = requireString(args.id, "id", 1);
  if (args.objective !== undefined && (typeof args.objective !== "string" || args.objective.trim().length === 0)) {
    throw new RpcError(-32602, '"objective" must be a non-empty string');
  }
  if (args.status !== undefined && !GOAL_STATUSES.includes(args.status)) {
    throw new RpcError(-32602, `"status" must be one of ${GOAL_STATUSES.join(", ")}`);
  }
  for (const field of ["exitTest", "nextStep", "note"]) {
    if (args[field] !== undefined && typeof args[field] !== "string") {
      throw new RpcError(-32602, `"${field}" must be a string`);
    }
  }
  return fromStore(() =>
    updateGoal({ id, objective: args.objective, status: args.status, exitTest: args.exitTest, nextStep: args.nextStep, note: args.note }, { env: process.env })
  );
}

function toolGoalDone(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["id", "note"]);
  const id = requireString(args.id, "id", 1);
  if (args.note !== undefined && typeof args.note !== "string") {
    throw new RpcError(-32602, '"note" must be a string');
  }
  return fromStore(() => updateGoal({ id, status: "completed", ...(args.note !== undefined ? { note: args.note } : {}) }, { env: process.env }));
}

function toolGoalRemove(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["id"]);
  const id = requireString(args.id, "id", 1);
  return fromStore(() => removeGoal({ id }, { env: process.env }));
}

function toolEvidenceAdd(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["record"]);
  if (!args.record || typeof args.record !== "object" || Array.isArray(args.record)) {
    throw new RpcError(-32602, '"record" must be an object');
  }
  return fromStore(() => recordEvidence(args.record, { env: process.env }));
}

function toolEvidenceList(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["kind", "target", "harness", "model", "limit"]);
  for (const key of ["kind", "target", "harness", "model"]) {
    if (args[key] !== undefined && typeof args[key] !== "string") {
      throw new RpcError(-32602, `"${key}" must be a string`);
    }
  }
  const limit = args.limit === undefined ? 50 : args.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new RpcError(-32602, '"limit" must be an integer from 1 to 500');
  }
  return fromStore(() =>
    listEvidence({
      kind: args.kind,
      target: args.target,
      harness: args.harness,
      model: args.model,
      limit,
      env: process.env,
    })
  );
}

function toolEvidenceRollup(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, []);
  return fromStore(() => computeRollup(readEvidence(process.env)));
}

function toolEvidenceAdvice(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["minSamples", "minSuccessRate"]);
  const minSamples = args.minSamples === undefined ? 2 : args.minSamples;
  if (!Number.isInteger(minSamples) || minSamples < 1) {
    throw new RpcError(-32602, '"minSamples" must be a positive integer');
  }
  const minSuccessRate = args.minSuccessRate === undefined ? 0.8 : args.minSuccessRate;
  if (typeof minSuccessRate !== "number" || !Number.isFinite(minSuccessRate) || minSuccessRate < 0 || minSuccessRate > 1) {
    throw new RpcError(-32602, '"minSuccessRate" must be between 0 and 1');
  }
  return fromStore(() =>
    adviceFromLedger({ minSamples, minSuccessRate, env: process.env })
  );
}

function toolContextIndexBuild(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["incremental"]);
  if (args.incremental !== undefined && typeof args.incremental !== "boolean") {
    throw new RpcError(-32602, '"incremental" must be a boolean');
  }
  return fromStore(() =>
    buildIndex({ root, env: process.env, incremental: args.incremental === true })
  );
}

function toolContextIndexStatus(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, []);
  return fromStore(() => contextIndexStatus({ root, env: process.env }));
}

function toolContextIndexSearch(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["query", "mode", "limit", "filter"]);
  const query = requireString(args.query, "query", 2);
  const mode = args.mode === undefined ? "any" : args.mode;
  if (!["any", "all"].includes(mode)) {
    throw new RpcError(-32602, '"mode" must be one of any, all');
  }
  const limit = args.limit === undefined ? 8 : args.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new RpcError(-32602, '"limit" must be an integer from 1 to 50');
  }
  if (args.filter !== undefined && typeof args.filter !== "string") {
    throw new RpcError(-32602, '"filter" must be a string');
  }
  return fromStore(() =>
    searchIndex({
      root,
      env: process.env,
      query,
      mode,
      limit,
      filter: args.filter,
    })
  );
}

function toolContextPack(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["query", "queries", "budgetTokens", "maxResults", "filter"]);
  const queries = [];
  if (args.queries !== undefined) {
    if (!Array.isArray(args.queries) || args.queries.some((query) => typeof query !== "string")) {
      throw new RpcError(-32602, '"queries" must be an array of strings');
    }
    queries.push(...args.queries);
  }
  if (args.query !== undefined) {
    if (typeof args.query !== "string") throw new RpcError(-32602, '"query" must be a string');
    queries.push(args.query);
  }
  const cleaned = queries.map((query) => query.trim()).filter(Boolean);
  if (!cleaned.length) throw new RpcError(-32602, "at least one non-empty query is required");
  const budgetTokens = args.budgetTokens === undefined ? 4000 : args.budgetTokens;
  if (!Number.isInteger(budgetTokens) || budgetTokens < 1 || budgetTokens > 20000) {
    throw new RpcError(-32602, '"budgetTokens" must be an integer from 1 to 20000');
  }
  const maxResults = args.maxResults === undefined ? 12 : args.maxResults;
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 40) {
    throw new RpcError(-32602, '"maxResults" must be an integer from 1 to 40');
  }
  if (args.filter !== undefined && typeof args.filter !== "string") {
    throw new RpcError(-32602, '"filter" must be a string');
  }
  return fromStore(() =>
    contextPack({
      root,
      env: process.env,
      queries: cleaned,
      budgetTokens,
      maxResults,
      filter: args.filter,
    })
  );
}

function toolContextImpact(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["target", "maxDepth"]);
  const target = requireString(args.target, "target", 1);
  const maxDepth = args.maxDepth === undefined ? 12 : args.maxDepth;
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 12) {
    throw new RpcError(-32602, '"maxDepth" must be an integer from 1 to 12');
  }
  return fromStore(() => impactQuery(target, { root, env: process.env, maxDepth }));
}

function toolStatus(input) {
  const args = asObject(input, "arguments");
  rejectUnknown(args, ["includeInstall", "includeKnowledge"]);
  for (const key of ["includeInstall", "includeKnowledge"]) {
    if (args[key] !== undefined && typeof args[key] !== "boolean") {
      throw new RpcError(-32602, `"${key}" must be a boolean`);
    }
  }
  return fromStore(() =>
    buildStatus({
      project: process.cwd(),
      includeInstall: args.includeInstall !== false,
      includeKnowledge: args.includeKnowledge !== false,
    })
  );
}

function callTool(name, input = {}) {
  const args = asObject(input, "arguments");
  if (name === "map") return toolMap(args);
  if (name === "search") return toolSearch(args);
  if (name === "status") return toolStatus(args);
  if (name === "remember") return toolRemember(args);
  if (name === "recall") return toolRecall(args);
  if (name === "context_add") return toolContextAdd(args);
  if (name === "context_search") return toolContextSearch(args);
  if (name === "context_get") return toolContextGet(args);
  if (name === "todo_add") return toolTodoAdd(args);
  if (name === "todo_list") return toolTodoList(args);
  if (name === "todo_update") return toolTodoUpdate(args);
  if (name === "todo_remove") return toolTodoRemove(args);
  if (name === "goal_add") return toolGoalAdd(args);
  if (name === "goal_list") return toolGoalList(args);
  if (name === "goal_update") return toolGoalUpdate(args);
  if (name === "goal_done") return toolGoalDone(args);
  if (name === "goal_remove") return toolGoalRemove(args);
  if (name === "evidence_add") return toolEvidenceAdd(args);
  if (name === "evidence_list") return toolEvidenceList(args);
  if (name === "evidence_rollup") return toolEvidenceRollup(args);
  if (name === "evidence_advice") return toolEvidenceAdvice(args);
  if (name === "context_index_build") return toolContextIndexBuild(args);
  if (name === "context_index_status") return toolContextIndexStatus(args);
  if (name === "context_index_search") return toolContextIndexSearch(args);
  if (name === "context_pack") return toolContextPack(args);
  if (name === "context_impact") return toolContextImpact(args);
  throw new RpcError(-32601, `unknown tool: ${name}`);
}

// ---------------------------------------------------------------------------
// Protocol

function reply(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function failure(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function handle(message) {
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0") {
    return failure(null, -32600, "invalid request");
  }
  if (!("id" in message)) {
    if (typeof message.method !== "string" || message.method.length === 0) {
      return failure(null, -32600, "method must be a non-empty string");
    }
    return null;
  }
  const id = message.id;
  if (!(typeof id === "string" || typeof id === "number")) {
    return failure(null, -32600, "id must be a string or a number");
  }
  if (typeof message.method !== "string" || message.method.length === 0) {
    return failure(id, -32600, "method must be a non-empty string");
  }
  let params;
  try {
    params = asObject(message.params, "params");
  } catch (error) {
    return failure(id, error.code, error.message);
  }
  const method = message.method;

  if (method === "initialize") {
    if (typeof params.protocolVersion !== "string") {
      return failure(id, -32602, '"protocolVersion" must be a string');
    }
    if (
      params.capabilities === null ||
      typeof params.capabilities !== "object" ||
      Array.isArray(params.capabilities)
    ) {
      return failure(id, -32602, '"capabilities" must be an object');
    }
    const info = params.clientInfo;
    if (
      !info ||
      typeof info !== "object" ||
      Array.isArray(info) ||
      typeof info.name !== "string" ||
      typeof info.version !== "string"
    ) {
      return failure(id, -32602, '"clientInfo" must hold name and version strings');
    }
    const requested = params.protocolVersion;
    const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested)
      ? requested
      : SUPPORTED_PROTOCOLS[SUPPORTED_PROTOCOLS.length - 1];
    return reply(id, {
      protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      instructions:
        "Use factory-knowledge map to orient and search to find where a behavior lives. Use recall and remember for durable memory across sessions, context_add, context_search and context_get to keep long text out of the context window, todo_add, todo_list, todo_update and todo_remove to track and finish tasks, goal_add, goal_list, goal_update, goal_done and goal_remove to keep durable project objectives, exit tests and next steps across sessions, evidence_add, evidence_list, evidence_rollup and evidence_advice for local evidence and read-only route advice, context_index_build, context_index_status, context_index_search, context_pack and context_impact for the rebuildable local context index, and status for one compact view of open goals and todos, memory, context, knowledge staleness and install health. Markdown in knowledge/ is the truth for repo knowledge.",
    });
  }
  if (method === "ping") return reply(id, {});
  if (method === "tools/list") return reply(id, { tools: TOOLS });
  if (method === "tools/call") {
    try {
      const name = params.name;
      if (typeof name !== "string") throw new RpcError(-32602, '"name" must be a string');
      const payload = callTool(name, params.arguments);
      return reply(id, { content: [{ type: "text", text: JSON.stringify(payload) }] });
    } catch (error) {
      if (error instanceof RpcError) return failure(id, error.code, error.message);
      return failure(id, -32603, `internal error: ${error.message}`);
    }
  }
  return failure(id, -32601, `unknown method: ${method}`);
}

async function serve() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      process.stdout.write(JSON.stringify(failure(null, -32700, "parse error")) + "\n");
      continue;
    }
    let response;
    try {
      response = handle(message);
    } catch (error) {
      const id = message && typeof message === "object" && "id" in message ? message.id : null;
      response = failure(id, error.code || -32603, error.message || "internal error");
    }
    if (response) process.stdout.write(JSON.stringify(response) + "\n");
  }
}

// ---------------------------------------------------------------------------
// Check mode

function failCheck(message) {
  console.error(`check-knowledge-mcp: FAIL - ${message}`);
  process.exit(1);
}

function must(condition, message) {
  if (!condition) failCheck(message);
}

function probeProtocol(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, "--serve"], {
      cwd: root,
      stdio: ["pipe", "pipe", "inherit"],
    });
    const rl = readline.createInterface({ input: child.stdout });
    const replies = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("protocol probe timed out"));
    }, 5000);
    rl.on("line", (line) => {
      try {
        replies.push(JSON.parse(line));
      } catch {
        clearTimeout(timer);
        child.kill();
        reject(new Error("protocol probe got a non-JSON line"));
        return;
      }
      if (replies.length === 1) {
        child.stdin.write(
          JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n"
        );
      } else {
        clearTimeout(timer);
        child.kill();
        resolve(replies);
      }
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "check", version: "1" },
        },
      }) + "\n"
    );
  });
}

async function runCheck() {
  const file = fileURLToPath(import.meta.url);
  const replies = await probeProtocol(file).catch((error) => failCheck(`protocol: ${error.message}`));
  must(replies[0].result?.serverInfo?.name === SERVER_NAME, "protocol: initialize failed");
  const names = (replies[1].result?.tools || []).map((t) => t.name).sort();
  must(
    names.join(",") === "context_add,context_get,context_impact,context_index_build,context_index_search,context_index_status,context_pack,context_search,evidence_add,evidence_advice,evidence_list,evidence_rollup,goal_add,goal_done,goal_list,goal_remove,goal_update,map,recall,remember,search,status,todo_add,todo_list,todo_remove,todo_update",
    `protocol: tools/list returned ${names.join(",") || "0 tools"}`
  );

  const badParams = handle({ jsonrpc: "2.0", id: 9, method: "initialize", params: null });
  must(badParams.error?.code === -32602, "protocol: null params must return -32602");
  const pingAfter = handle({ jsonrpc: "2.0", id: 10, method: "ping" });
  must(pingAfter.result && !pingAfter.error, "protocol: a ping after an error must succeed");
  const badId = handle({ jsonrpc: "2.0", id: {}, method: "ping" });
  must(badId.error?.code === -32600, "protocol: an object id must return -32600");
  const noMethod = handle({ jsonrpc: "2.0", id: 11 });
  must(noMethod.error?.code === -32600, "protocol: a missing method must return -32600");
  const emptyInit = handle({ jsonrpc: "2.0", id: 12, method: "initialize", params: {} });
  must(emptyInit.error?.code === -32602, "protocol: empty initialize params must return -32602");
  const nullId = handle({ jsonrpc: "2.0", id: null, method: "ping" });
  must(nullId.error?.code === -32600, "protocol: a null id must return -32600");
  const noIdNoMethod = handle({ jsonrpc: "2.0" });
  must(noIdNoMethod.error?.code === -32600, "protocol: a message with no id and no method must return -32600");

  const map = buildMap(root);
  must(map.modules.length >= 3, `map: expected >=3 modules, got ${map.modules.length}`);
  must(map.decisions.length >= 4, `map: expected >=4 decisions, got ${map.decisions.length}`);
  must(map.skills.length >= 24, `map: expected at least 24 skills, got ${map.skills.length}`);
  must(
    map.skills.some((s) => s.name === "orchestrating-factory"),
    "map: the orchestrating-factory skill is missing"
  );
  must(map.runs.length >= 1, "map: expected >=1 run");
  must(Array.isArray(map.stale), "map: stale must be an array");
  must(
    map.stale.every(
      (s) =>
        typeof s.page === "string" &&
        typeof s.basis === "string" &&
        ["stale", "missing"].includes(s.verdict)
    ),
    "map: each stale entry needs page, basis and a stale or missing verdict"
  );
  must(
    !map.skills.some((s) => s.name.includes("template")),
    "map: _template must be absent"
  );

  const facetMap = buildMap(root, "facets");
  must(Array.isArray(facetMap.facets), "map: facets must be an array when a repo map exists");
  must(facetMap.facets.length >= 2, `map: expected >=2 facets, got ${facetMap.facets.length}`);
  must(
    facetMap.facets.every((f) => typeof f.rows === "number" && ["fresh", "stale", "missing"].includes(f.verdict)),
    "map: each facet needs rows and a fresh, stale or missing verdict"
  );
  must(typeof facetMap.partial === "boolean", "map: partial must be a boolean");
  must(!("skills" in facetMap), "map: scope facets must omit the other groups");

  const tierOne = searchTiered(root, "repo-map-scan", undefined, 5, 1);
  must(
    tierOne.results.some((r) => r.path === "scripts/repo-map-scan.mjs" && r.tier === 1),
    `search: tier 1 missed the scanner by name, got ${tierOne.results.map((r) => r.path).join(",") || "nothing"}`
  );
  const tierTwo = searchTiered(root, "hashContent", undefined, 5, 2);
  must(
    tierTwo.results.some((r) => r.path === "scripts/knowledge-mcp.mjs" && r.tier === 2),
    `search: tier 2 missed a body match, got ${tierTwo.results.map((r) => r.path).join(",") || "nothing"}`
  );

  const plainRoot = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-mcp-nomap-"));
  try {
    const noMap = buildMap(plainRoot, "facets");
    must(noMap.facets === undefined, "map: no config must omit facets");
    must(noMap.partial === undefined, "map: no config must omit partial");

    // A config created after the first call must be seen by the running server.
    fs.mkdirSync(path.join(plainRoot, "src"), { recursive: true });
    fs.writeFileSync(path.join(plainRoot, "src", "a.ts"), "export const x = 1;\n");
    fs.mkdirSync(path.join(plainRoot, "docs-map"), { recursive: true });
    fs.writeFileSync(
      path.join(plainRoot, "docs-map", "endpoints.md"),
      "# Endpoints\n\n| Location | Match | What it does |\n| --- | --- | --- |\n| src/a.ts:1 | x | has a value |\n\nBasis: src/a.ts@000000000000\n"
    );
    fs.writeFileSync(path.join(plainRoot, CONFIG_NAME), JSON.stringify({ map: "docs-map", code: ["src/**"], facets: { endpoints: { glob: "src/**" } } }));
    const late = buildMap(plainRoot, "facets");
    must(Array.isArray(late.facets), "map: a config created after the first call must be seen");
    must(late.facets[0].rows === 1, `map: the late map page has ${late.facets[0]?.rows} rows`);
    const lateSearch = searchTiered(plainRoot, "has a value", undefined, 3);
    must(
      lateSearch.results.some((r) => r.path === "docs-map/endpoints.md" && r.tier === 0),
      "search: tier 0 missed a map folder created after the first call"
    );
  } finally {
    fs.rmSync(plainRoot, { recursive: true, force: true });
  }

  const codeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-mcp-code-"));
  try {
    fs.mkdirSync(path.join(codeRoot, "src"), { recursive: true });
    fs.mkdirSync(path.join(codeRoot, "docs"), { recursive: true });
    fs.writeFileSync(path.join(codeRoot, "src", "a.ts"), "export const zqxmark = 1;\n");
    fs.writeFileSync(path.join(codeRoot, "docs", "note.md"), "zqxmark is written here\n");
    fs.writeFileSync(path.join(codeRoot, CONFIG_NAME), JSON.stringify({ code: ["src/**"], facets: {} }));
    const bodies = searchTiered(codeRoot, "zqxmark", undefined, 5, 2);
    must(
      bodies.results.every((r) => r.path.startsWith("src/")),
      `search: tier 2 read past code: ${bodies.results.map((r) => r.path).join(",") || "nothing"}`
    );
    must(bodies.results.some((r) => r.path === "src/a.ts"), "search: tier 2 missed a code hit");
    must(bodies.tier === 2, `search: tier 2 reported ${bodies.tier}`);

    fs.writeFileSync(path.join(codeRoot, "src", "b.ts"), "export const other = 1;\n");
    fs.writeFileSync(path.join(codeRoot, "src", "c.ts"), "export const vbnlast = 1;\n");
    fs.writeFileSync(path.join(codeRoot, "src", "d.ts"), "export const vbnlast = 2;\n");
    fs.writeFileSync(
      path.join(codeRoot, CONFIG_NAME),
      JSON.stringify({ code: ["src/**"], cap: { aiFiles: 1 }, facets: {} })
    );
    const savedPath = process.env.PATH;
    process.env.PATH = path.join(codeRoot, "no-such-bin");
    try {
      const capped = searchTiered(codeRoot, "vbnlast", undefined, 5, 2);
      must(
        capped.results.map((r) => r.path).join(",") === "src/c.ts",
        `search: without rg the cap must count matched files, got ${capped.results.map((r) => r.path).join(",") || "nothing"}`
      );
      must(capped.truncated === true, "search: without rg a second match past the cap must report truncated");
    } finally {
      process.env.PATH = savedPath;
    }

    fs.writeFileSync(path.join(codeRoot, CONFIG_NAME), "{ oops");
    const broken = searchTiered(codeRoot, "zqxmark", undefined, 5, 2);
    must(broken.warnings.some((w) => w.includes(CONFIG_NAME)), "search: a broken config must warn");
    must(broken.tier === 2, `search: a forced tier must be reported, got ${broken.tier}`);
    const brokenMap = buildMap(codeRoot, "facets");
    must(
      brokenMap.warnings.some((w) => w.includes(CONFIG_NAME)),
      "map: a broken config must warn"
    );

    fs.writeFileSync(
      path.join(codeRoot, CONFIG_NAME),
      JSON.stringify({ code: ["src/**"], synonyms: { zqxmark: 5 } })
    );
    const badSynonym = searchTiered(codeRoot, "zqxmark", undefined, 5);
    must(
      badSynonym.warnings.some((w) => w.includes("synonym")),
      "search: a non-array synonym must warn, not throw"
    );

    fs.writeFileSync(
      path.join(codeRoot, CONFIG_NAME),
      JSON.stringify({ map: ".repo-map", code: ["src/**"], facets: { empty: { glob: "src/**" } } })
    );
    fs.mkdirSync(path.join(codeRoot, ".repo-map"), { recursive: true });
    fs.writeFileSync(
      path.join(codeRoot, ".repo-map", "empty.md"),
      "# Empty\n\n| Location | Match | What it does |\n| --- | --- | --- |\n| - | - | - |\n\nBasis: src@000000000000\n"
    );
    const zeroMap = buildMap(codeRoot, "facets");
    must(zeroMap.facets?.[0]?.rows === 0, "map: a placeholder row must count as 0 rows");
    must(
      zeroMap.warnings.some((w) => w.includes("0 rows")),
      "map: a 0-row facet must warn"
    );
  } finally {
    fs.rmSync(codeRoot, { recursive: true, force: true });
  }

  const acceptance = searchRepo(root, "where does one writer per path live", undefined, 5);
  const top = acceptance.results[0];
  must(top?.path === "skills/orchestrating-factory/SKILL.md", "search: acceptance query missed the factory skill");
  must(
    (top?.text || "").toLowerCase().includes("writer") && (top?.text || "").toLowerCase().includes("path"),
    "search: acceptance line does not quote the one-writer-per-path rule"
  );

  const fixtures = [
    ["one writer per path", "skills/orchestrating-factory/SKILL.md"],
    ["harness link", "knowledge/modules/harness-linking.md"],
    ["adopt a repo", "skills/adopting-repos/SKILL.md"],
    ["Basis hash", "skills/maintaining-workspace-knowledge/SKILL.md"],
    ["model tiers", "skills/orchestrating-factory/SKILL.md"],
  ];
  for (const [query, expected] of fixtures) {
    const { results } = searchRepo(root, query, undefined, 5);
    must(
      results.some((r) => r.path === expected),
      `search: "${query}" did not return ${expected}`
    );
  }

  const validator = searchTiered(root, "where is the validator", undefined, 5);
  must(
    validator.results.some((r) => r.path === "knowledge/modules/validator.md"),
    `search: the validator page fell out of the top 5: ${validator.results.map((r) => r.path).join(",") || "nothing"}`
  );

  const searchBudget = JSON.stringify(acceptance).length;
  must(searchBudget <= 2400, `budget: acceptance search is ${searchBudget} chars, over 2400`);
  const scopedMapBudget = JSON.stringify(buildMap(root, "modules")).length;
  must(scopedMapBudget <= 2400, `budget: scoped map is ${scopedMapBudget} chars, over 2400`);

  const expectCode = (fn, code, label) => {
    try {
      fn();
    } catch (error) {
      must(error.code === code, `${label}: expected ${code}, got ${error.code}`);
      return;
    }
    failCheck(`${label}: expected error ${code}, got success`);
  };
  expectCode(() => callTool("nope", {}), -32601, "errors: unknown tool");
  expectCode(() => callTool("search", { query: "" }), -32602, "errors: empty query");
  expectCode(() => callTool("search", { query: "gate", kind: "nope" }), -32602, "errors: bad kind");
  expectCode(() => callTool("search", { query: "gate", limit: 0 }), -32602, "errors: bad limit");
  expectCode(() => callTool("search", { query: "gate", bogus: 1 }), -32602, "errors: unknown argument");
  expectCode(() => callTool("map", { bogus: 1 }), -32602, "errors: unknown map argument");
  expectCode(() => callTool("map", { scope: null }), -32602, "errors: null scope");
  expectCode(() => callTool("search", { query: "gate", limit: null }), -32602, "errors: null limit");

  const savedMemoryDir = process.env.FACTORY_MEMORY_DIR;
  const savedContextDir = process.env.FACTORY_CONTEXT_DIR;
  const savedTodoDir = process.env.FACTORY_TODO_DIR;
  const savedGoalDir = process.env.FACTORY_GOAL_DIR;
  const savedEvidenceDir = process.env.FACTORY_EVIDENCE_DIR;
  const savedContextIndexDir = process.env.FACTORY_CONTEXT_INDEX_DIR;
  const savedContextIndexDb = process.env.FACTORY_CONTEXT_INDEX_DB;
  const storeTemp = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-mcp-store-"));
  try {
    process.env.FACTORY_MEMORY_DIR = path.join(storeTemp, "memory");
    process.env.FACTORY_CONTEXT_DIR = path.join(storeTemp, "context");
    process.env.FACTORY_TODO_DIR = path.join(storeTemp, "todo");
    process.env.FACTORY_GOAL_DIR = path.join(storeTemp, "goal");
    process.env.FACTORY_EVIDENCE_DIR = path.join(storeTemp, "evidence");
    process.env.FACTORY_CONTEXT_INDEX_DIR = path.join(storeTemp, "context-index");
    delete process.env.FACTORY_CONTEXT_INDEX_DB;
    const stored = callTool("remember", { text: "User wants checks before done", kind: "preference", tags: ["quality"] });
    must(/^m-/.test(stored.id) && stored.duplicate === false, "store: remember must return a new id");
    const again = callTool("remember", { text: "User wants checks before done" });
    must(again.duplicate === true && again.id === stored.id, "store: identical memory must deduplicate");
    const remembered = callTool("recall", { query: "checks" });
    must(
      remembered.results.length === 1 && remembered.results[0].id === stored.id,
      `store: recall missed the entry, got ${remembered.results.length}`
    );
    const context = callTool("context_add", {
      text: "build started\nerror: boom happened\nsummary: failed\n",
      label: "log",
    });
    must(/^c-/.test(context.id) && /error: boom happened/.test(context.preview), "store: context_add preview missed a signal line");
    const contextHits = callTool("context_search", { query: "boom" });
    must(
      contextHits.results.length === 1 && contextHits.results[0].line === 2,
      `store: context_search returned ${contextHits.results.length} hit(s)`
    );
    const contextSlice = callTool("context_get", { id: context.id, offset: 2, lines: 1 });
    must(contextSlice.text === "error: boom happened", `store: context_get returned "${contextSlice.text}"`);
    expectCode(() => callTool("remember", { text: "" }), -32602, "errors: empty memory text");
    expectCode(() => callTool("remember", { text: "x", scope: "nope" }), -32602, "errors: bad memory scope");
    expectCode(() => callTool("recall", { limit: 0 }), -32602, "errors: bad recall limit");
    expectCode(() => callTool("context_add", { text: "   " }), -32602, "errors: empty context text");
    expectCode(() => callTool("context_search", { query: "" }), -32602, "errors: empty context query");
    expectCode(() => callTool("context_get", { id: "../memory" }), -32602, "errors: path-like context id");

    const todo = callTool("todo_add", { title: "Track this task", note: "finish checks" });
    must(/^t-/.test(todo.id) && todo.status === "pending", "todo: add must create a pending todo");
    const todoStarted = callTool("todo_update", { id: todo.id, status: "in_progress" });
    must(todoStarted.status === "in_progress", `todo: update returned ${todoStarted.status}`);
    const todoList = callTool("todo_list", {});
    must(todoList.todos.length === 1 && todoList.todos[0].id === todo.id, "todo: list must show the open todo");
    const todoDone = callTool("todo_update", { id: todo.id, status: "completed" });
    must(todoDone.status === "completed" && typeof todoDone.completedAt === "string", "todo: complete must set completedAt");
    must(callTool("todo_list", {}).todos.length === 0, "todo: default list must hide completed todos");
    must(callTool("todo_list", { status: "all" }).todos.length === 1, "todo: status all must keep completed todos");
    const todoRemoved = callTool("todo_remove", { id: todo.id });
    must(todoRemoved.removed === todo.id, "todo: remove must delete the todo");
    expectCode(() => callTool("todo_add", { title: "" }), -32602, "errors: empty todo title");
    expectCode(() => callTool("todo_update", { id: "t-missing", status: "completed" }), -32602, "errors: unknown todo id");
    expectCode(() => callTool("todo_update", { id: todo.id, status: "nope" }), -32602, "errors: bad todo status");

    const goal = callTool("goal_add", { objective: "Ship portable goals", exitTest: "goal checks exit 0", nextStep: "Wire MCP" });
    must(/^g-/.test(goal.id) && goal.status === "active" && goal.exitTest === "goal checks exit 0" && goal.nextStep === "Wire MCP", "goal: add must create an active goal");
    const goalList = callTool("goal_list", {});
    must(goalList.goals.length === 1 && goalList.goals[0].id === goal.id, "goal: list must show the open goal");
    const goalBlocked = callTool("goal_update", { id: goal.id, status: "blocked", note: "waiting on check" });
    must(goalBlocked.status === "blocked" && goalBlocked.note === "waiting on check", "goal: update must block with a note");
    must(callTool("goal_list", {}).goals.length === 1, "goal: blocked goal must stay in the open list");
    const goalEdited = callTool("goal_update", { id: goal.id, nextStep: "Run checks", exitTest: "" });
    must(goalEdited.nextStep === "Run checks" && goalEdited.exitTest === undefined, "goal: update must edit nextStep and clear exitTest");
    const goalDone = callTool("goal_done", { id: goal.id, note: "verified" });
    must(goalDone.status === "completed" && typeof goalDone.completedAt === "string" && goalDone.note === "verified", "goal: done must complete the goal");
    must(callTool("goal_list", {}).goals.length === 0, "goal: default list must hide completed goals");
    must(callTool("goal_list", { status: "all" }).goals.length === 1, "goal: status all must keep completed goals");
    const goalRemoved = callTool("goal_remove", { id: goal.id });
    must(goalRemoved.removed === goal.id, "goal: remove must delete the goal");
    expectCode(() => callTool("goal_add", { objective: "" }), -32602, "errors: empty goal objective");
    expectCode(() => callTool("goal_update", { id: "g-missing", status: "completed" }), -32602, "errors: unknown goal id");
    expectCode(() => callTool("goal_update", { id: goal.id, status: "nope" }), -32602, "errors: bad goal status");

    const noteRecord = {
      kind: "note",
      target: "scripts/x.mjs",
      text: "api_key=sk-abcdefghijklmnopqrstuvwxyz012345",
      note: "captured check evidence",
    };
    const note = callTool("evidence_add", { record: noteRecord });
    must(/^ev-/.test(note.id) && note.added === 1 && note.redacted > 0, "evidence: add must append and redact");
    const noteAgain = callTool("evidence_add", { record: noteRecord });
    must(noteAgain.added === 0 && noteAgain.skipped === 1, "evidence: duplicate capture must be idempotent");
    const notes = callTool("evidence_list", { kind: "note", target: "scripts/x.mjs" });
    must(
      notes.total === 1 && notes.returned === 1 && !JSON.stringify(notes).includes("sk-abcdefghijklmnopqrstuvwxyz012345"),
      "evidence: list must filter and keep redacted text"
    );
    const outcome = callTool("evidence_add", {
      record: {
        kind: "outcome",
        caseId: "mcp-case",
        signature: "route-a",
        target: "skill:mcp",
        harness: "mock",
        model: "mock-model",
        ok: true,
        elapsedMs: 12,
        tokens: 100,
        cost: 0.002,
      },
    });
    must(/^ev-/.test(outcome.id) && outcome.added === 1, "evidence: outcome add failed");
    const outcomes = callTool("evidence_list", { kind: "outcome", harness: "mock", model: "mock-model", target: "skill:mcp" });
    must(outcomes.total === 1 && outcomes.events[0].ok === true, "evidence: outcome list filter failed");
    const rollup = callTool("evidence_rollup", {});
    must(
      rollup.outcomes === 1 && rollup.successRate === 1 && rollup.unknownCostSamples === 0,
      "evidence: rollup metrics failed"
    );
    const adviceConfigPaths = [
      "scripts/tiers.json",
      "skills/triaging-requests/references/route-table.md",
    ].map((relative) => path.join(root, relative));
    const adviceConfigBefore = adviceConfigPaths.map((file) => fs.readFileSync(file));
    const advice = callTool("evidence_advice", { minSamples: 1, minSuccessRate: 1 });
    const adviceConfigAfter = adviceConfigPaths.map((file) => fs.readFileSync(file));
    must(
      advice.configMutation === false &&
        adviceConfigBefore.every((buffer, index) => buffer.equals(adviceConfigAfter[index])) &&
        advice.advice.length === 1 &&
        advice.advice[0].status === "recommend" &&
        advice.advice[0].recommendation.harness === "mock",
      "evidence: route advice must not mutate routing config"
    );
    expectCode(() => callTool("evidence_add", { record: [] }), -32602, "errors: evidence record must be object");
    expectCode(() => callTool("evidence_list", { limit: 0 }), -32602, "errors: bad evidence limit");
    expectCode(() => callTool("evidence_advice", { minSuccessRate: 2 }), -32602, "errors: bad evidence threshold");

    const missingIndex = callTool("context_index_status", {});
    must(missingIndex.exists === false && missingIndex.error === "not built", "context-index: missing status failed");
    const builtIndex = callTool("context_index_build", { incremental: false });
    must(builtIndex.mode === "full" && builtIndex.files > 0 && builtIndex.chunks > 0, "context-index: build failed");
    const indexStatus = callTool("context_index_status", {});
    must(
      indexStatus.exists === true && indexStatus.schemaOk === true && indexStatus.rootMatches === true && indexStatus.fresh === true,
      "context-index: status after build failed"
    );
    const indexHits = callTool("context_index_search", { query: "evidence", limit: 2 });
    must(indexHits.results.length > 0 && indexHits.results.length <= 2, "context-index: search failed");
    const pack = callTool("context_pack", { queries: ["evidence", "route"], budgetTokens: 2000, maxResults: 3 });
    must(
      Array.isArray(pack.chunks) && pack.chunks.length <= 3 && pack.usedTokens <= 2000 && pack.chunks.every((chunk) => chunk.citation),
      "context-index: pack failed"
    );
    const impact = callTool("context_impact", { target: "scripts/workspace-store.mjs", maxDepth: 1 });
    must(
      impact.target === "scripts/workspace-store.mjs" && impact.direct.incoming.length > 0 && impact.stale === false,
      "context-index: impact failed"
    );
    expectCode(() => callTool("context_index_build", { incremental: "yes" }), -32602, "errors: non-boolean incremental");
    expectCode(() => callTool("context_index_search", { query: "" }), -32602, "errors: empty index query");
    expectCode(() => callTool("context_pack", {}), -32602, "errors: context pack needs a query");
    expectCode(() => callTool("context_impact", { target: "../outside" }), -32602, "errors: index target outside root");

    const status = callTool("status", { includeInstall: false, includeKnowledge: false });
    must(
      status &&
        Array.isArray(status.goals) &&
        Array.isArray(status.todos) &&
        status.memory.total === 1 &&
        status.memory.digestPresent === true &&
        status.context.total === 1 &&
        status.install === null,
      `status: unexpected ${JSON.stringify(status)}`
    );
    expectCode(() => callTool("status", { includeInstall: "yes" }), -32602, "errors: status includeInstall must be boolean");
    expectCode(() => callTool("status", { bogus: 1 }), -32602, "errors: unknown status argument");
  } finally {
    if (savedMemoryDir === undefined) delete process.env.FACTORY_MEMORY_DIR;
    else process.env.FACTORY_MEMORY_DIR = savedMemoryDir;
    if (savedContextDir === undefined) delete process.env.FACTORY_CONTEXT_DIR;
    else process.env.FACTORY_CONTEXT_DIR = savedContextDir;
    if (savedTodoDir === undefined) delete process.env.FACTORY_TODO_DIR;
    else process.env.FACTORY_TODO_DIR = savedTodoDir;
    if (savedGoalDir === undefined) delete process.env.FACTORY_GOAL_DIR;
    else process.env.FACTORY_GOAL_DIR = savedGoalDir;
    if (savedEvidenceDir === undefined) delete process.env.FACTORY_EVIDENCE_DIR;
    else process.env.FACTORY_EVIDENCE_DIR = savedEvidenceDir;
    if (savedContextIndexDir === undefined) delete process.env.FACTORY_CONTEXT_INDEX_DIR;
    else process.env.FACTORY_CONTEXT_INDEX_DIR = savedContextIndexDir;
    if (savedContextIndexDb === undefined) delete process.env.FACTORY_CONTEXT_INDEX_DB;
    else process.env.FACTORY_CONTEXT_INDEX_DB = savedContextIndexDb;
    fs.rmSync(storeTemp, { recursive: true, force: true });
  }

  const gitTemp = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-mcp-git-"));
  const plainTemp = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-mcp-plain-"));
  try {
    fs.mkdirSync(path.join(gitTemp, ".git"));
    must(
      hashContent(gitTemp, Buffer.from("hello\n")) === "ce013625030ba8dba906f756967f9e9ca394464a",
      "hash: git blob sha1 vector failed"
    );
    must(
      hashContent(plainTemp, Buffer.from("hello\n")) ===
        "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03",
      "hash: sha256 vector failed"
    );
  } finally {
    fs.rmSync(gitTemp, { recursive: true, force: true });
    fs.rmSync(plainTemp, { recursive: true, force: true });
  }

  const aliasTemp = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-mcp-alias-"));
  try {
    fs.mkdirSync(path.join(aliasTemp, "skills", "a"), { recursive: true });
    fs.writeFileSync(
      path.join(aliasTemp, "skills", "a", "SKILL.md"),
      "---\nname: a\ndescription: test. Use when testing.\n---\n# A\n"
    );
    fs.mkdirSync(path.join(aliasTemp, "knowledge"));
    fs.symlinkSync(path.join(aliasTemp, "skills"), path.join(aliasTemp, "knowledge", "alias"), "dir");
    const forward = buildMap(aliasTemp);
    must(
      forward.skills.length === 1 && forward.skills[0].name === "a",
      "alias: knowledge->skills must keep the canonical skill"
    );

    fs.writeFileSync(path.join(aliasTemp, "knowledge", "page.md"), "# Page\n\nBasis: gone.md@000000000000\n");
    fs.mkdirSync(path.join(aliasTemp, "skills", "demo"));
    fs.symlinkSync(
      path.join(aliasTemp, "knowledge"),
      path.join(aliasTemp, "skills", "demo", "reference"),
      "dir"
    );
    const reverse = buildMap(aliasTemp);
    must(
      reverse.stale.some((s) => s.page === "knowledge/page.md" && s.verdict === "missing"),
      "alias: skills->knowledge must keep the canonical page"
    );
    const hits = searchRepo(aliasTemp, "page", "page", 5);
    must(
      hits.results.some((r) => r.path === "knowledge/page.md" && r.kind === "page"),
      "alias: search must return the canonical page as a page"
    );
  } finally {
    fs.rmSync(aliasTemp, { recursive: true, force: true });
  }

  const topAlias = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-mcp-topalias-"));
  try {
    fs.mkdirSync(path.join(topAlias, "knowledge"));
    fs.writeFileSync(
      path.join(topAlias, "knowledge", "page.md"),
      "# Page\n\nBasis: gone.md@000000000000\n"
    );
    fs.symlinkSync(path.join(topAlias, "knowledge"), path.join(topAlias, "runs"), "dir");
    const mapped = buildMap(topAlias);
    must(
      mapped.stale.some((s) => s.page === "knowledge/page.md" && s.verdict === "missing"),
      "alias: runs->knowledge must keep the canonical page"
    );
    const hits = searchRepo(topAlias, "page", "page", 5);
    must(
      hits.results.some((r) => r.path === "knowledge/page.md" && r.kind === "page"),
      "alias: runs->knowledge search must return the canonical page as a page"
    );
  } finally {
    fs.rmSync(topAlias, { recursive: true, force: true });
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-mcp-"));
  try {
    fs.mkdirSync(path.join(temp, "knowledge"));
    fs.writeFileSync(path.join(temp, "target.md"), "hello\n");
    const page = path.join(temp, "knowledge", "page.md");
    fs.writeFileSync(page, "# Page\n\nBasis: target.md@000000000000\n");
    must(
      buildMap(temp).stale.some((s) => s.verdict === "stale"),
      "staleness: a wrong hash must report stale"
    );
    const good = hashContent(temp, Buffer.from("hello\n")).slice(0, 12);
    fs.writeFileSync(page, `# Page\n\nBasis: target.md@${good}\n`);
    const fresh = buildMap(temp);
    const record = scan(temp, []).find((r) => r.rel === "knowledge/page.md");
    must(fresh.stale.length === 0, "staleness: a correct hash must report fresh");
    must(record && worstVerdict(temp, record) === "fresh", "staleness: the page verdict must be fresh");
    fs.writeFileSync(page, `# Page\n\nBasis: target.md@${good.slice(0, 7)}\n`);
    must(
      buildMap(temp).stale.some((s) => s.verdict === "missing"),
      "staleness: a 7-character hash must report missing"
    );
    fs.writeFileSync(page, "# Page\n\nBasis:\n");
    must(
      buildMap(temp).stale.some((s) => s.verdict === "missing"),
      "staleness: an empty Basis line must report missing"
    );
    fs.writeFileSync(page, "# Page\n\nBasis: ,\n");
    must(
      buildMap(temp).stale.some((s) => s.verdict === "missing"),
      "staleness: a comma-only Basis line must report missing"
    );
    fs.writeFileSync(page, `# Page\n\nBasis: target.md@${good}\n`);
    must(buildMap(temp).stale.length === 0, "staleness: a restored valid pair must be fresh");
    fs.writeFileSync(path.join(temp, "target.md"), "hello\r\n");
    must(buildMap(temp).stale.length === 0, "staleness: a CRLF checkout must match the hash of its LF form");
    fs.unlinkSync(path.join(temp, "target.md"));
    must(
      buildMap(temp).stale.some((s) => s.verdict === "missing" && s.basis.includes("target.md")),
      "staleness: a deleted target must report missing for its pair"
    );
    fs.mkdirSync(path.join(temp, "skills", "b"), { recursive: true });
    fs.writeFileSync(
      path.join(temp, "skills", "b", "SKILL.md"),
      "---\r\nname: b\r\ndescription: test. Use when testing.\r\n---\r\n# B\r\n"
    );
    must(
      buildMap(temp).skills.some((s) => s.name === "b" && s.trigger === "Use when testing."),
      "frontmatter: a CRLF skill must keep its last key"
    );
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }

  console.log(
    `check-knowledge-mcp: ok - ${TOOLS.length} tools, ${map.skills.length} skills, ${map.modules.length} modules, ${map.stale.length} stale entry(ies); temp folder used for the hash oracle`
  );
}

// ---------------------------------------------------------------------------

if (process.argv.includes("--check")) {
  await runCheck();
} else {
  await serve();
}
