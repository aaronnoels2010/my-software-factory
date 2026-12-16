# status

Purpose: answers "what is open and is the setup healthy?" in one compact
object and one short text view: open goals and todos for the project folder,
memory totals and digest state, recent context, stale knowledge pages and
install health.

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
- The knowledge section reuses `scanKnowledge` from `scripts/doctor.mjs`; the
  install section reuses the doctor checks.
- `--no-install` and `--no-knowledge` return explicit skipped flags, not empty
  success objects.
- The CLI and the MCP tool build the same object; the tool takes boolean
  `includeInstall` and `includeKnowledge` and rejects other arguments.

Guard: `node scripts/status.mjs --check` runs fixtures for goals, todos,
memory, context, stale knowledge and install checks; `node
scripts/knowledge-mcp.mjs --check` covers the MCP `status` call.

Gotchas:

- The install section runs the doctor and checks store writability, so it
  creates store folders if missing.
- The knowledge section reads `knowledge/` from the factory root, not from the
  project folder; pass `--root` when checking another checkout.

Basis: scripts/status.mjs@42685a7d70df, scripts/doctor.mjs@da8b708c3379, scripts/knowledge-mcp.mjs@b26861f4455b
