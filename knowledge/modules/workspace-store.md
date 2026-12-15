# workspace-store

Purpose: keeps durable memory across sessions and agents, and keeps long text
outside the context window, in local files under `~/.factory/`.

Entry points:

- `scripts/workspace-store.mjs:1` owns the store: `remember`, `recall`,
  `addContext`, `searchContext`, `getContext`, `listContext`.
- `scripts/memory.mjs:1` is the CLI for memory: `remember`, `recall`, `list`,
  `--json`, `--check`.
- `scripts/context.mjs:1` is the CLI for context: `add`, `search`, `show`,
  `list`, `--json`, `--check`.
- `scripts/knowledge-mcp.mjs:1` exposes the same store as MCP tools
  `remember`, `recall`, `context_add`, `context_search`, `context_get`.

Invariants:

- Memory is append-only JSONL at `~/.factory/memory/memory.jsonl`. Scope is
  `global` or `project`; kind is `fact`, `preference`, `decision`, `learning` or
  `note`.
- An identical memory text returns the existing id with `duplicate: true`.
  Memory ids are `m-` plus 12 hash characters.
- Context entries are one JSON file per entry at `~/.factory/context/<id>.json`.
  Ids are `c-` plus 12 hash characters; any other id is refused.
- `addContext` returns a bounded preview with headings, signal lines, first and
  last lines, never the whole text.
- `searchContext` returns bounded line hits with line numbers. `getContext`
  returns a bounded slice; `lines` is capped at 200.
- Each memory entry is capped at 4000 characters. Each context entry is capped
  at 5 MB. The whole context file is stored; output to the model is bounded.
- `FACTORY_HOME`, `FACTORY_MEMORY_DIR` and `FACTORY_CONTEXT_DIR` override the
  default paths.
- The store never writes into the repository. It writes only under the memory
  and context folders.

Guard: `node scripts/memory.mjs --check && node scripts/context.mjs --check &&
node scripts/knowledge-mcp.mjs --check` use temp folders for every fixture.

Gotchas:

- Reinstall keeps `memory/` and `context/`; it replaces only `scripts/`,
  `skills/` and `knowledge/`.
- Never store secrets. Memory and context are plain local files.
- Recall scores tokens in the query; a query with no matching term returns the
  recent entries.

Basis: scripts/workspace-store.mjs@ddea7b118f2d, scripts/memory.mjs@86bafa65da75, scripts/context.mjs@e66f56139f41
