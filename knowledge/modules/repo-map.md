# repo-map

Purpose: builds structural facet pages for any repository from one config file,
so the server answers "where are the endpoints?" on a repo it has never seen.

Entry points:

- `scripts/repo-map-scan.mjs:1` runs `scan` and `verify`; `--check` runs a 10k
  file fixture.
- `.repo-map.jsonc:1` is the per-repo contract: globs, facets, patterns, caps.
- `knowledge/repo-map/` holds the generated pages and `TO-READ.md`.

Invariants:

- The scanner writes structure. A person or an agent writes each summary. A
  facet may quote a declared field with `summaryFrom`.
- A facet with zero rows, zero files or a bad regex fails the scan.
- A pattern is RegExp source with one capture group. Group 1 labels the row.
- The server reads the pages. It never runs the scanner and never writes.
- `TO-READ.md` bounds the pass at `cap.aiFiles`; a short list sets `partial`
  on `map`.
- Re-scan keeps a summary when the file and the match are unchanged. The key is
  file, match and ordinal, so a moved line keeps its text.
- The configured map folder is indexed even when it sits outside `knowledge/`.

Guard: `node scripts/repo-map-scan.mjs --check && node scripts/knowledge-mcp.mjs --check`

Gotchas:

- A pattern that matches nothing would be silent. The scan makes it a failure.
- The map folder is committed, so `Basis:` hashes stay stable across clones.
- A stale row is reported, not fixed. Run `scan`, then refill the changed rows.
- The scanner is a separate file from the server: the server stays read-only.

Basis: scripts/repo-map-scan.mjs@dd1493e78df5, .repo-map.jsonc@e90dfaffe2e8
