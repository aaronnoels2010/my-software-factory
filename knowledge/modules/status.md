# status

Purpose: answers "what is open and is the setup healthy?" in one compact
object and one short text view: open goals and todos for the project folder,
memory totals and digest state, recent context, outcome evidence rollup,
context index freshness, stale knowledge pages and install health.

Entry points:

- `scripts/status.mjs:1` builds the status and prints the text view; `--json`
  prints the object, `--project`, `--root` and `--home` override paths,
  `--no-install` and `--no-knowledge` skip the slower sections, `--check` runs
  fixtures.
- `scripts/knowledge-mcp.mjs:1` exposes the same object as the `status` tool.

Invariants:

- Goals and todos come from the project store only; completed entries are
  hidden.
- Memory reports total, global and project counts plus whether `digest.md`
  exists.
- Context reports total entries and the most recent three.
- Evidence reports event and outcome-run counts, compact rollups, and whether
the ledger is readable; unknown tokens and cost remain `null`.
- Context index reports existence, freshness, stale source counts and the
cached chunk/link counts for the active project (`--project`, default cwd;
the MCP server uses cwd). `--root` is the factory checkout for knowledge and
install checks, not the index target. Missing or stale state is reported,
never repaired.
- The knowledge section reuses `scanKnowledge` from `scripts/doctor.mjs`; the
  install section reuses the doctor checks.
- `--no-install` and `--no-knowledge` return explicit skipped flags, not empty
  success objects.
- The CLI and the MCP tool build the same object; the tool takes boolean
  `includeInstall` and `includeKnowledge` and rejects other arguments.

Guard: `node scripts/status.mjs --check` runs fixtures for goals, todos,
memory, context, evidence, context-index freshness, stale knowledge and install
checks; `node scripts/knowledge-mcp.mjs --check` covers the MCP `status` call.

Gotchas:

- The install section runs the doctor and checks store writability, so it
  creates store folders if missing.
- The knowledge section reads `knowledge/` from the factory root, not from the
  project folder; pass `--root` when checking another checkout. The context
  index follows `--project` so `status` and the MCP context index tools report
  the same repository.

Basis: scripts/status.mjs@54f274cbc2f9, scripts/doctor.mjs@189dee9b6650, scripts/context-index.mjs@d116a1e78e14
