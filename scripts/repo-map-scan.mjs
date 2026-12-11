#!/usr/bin/env node
// Structural repo map. Writes skeleton facet pages and reads them back.
// The scanner writes structure. A person or an agent writes the meaning.
// Usage: node scripts/repo-map-scan.mjs [scan|verify] [--config <path>] [--check]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CONFIG_NAME = ".repo-map.jsonc";
const DEFAULT_MAP = ".repo-map";
const DEFAULT_CAP = { pages: 8, rows: 200, aiFiles: 200 };
const FACET_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const DEFAULT_IGNORE = [
  "**/.git/**",
  "**/node_modules/**",
  "**/vendor/**",
  "**/dist/**",
  "**/build/**",
  "**/.repo-map/**",
];

const problems = [];
const fail = (msg) => problems.push(msg);
let silentWarnings = false;
const warn = (msg) => {
  if (!silentWarnings) console.error(`warn: ${msg}`);
};
const die = (msg) => {
  console.error(`repo-map-scan: ${msg}`);
  process.exit(2);
};

// ---------- config ----------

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

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function loadConfig(root, explicit) {
  const at = explicit ? path.resolve(explicit) : path.join(root, CONFIG_NAME);
  if (!fs.existsSync(at)) {
    die(`no config at ${at}. Create ${CONFIG_NAME}. Template: ${CONFIG_NAME}.example`);
  }
  let raw;
  try {
    raw = JSON.parse(stripJsonc(fs.readFileSync(at, "utf8")));
  } catch (error) {
    die(`${at} is not valid JSONC - ${error.message}`);
  }
  if (!isPlainObject(raw)) die(`${at} must hold one JSON object`);
  if (!Array.isArray(raw.code) || raw.code.length === 0 || raw.code.some((g) => typeof g !== "string")) {
    die(`${at}: "code" must be a non-empty array of glob strings`);
  }
  for (const key of ["ignore", "facets"]) {
    if (raw[key] !== undefined && !(key === "facets" ? isPlainObject(raw[key]) : Array.isArray(raw[key]))) {
      die(`${at}: "${key}" must be ${key === "facets" ? "an object" : "an array"}`);
    }
  }
  if (raw.ignore && raw.ignore.some((g) => typeof g !== "string")) {
    die(`${at}: "ignore" must hold glob strings`);
  }
  if (raw.map !== undefined && typeof raw.map !== "string") die(`${at}: "map" must be a string`);
  if (raw.cap !== undefined && !isPlainObject(raw.cap)) die(`${at}: "cap" must be an object`);
  if (raw.synonyms !== undefined && !isPlainObject(raw.synonyms)) die(`${at}: "synonyms" must be an object`);
  for (const [key, value] of Object.entries(raw.synonyms || {})) {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      die(`${at}: synonym "${key}" must be an array of strings`);
    }
  }
  for (const [name, spec] of Object.entries(raw.facets || {})) {
    if (!FACET_NAME.test(name)) die(`${at}: facet name "${name}" must match ${FACET_NAME}`);
    if (!isPlainObject(spec)) die(`${at}: facet "${name}" must be an object`);
    if (spec.glob !== undefined && typeof spec.glob !== "string") {
      die(`${at}: facet "${name}" glob must be a string`);
    }
    if (spec.pattern !== undefined) {
      if (typeof spec.pattern !== "string") die(`${at}: facet "${name}" pattern must be a string`);
      try {
        new RegExp(spec.pattern);
      } catch (error) {
        die(`${at}: facet "${name}" pattern is not a RegExp - ${error.message}`);
      }
    }
    if (spec.summaryFrom !== undefined && typeof spec.summaryFrom !== "string") {
      die(`${at}: facet "${name}" summaryFrom must be a string`);
    }
  }

  const map = (raw.map || DEFAULT_MAP).replace(/^\.\//, "");
  const mapAbs = path.resolve(root, map);
  if (!isInside(root, mapAbs) || mapAbs === path.resolve(root)) {
    die(`${at}: "map" must name a folder inside the repo, not the root`);
  }
  return {
    at,
    root,
    map,
    code: raw.code,
    ignore: [...DEFAULT_IGNORE, `${map}/**`, ...(raw.ignore || [])],
    cap: { ...DEFAULT_CAP, ...(raw.cap || {}) },
    facets: raw.facets || {},
    synonyms: raw.synonyms || {},
  };
}

// ---------- paths ----------

function realOrNull(p) {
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

function containedPath(root, target) {
  const rootAbs = path.resolve(root);
  const base = realOrNull(rootAbs) || rootAbs;
  const full = path.resolve(rootAbs, target);
  if (!isInside(rootAbs, full)) return null;
  let probe = full;
  const tail = [];
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) return null;
    tail.unshift(path.basename(probe));
    probe = parent;
  }
  const real = realOrNull(probe);
  if (!real || !isInside(base, real)) return null;
  return tail.length === 0 ? full : path.join(real, ...tail);
}

// ---------- glob ----------

const escapeRe = (c) => (/[.*+?^${}()|[\]\\]/.test(c) ? `\\${c}` : c);

function globToRegExp(glob) {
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
        out += `(?:${source.slice(i + 1, end).split(",").map((p) => p.split("").map(escapeRe).join("")).join("|")})`;
        i = end + 1;
        continue;
      }
    }
    out += escapeRe(c);
    i += 1;
  }
  return new RegExp(`^${out}$`);
}

function compileGlobs(globs) {
  return globs.map((glob) => ({ glob, re: globToRegExp(glob) }));
}

const matchesAny = (value, compiled) => compiled.some((g) => g.re.test(value));

// ---------- walk ----------

function walk(root, config) {
  const ignore = compileGlobs(config.ignore);
  const out = [];
  const seen = new Set();

  function visit(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      warn(`cannot read ${path.relative(root, dir) || "."}`);
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (entry.isSymbolicLink()) {
        const real = realOrNull(full);
        if (!real || !isInside(realOrNull(root) || path.resolve(root), real)) {
          warn(`skip symlink that leaves the repo: ${rel}`);
          continue;
        }
        let stat;
        try {
          stat = fs.statSync(full);
        } catch {
          continue;
        }
        if (stat.isDirectory()) {
          warn(`skip symlinked folder: ${rel}`);
          continue;
        }
      }
      if (entry.isDirectory()) {
        if (matchesAny(`${rel}/x`, ignore) || matchesAny(rel, ignore)) continue;
        visit(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (matchesAny(rel, ignore)) continue;
      if (seen.has(rel)) continue;
      seen.add(rel);
      out.push(rel);
    }
  }

  visit(root);
  return out.sort();
}

// ---------- hashing ----------

// git hashes the LF form of a text file. A checkout with core.autocrlf (Windows) holds CRLF.
function lfForm(buffer) {
  if (buffer.includes(0) || !buffer.includes("\r\n")) return buffer;
  return Buffer.from(buffer.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
}

function digest(root, buffer) {
  const isGit = fs.existsSync(path.join(root, ".git"));
  const hash = isGit ? crypto.createHash("sha1").update(`blob ${buffer.length}\0`) : crypto.createHash("sha256");
  return hash.update(buffer).digest("hex").slice(0, 12);
}

const hashBytes = (root, buffer) => digest(root, lfForm(buffer));

function readSource(root, rel) {
  const full = containedPath(root, rel);
  if (!full) return null;
  try {
    if (!fs.statSync(full).isFile()) return null;
    return fs.readFileSync(full);
  } catch {
    return null;
  }
}

function trackedFiles(root) {
  if (!fs.existsSync(path.join(root, ".git"))) return null;
  const res = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (res.error || res.status !== 0) return null;
  return new Set(res.stdout.split("\0").filter(Boolean));
}

// ---------- pages ----------

const pagePath = (root, config, name) => path.join(root, config.map, `${name}.md`);

function splitCells(line) {
  const body = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells = [];
  let current = "";
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === "\\" && body[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (body[i] === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += body[i];
  }
  cells.push(current.trim());
  return cells;
}

const escapeCell = (value) => String(value).replace(/\r?\n/g, " ").replace(/\|/g, "\\|");

function parsePage(text) {
  const rows = [];
  let basis = [];
  let malformed = false;
  for (const line of text.split(/\r?\n/)) {
    const base = line.match(/^basis:\s*(.+)$/i);
    if (base) {
      basis = base[1]
        .split(",")
        .map((pair) => pair.trim())
        .filter(Boolean)
        .map((pair) => {
          const m = pair.match(/^(.+)@([0-9a-fA-F]{12})$/);
          return m ? { path: m[1], hash: m[2].toLowerCase() } : { path: pair, hash: null };
        });
      malformed = basis.some((pair) => pair.hash === null);
      continue;
    }
    if (!line.startsWith("|")) continue;
    const cells = splitCells(line);
    if (cells.length < 3) continue;
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (cells[0].toLowerCase() === "location") continue;
    if (cells[0] === "-") continue;
    rows.push({ location: cells[0], label: cells[1], summary: cells.slice(2).join(" | ") });
  }
  assignOrdinals(rows);
  return { rows, basis, malformed };
}

const fileOf = (row) => row.location.replace(/:\d+$/, "");
const mergeKey = (row) => `${fileOf(row)}\u0000${row.label}\u0000${row.ord ?? 0}`;

function frontmatterValue(text, key) {
  if (!text.startsWith("---")) return null;
  const end = text.indexOf("\n---", 3);
  if (end === -1) return null;
  for (const line of text.slice(3, end).split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (m && m[1] === key) return m[2].replace(/^["']|["']$/g, "").trim();
  }
  return null;
}

function firstSentence(text) {
  const cut = text.split(/(?<=\.)\s/)[0] || text;
  return cut.slice(0, 200);
}

function assignOrdinals(rows) {
  const seen = new Map();
  for (const row of rows) {
    const key = `${fileOf(row)}\u0000${row.label}`;
    const n = seen.get(key) || 0;
    seen.set(key, n + 1);
    row.ord = n;
  }
}

function renderPage(facet, rows, sources, previous) {
  const keep = new Map();
  let dropped = 0;
  if (previous) {
    for (const row of previous.rows) {
      if (!row.summary) continue;
      keep.set(mergeKey(row), row.summary);
    }
  }
  const previousKeys = new Set(previous ? previous.rows.map(mergeKey) : []);
  const body = rows
    .map((row) => {
      const summary = keep.get(mergeKey(row)) || row.summary || "";
      if (!summary && keep.size > 0 && !previousKeys.has(mergeKey(row))) {
        const sameFile = previous.rows.some((p) => fileOf(p) === fileOf(row));
        if (sameFile) dropped += 1;
      }
      return `| ${escapeCell(row.location)} | ${escapeCell(row.label)} | ${escapeCell(summary)} |`;
    })
    .join("\n");;
  const text = [
    `# ${facet[0].toUpperCase()}${facet.slice(1)}`,
    "",
    "Generated by repo-map-scan. Do not edit the structure.",
    "Fill the last column with what the thing does.",
    "",
    `Facet: ${facet}`,
    `Rows: ${rows.length}`,
    `Sources: ${sources.length}`,
    "",
    "| Location | Match | What it does |",
    "| --- | --- | --- |",
    body || "| - | - | - |",
    "",
    `Basis: ${sources.map((s) => `${s.path}@${s.hash}`).join(", ")}`,
    "",
  ].join("\n");
  if (dropped > 0) warn(`${facet}: ${dropped} summary cell(s) cleared because the match changed`);
  return text;
}

// ---------- scan ----------

function scan(root, config, { quiet = false } = {}) {
  problems.length = 0;
  const files = walk(root, config);
  const code = compileGlobs(config.code);
  const codeFiles = files.filter((f) => matchesAny(f, code));
  if (codeFiles.length === 0) {
    console.error(`repo-map-scan: "code" matched 0 files`);
    return 1;
  }

  let mapped = 0;
  const tracked = trackedFiles(root);
  for (const name of Object.keys(config.facets)) {
    const spec = config.facets[name] || {};
    const re = spec.pattern ? new RegExp(spec.pattern) : null;
    const glob = compileGlobs([spec.glob || "{src,app,lib}/**"]);
    const matched = files.filter((f) => matchesAny(f, glob));
    if (matched.length === 0) {
      fail(`facet "${name}": glob ${spec.glob || "(default)"} matched 0 files`);
      continue;
    }
    const target = containedPath(root, path.join(config.map, `${name}.md`));
    if (!target) {
      fail(`facet "${name}": page path leaves the map folder`);
      continue;
    }
    const rows = [];
    const sources = [];
    for (const file of matched) {
      if (!re) {
        const raw = readSource(root, file);
        if (raw === null) {
          warn(`cannot read ${file}`);
          continue;
        }
        rows.push({ location: file, label: "-" });
        sources.push({ path: file, hash: hashBytes(root, raw) });
        continue;
      }
      const raw = readSource(root, file);
      if (raw === null) {
        warn(`cannot read ${file}`);
        continue;
      }
      const lines = raw.toString("utf8").split(/\r?\n/);
      let hit = false;
      for (let i = 0; i < lines.length; i += 1) {
        const m = lines[i].match(re);
        if (!m) continue;
        hit = true;
        rows.push({ location: `${file}:${i + 1}`, label: (m[1] || m[0] || "-").slice(0, 120) });
      }
      if (hit) sources.push({ path: file, hash: hashBytes(root, raw) });
    }
    if (rows.length === 0) {
      fail(`facet "${name}": 0 rows - the pattern matched nothing`);
      continue;
    }
    if (tracked) {
      const loose = [...new Set(rows.map((r) => fileOf(r).replace(/:\d+$/, "")))].filter((f) => !tracked.has(f));
      if (loose.length) {
        warn(
          `facet "${name}": ${loose.length} source(s) are not tracked by git (${loose.slice(0, 3).join(", ")}) - a row will break when the file is removed`
        );
      }
    }
    if (rows.length > config.cap.rows) warn(`facet "${name}": ${rows.length} rows, cap ${config.cap.rows}`);
    assignOrdinals(rows);
    if (spec.summaryFrom) {
      const cache = new Map();
      for (const row of rows) {
        const file = fileOf(row);
        if (!cache.has(file)) {
          const rawFile = readSource(root, file);
          cache.set(file, rawFile ? frontmatterValue(rawFile.toString("utf8"), spec.summaryFrom) : null);
        }
        const value = cache.get(file);
        if (value) row.summary = firstSentence(value);
      }
    }
    const previous = fs.existsSync(target) ? parsePage(fs.readFileSync(target, "utf8")) : null;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, renderPage(name, rows, sources, previous));
    mapped += 1;
    if (!quiet) console.log(`${name}: ${rows.length} rows in ${matched.length} files -> ${path.relative(root, target)}`);
  }

  if (Object.keys(config.facets).length > config.cap.pages) {
    warn(`${Object.keys(config.facets).length} facets, cap ${config.cap.pages}`);
  }

  const toRead = [];
  for (const name of Object.keys(config.facets)) {
    const page = parsePage(
      fs.existsSync(pagePath(root, config, name)) ? fs.readFileSync(pagePath(root, config, name), "utf8") : ""
    );
    for (const row of page.rows) {
      const file = row.location.split(":")[0];
      if (!toRead.includes(file)) toRead.push(file);
    }
  }
  for (const file of codeFiles) {
    if (toRead.length >= config.cap.aiFiles) break;
    if (!toRead.includes(file)) toRead.push(file);
  }
  const capped = toRead.slice(0, config.cap.aiFiles);
  if (codeFiles.length > config.cap.aiFiles) {
    warn(`${codeFiles.length} code files, cap.aiFiles ${config.cap.aiFiles}; the read pass is partial`);
  }
  const listPath = containedPath(root, path.join(config.map, "TO-READ.md"));
  if (!listPath) {
    fail(`TO-READ path leaves the map folder`);
  } else {
    fs.mkdirSync(path.dirname(listPath), { recursive: true });
    fs.writeFileSync(
      listPath,
      [
        "# To read",
        "",
        `Files: ${capped.length} of ${codeFiles.length}. Cap: ${config.cap.aiFiles}.`,
        "",
        ...capped.map((file, i) => `${i + 1}. ${file}`),
        "",
      ].join("\n")
    );
  }

  if (problems.length) {
    console.error(`repo-map-scan: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  ${p}`);
    return 1;
  }
  if (!quiet) console.log(`map: ${mapped} facet(s), ${codeFiles.length} code file(s)`);
  return 0;
}

// ---------- verify ----------

function verify(root, config, { quiet = false } = {}) {
  problems.length = 0;
  let checked = 0;
  for (const name of Object.keys(config.facets)) {
    const target = containedPath(root, path.join(config.map, `${name}.md`));
    if (!target || !fs.existsSync(target)) {
      fail(`page "${name}": missing at ${config.map}/${name}.md`);
      continue;
    }
    const page = parsePage(fs.readFileSync(target, "utf8"));
    if (page.basis.length === 0) {
      fail(`page "${name}": no Basis line`);
      continue;
    }
    if (page.malformed) {
      fail(`page "${name}": a Basis pair is not path@12hex`);
      continue;
    }
    for (const pair of page.basis) {
      const rowsFor = page.rows.filter(
        (r) => r.location === pair.path || r.location.startsWith(`${pair.path}:`)
      );
      const row =
        rowsFor.length === 0
          ? pair.path
          : rowsFor.length === 1
            ? rowsFor[0].location
            : `${rowsFor[0].location} .. ${rowsFor[rowsFor.length - 1].location}`;
      checked += 1;
      const raw = readSource(root, pair.path);
      if (raw === null) {
        if (!quiet) console.log(`missing | ${name} | ${row} | ${pair.path}`);
        fail(`page "${name}" row ${row}: source is absent or outside the repo (${pair.path})`);
        continue;
      }
      const actual = hashBytes(root, raw);
      if (actual === pair.hash || digest(root, raw) === pair.hash) {
        if (!quiet) console.log(`fresh   | ${name} | ${row} | ${pair.path}`);
        continue;
      }
      if (!quiet) console.log(`stale   | ${name} | ${row} | ${pair.path}`);
      fail(`page "${name}" row ${row}: stale (${pair.path}@${pair.hash}, actual ${actual})`);
    }
  }
  if (problems.length) {
    console.error(`repo-map-scan: ${problems.length} problem(s)`);
    for (const p of problems) console.error(`  ${p}`);
    return 1;
  }
  if (!quiet) console.log(`verify: ${checked} basis pair(s) fresh`);
  return 0;
}

// ---------- check ----------

function must(ok, message) {
  if (!ok) throw new Error(message);
}

function silently(fn) {
  const saved = console.error;
  console.error = () => {};
  try {
    return fn();
  } finally {
    console.error = saved;
  }
}

function makeFixture(dir, { git = true } = {}) {
  fs.mkdirSync(path.join(dir, "src/filler"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src/routes"), { recursive: true });
  if (git) fs.mkdirSync(path.join(dir, ".git"));
  for (let i = 0; i < 9990; i += 1) {
    fs.writeFileSync(path.join(dir, `src/filler/f${i}.ts`), `export const v${i} = ${i};\n`);
  }
  for (let i = 0; i < 10; i += 1) {
    const lines = [1, 2, 3, 4].map((n) => `export const route${n} = route('/api/r${i}/${n}');`);
    fs.writeFileSync(path.join(dir, `src/routes/r${i}.ts`), lines.join("\n") + "\n");
  }
  fs.writeFileSync(
    path.join(dir, CONFIG_NAME),
    `{
  // generated fixture
  "code": ["src/**"],
  "cap": { "aiFiles": 50 },
  "facets": {
    "endpoints": { "glob": "src/routes/**/*.ts", "pattern": "route\\\\('([^']+)'\\\\)" }
  }
}
`
  );
}

function check() {
  silentWarnings = true;
  const dir = path.join(os.tmpdir(), `repo-map-check-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true });
  try {
    makeFixture(dir);
    const config = loadConfig(dir);

    const scanStarted = Date.now();
    const scanCode = scan(dir, config, { quiet: true });
    const scanMs = Date.now() - scanStarted;
    must(scanCode === 0, `scan exited ${scanCode} on the fixture`);

    const page = parsePage(fs.readFileSync(pagePath(dir, config, "endpoints"), "utf8"));
    must(page.rows.length === 40, `endpoints rows = ${page.rows.length}, want 40`);
    must(page.basis.length === 10, `endpoints sources = ${page.basis.length}, want 10`);

    const verifyStarted = Date.now();
    const verifyCode = verify(dir, config, { quiet: true });
    const verifyMs = Date.now() - verifyStarted;
    must(verifyCode === 0, `verify exited ${verifyCode} on a fresh map`);
    must(scanMs + verifyMs < 10000, `scan plus verify took ${scanMs + verifyMs} ms, budget 10000`);

    const cli = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "scan"], {
      cwd: dir,
      encoding: "utf8",
    });
    must(cli.status === 0, `cli scan exited ${cli.status}: ${cli.stderr}`);

    // A changed source turns the page stale and names the row.
    fs.writeFileSync(path.join(dir, "src/routes/r0.ts"), "export const route9 = route('/api/changed');\n");
    must(silently(() => verify(dir, config, { quiet: true })) === 1, "verify passed after a source changed");
    must(
      problems.some((p) => p.includes("endpoints") && p.includes("src/routes/r0.ts")),
      "the stale report does not name the page and the source"
    );

    // A summary survives a line shift when the match is unchanged, and is
    // cleared when the match changes.
    scan(dir, config, { quiet: true });
    const target = pagePath(dir, config, "endpoints");
    const seeded = fs
      .readFileSync(target, "utf8")
      .replace("| src/routes/r1.ts:1 | /api/r1/1 |  |", "| src/routes/r1.ts:1 | /api/r1/1 | keeps this |")
      .replace("| src/routes/r1.ts:2 | /api/r1/2 |  |", "| src/routes/r1.ts:2 | /api/r1/2 | drops this |");
    fs.writeFileSync(target, seeded);
    fs.writeFileSync(
      path.join(dir, "src/routes/r1.ts"),
      ["// shift", "route('/api/r1/1');", "route('/api/r1/9');", "route('/api/r1/3');", "route('/api/r1/4');"].join("\n") + "\n"
    );
    silently(() => scan(dir, config, { quiet: true }));
    const merged = fs.readFileSync(target, "utf8");
    must(merged.includes("| src/routes/r1.ts:2 | /api/r1/1 | keeps this |"), "a summary was lost across a line shift");
    must(!merged.includes("drops this"), "a summary moved onto a different match");

    // A non-UTF8 byte hashes the same on scan and verify.
    const latin = path.join(dir, "src/routes/latin.ts");
    fs.writeFileSync(latin, Buffer.concat([Buffer.from("route('/api/latin'); "), Buffer.from([0xc3])]));
    scan(dir, config, { quiet: true });
    must(silently(() => verify(dir, config, { quiet: true })) === 0, "verify rejected a non-UTF8 source");

    // A CRLF checkout hashes as its LF form, so a page written on Linux stays fresh on Windows.
    const eol = path.join(dir, "src/routes/eol.ts");
    fs.writeFileSync(eol, "route('/api/eol');\n");
    scan(dir, config, { quiet: true });
    fs.writeFileSync(eol, "route('/api/eol');\r\n");
    must(silently(() => verify(dir, config, { quiet: true })) === 0, "verify rejected a CRLF copy of an unchanged source");
    const eolPage = pagePath(dir, config, "endpoints");
    const crlfHash = digest(dir, Buffer.from("route('/api/eol');\r\n"));
    fs.writeFileSync(
      eolPage,
      fs.readFileSync(eolPage, "utf8").replace(/(src\/routes\/eol\.ts@)[0-9a-f]{12}/, `$1${crlfHash}`)
    );
    must(silently(() => verify(dir, config, { quiet: true })) === 0, "verify rejected a hash made from the CRLF bytes");

    // Two rows with the same match keep separate summaries.
    const dup = path.join(dir, "src/routes/dup.ts");
    fs.writeFileSync(dup, "route('/same');\nroute('/same');\n");
    fs.writeFileSync(
      path.join(dir, CONFIG_NAME),
      `{ "code": ["src/**"], "facets": { "endpoints": { "glob": "src/routes/dup.ts", "pattern": "route\\\\('([^']+)'\\\\)" } } }`
    );
    const dupConfig = loadConfig(dir);
    scan(dir, dupConfig, { quiet: true });
    const dupTarget = pagePath(dir, dupConfig, "endpoints");
    fs.writeFileSync(
      dupTarget,
      fs
        .readFileSync(dupTarget, "utf8")
        .replace("| src/routes/dup.ts:2 | /same |  |", "| src/routes/dup.ts:2 | /same | second only |")
    );
    scan(dir, dupConfig, { quiet: true });
    const dupText = fs.readFileSync(dupTarget, "utf8");
    must(dupText.includes("| src/routes/dup.ts:2 | /same | second only |"), "a duplicate-match summary was lost");
    must(!dupText.includes("| src/routes/dup.ts:1 | /same | second only |"), "a duplicate-match summary moved to row 1");

    // An absent source is missing, not a throw, and a Basis path with interior
    // traversal is refused.
    const traversal = path.join(dir, "src/routes/r2.ts");
    fs.writeFileSync(traversal, "route('/api/r2/1');\n");
    fs.writeFileSync(
      path.join(dir, CONFIG_NAME),
      `{ "code": ["src/**"], "facets": { "endpoints": { "glob": "src/routes/r2.ts", "pattern": "route\\\\('([^']+)'\\\\)" } } }`
    );
    const narrow = loadConfig(dir);
    scan(dir, narrow, { quiet: true });
    const narrowTarget = pagePath(dir, narrow, "endpoints");
    fs.rmSync(traversal);
    must(silently(() => verify(dir, narrow, { quiet: true })) === 1, "verify passed after a source was removed");
    must(problems.some((p) => p.includes("absent")), "a removed source is not reported as absent");
    fs.writeFileSync(traversal, "route('/api/r2/1');\n");
    scan(dir, narrow, { quiet: true });
    fs.writeFileSync(
      narrowTarget,
      fs.readFileSync(narrowTarget, "utf8").replace(/Basis: .+/, "Basis: src/../../outside.txt@000000000000")
    );
    must(silently(() => verify(dir, narrow, { quiet: true })) === 1, "verify accepted a path that leaves the repo");
    must(problems.some((p) => p.includes("outside the repo")), "the traversal failure does not name the cause");

    // A facet name that leaves the map folder is refused.
    fs.writeFileSync(
      path.join(dir, CONFIG_NAME),
      `{ "code": ["src/**"], "facets": { "../../victim": { "glob": "src/**" } } }`
    );
    const badName = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "scan"], {
      cwd: dir,
      encoding: "utf8",
    });
    must(badName.status === 2, `a facet name with ../ exited ${badName.status}, want 2`);
    must(badName.stderr.includes("facet name"), "the facet-name failure does not name the field");

    // A synonym value that is not an array of strings is refused.
    fs.writeFileSync(
      path.join(dir, CONFIG_NAME),
      `{ "code": ["src/**"], "synonyms": { "a": 5 }, "facets": {} }`
    );
    const badSynonym = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "scan"], {
      cwd: dir,
      encoding: "utf8",
    });
    must(badSynonym.status === 2, `a bad synonym value exited ${badSynonym.status}, want 2`);
    must(badSynonym.stderr.includes("synonym"), "the synonym failure does not name the key");

    // A map folder that is a symlink out of the repo is refused, and nothing is
    // written outside.
    const outside = path.join(os.tmpdir(), `repo-map-out-${process.pid}`);
    fs.rmSync(outside, { recursive: true, force: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.rmSync(path.join(dir, ".repo-map"), { recursive: true, force: true });
    fs.symlinkSync(outside, path.join(dir, ".repo-map"));
    fs.writeFileSync(
      path.join(dir, CONFIG_NAME),
      `{ "code": ["src/**"], "map": ".repo-map", "facets": { "endpoints": { "glob": "src/routes/**/*.ts", "pattern": "route\\\\('([^']+)'\\\\)" } } }`
    );
    const linkConfig = loadConfig(dir);
    must(silently(() => scan(dir, linkConfig, { quiet: true })) === 1, "a symlinked map folder was accepted");
    must(!fs.existsSync(path.join(outside, "endpoints.md")), "scan wrote through a symlinked map folder");
    fs.rmSync(outside, { recursive: true, force: true });

    // A wrong pattern fails the scan and names the facet.
    const badDir = `${dir}-bad`;
    fs.rmSync(badDir, { recursive: true, force: true });
    makeFixture(badDir, { git: false });
    fs.writeFileSync(
      path.join(badDir, CONFIG_NAME),
      `{ "code": ["src/**"], "facets": { "endpoints": { "glob": "src/routes/**/*.ts", "pattern": "notHere[A-Z]+" } } }`
    );
    const badConfig = loadConfig(badDir);
    must(silently(() => scan(badDir, badConfig, { quiet: true })) === 1, "a zero-row facet did not fail the scan");
    must(
      problems.some((p) => p.includes("endpoints") && p.includes("0 rows")),
      "the failure does not name the facet and the cause"
    );

    // The same fixture without .git uses the server's sha256 rule and stays fresh.
    fs.writeFileSync(
      path.join(badDir, CONFIG_NAME),
      `{ "code": ["src/**"], "facets": { "endpoints": { "glob": "src/routes/**/*.ts", "pattern": "route\\\\('([^']+)'\\\\)" } } }`
    );
    const plainConfig = loadConfig(badDir);
    must(scan(badDir, plainConfig, { quiet: true }) === 0, "scan failed on a non-git fixture");
    must(verify(badDir, plainConfig, { quiet: true }) === 0, "a non-git fixture is not fresh against its own hash");

    // A glob with no files fails the scan.
    fs.writeFileSync(
      path.join(badDir, CONFIG_NAME),
      `{ "code": ["src/**"], "facets": { "services": { "glob": "**/Dockerfile" } } }`
    );
    const emptyConfig = loadConfig(badDir);
    must(silently(() => scan(badDir, emptyConfig, { quiet: true })) === 1, "an empty glob did not fail the scan");
    must(
      problems.some((p) => p.includes("services") && p.includes("0 files")),
      "the failure does not name the empty facet"
    );

    fs.rmSync(badDir, { recursive: true, force: true });
    silentWarnings = false;
    console.log(
      `repo-map-scan: ok - 10k fixture, scan ${scanMs} ms, verify ${verifyMs} ms, 40 rows; merge, duplicate match, absent source, non-utf8, traversal, zero-row and non-git gates hold`
    );
    return 0;
  } catch (error) {
    console.error(`repo-map-scan: check FAIL - ${error.message}`);
    return 1;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- main ----------

function main(argv) {
  if (argv.includes("--check")) return check();
  const first = argv[0];
  const command = first === "scan" || first === "verify" ? first : "scan";
  if (first && !first.startsWith("-") && !["scan", "verify"].includes(first)) {
    console.error(`repo-map-scan: unknown command "${first}" - use scan or verify`);
    return 2;
  }
  const configAt = argv.indexOf("--config");
  const root = process.cwd();
  const config = loadConfig(root, configAt === -1 ? undefined : argv[configAt + 1]);
  return command === "scan" ? scan(root, config) : verify(root, config);
}

process.exit(main(process.argv.slice(2)));
