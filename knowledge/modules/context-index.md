# context-index

Purpose: builds a local, rebuildable SQLite/FTS5 index of repository
instructions, docs, skills, knowledge pages, scripts, evals and CI files;
serves cited search results, token-budgeted context packs and graph impact
queries without mutating tracked files or calling the network.

Entry points:

- `scripts/context-index.mjs:1` owns `build`, `search`, `pack`, `impact`,
  `status` and `--check`. It uses Node's built-in `node:sqlite` and writes only
  to the derived index database.
- `scripts/knowledge-mcp.mjs:1` exposes `context_index_build`,
  `context_index_status`, `context_index_search`, `context_pack` and
  `context_impact`.
- `scripts/status.mjs:1`, `scripts/doctor.mjs:1` and `scripts/install.mjs:1`
  report freshness and preserve the cache directory across update/uninstall.

Invariants:

- Default database: `FACTORY_CONTEXT_INDEX_DB` when set, otherwise
  `<FACTORY_CONTEXT_INDEX_DIR or FACTORY_HOME/context-index>/index-<sha256(real root)[0..12]>.sqlite`.
  The cache contains schema version 1 tables for metadata, sources, chunks,
  FTS5 chunks and relative links.
- Sources are the fixed index globs for Markdown, scripts and workflow YAML;
  symlinks are skipped, ignored directories are excluded, files over 512 KB
  and binary files are skipped. Secrets are redacted before chunks are stored
  and chunk lines stay project-relative.
- Markdown is chunked by heading outside fenced code blocks within 2400
  characters, 60 lines and 1200 estimated tokens; code and other text are
  indexed in whole blocks. Each source has a SHA-256 content hash;
  `build --incremental` updates changed, new or removed sources and re-resolves
  relative links when the file set changes. A full build writes a temporary
  database and atomically replaces the target.
- Graph edges include Markdown relative links, JS/TS relative imports or
  exports, and `Basis: path@hash` references. `impact` traverses outgoing,
  incoming and reachable edges with depth capped at 30 and 5000 nodes.
- `search` supports any/all query modes, result limits and path prefixes;
  citations carry path, line range and heading plus fresh/stale status.
  `pack` combines queries into a bounded Markdown context pack (default 4000
  estimated tokens, 12 results) and warns when cited sources are stale.
- The index is derived evidence only. Rebuild it after source edits; never
  edit the SQLite file or treat it as canonical repository knowledge.

Guard: `node scripts/context-index.mjs --check` creates a temporary repository
and index and checks FTS search, heading chunks, citations, secret redaction,
incremental rebuilds and deletion, link/import/Basis edges, impact traversal,
token budgets, freshness and stale reporting. `node scripts/knowledge-mcp.mjs
--check` covers the MCP wrappers.

Gotchas:

- FTS search is lexical, not semantic. Use multiple query angles in one `pack`
  call when terminology varies; synonyms are not inferred.
- Stale results are reported, not repaired. Re-run `build` or `build
  --incremental` after edits; a missing or invalid database returns explicit
  status instead of silently building. `status` and context-index health hash
  the indexable files to detect drift, so they do more work than reading the
  stored database alone.
- The index only covers the fixed globs for Markdown, scripts and workflow YAML;
  `runs/`, ignored directories, dot directories (except `.github`) and files
  outside those globs are not searched. Use `rg` or widen the globs when a
  question reaches beyond the index.

Basis: scripts/context-index.mjs@d116a1e78e14, scripts/workspace-store.mjs@574328e3a585, scripts/knowledge-mcp.mjs@fba5d58ab22b, scripts/status.mjs@54f274cbc2f9, scripts/doctor.mjs@407bc356fc2c, scripts/install.mjs@b27464e03e75
