# knowledge-mcp

Purpose: answers "where does X live?" and "which pages are stale?" from
`knowledge/`, `skills/` and `runs/`, and exposes the persistent memory, context,
todo and goal stores plus the status dashboard, so a cold agent orients with
fewer reads, keeps long output out of the context window and resumes open
work.

Entry points:

- `scripts/knowledge-mcp.mjs:1` starts the stdio server; `--check` runs the self test.
- `opencode.jsonc:1` connects the server to OpenCode.

Invariants:

- Markdown is the only truth for repo knowledge. The server never writes to the
  repo and never uses the network. Store tools write only under
  `~/.factory/memory/`, `~/.factory/context/`, `~/.factory/todo/` and
  `~/.factory/goal/`.
- Modules and decisions come from `MAP.md`; skills and runs are computed per call.
- Every read resolves through `realpath`; a path outside the repo root is refused.
- Canonical trees are indexed before any alias, so an alias cannot hide a record.
- A `Basis:` hash is 12 hex characters. A wrong, empty or absent target is `missing`.
- `map` returns pointers. `search` returns up to 5 hits, each with a verdict.
- A repo map in `.repo-map.jsonc` adds a `facets` group to `map` and tiers 1
  and 2 to `search`. With no config, both replies are unchanged.
- `search` names the tier it used. `tier: 2` reads code bodies and sets
  `truncated` when it stops at the cap.
- Seventeen tools: `map`, `search`, `status`, `remember`, `recall`,
  `context_add`, `context_search`, `context_get`, `todo_add`, `todo_list`,
  `todo_update`, `todo_remove`, `goal_add`, `goal_list`, `goal_update`,
  `goal_done`, `goal_remove`. The fourteen store tools delegate to
  `scripts/workspace-store.mjs`, `status` is built by `scripts/status.mjs`, and
  bad arguments return `-32602`.

Guard: `node scripts/knowledge-mcp.mjs --check` covers the protocol, map, search,
status, the token budget, hash vectors, aliases, staleness and temp-folder
fixtures for memory, context, todos and goals.

Gotchas:

- OpenCode V2 nests servers under `mcp.servers`. `protocol: "legacy"` skips the
  2026-07-28 probe.
- `map` with no scope returns the full inventory, about 1,600 estimated tokens.
  Scope it when the agent needs a small payload.
- A stale page is reported, not fixed. Read the code, then correct the page.
- `status` runs the install check and knowledge scan by default; pass
  `includeInstall: false` or `includeKnowledge: false` to keep it small.

Basis: scripts/knowledge-mcp.mjs@b26861f4455b, scripts/status.mjs@42685a7d70df, opencode.jsonc@04945a3490f8
