# workspace-store

Purpose: keeps durable memory across sessions and agents, keeps long text
outside the context window, tracks open work as project-scoped todos and keeps
durable project goals, in local files under `~/.factory/`. It also holds the
secret scanning, redaction and store locking shared by the CLIs, MCP server,
handoff and guard.

Entry points:

- `scripts/workspace-store.mjs:1` owns the stores: `remember`, `recall`,
  `forgetMemory`, `updateMemory`, `exportMemory`, `importMemory`,
  `digestMemory`, `pruneMemory`, `compactMemory`, `addContext`, `searchContext`,
  `getContext`, `listContext`, `pruneContext`, `addTodo`, `listTodos`,
  `updateTodo`, `removeTodo`, `clearTodos`, `addGoal`, `listGoals`,
  `updateGoal`, `removeGoal`, `clearGoals`, plus `scanSecrets`,
  `redactSecrets`, `assertNoSecret`, `evidenceDir`, `contextIndexDir` and
  `withStoreLock`.
- `scripts/memory.mjs:1` is the CLI for memory: `remember`, `recall`, `list`,
  `update`, `forget`, `digest`, `export`, `import`, `prune`, `compact`,
  `--json`, `--check`.
- `scripts/context.mjs:1` is the CLI for context: `add`, `search`, `show`,
  `list`, `run`, `prune`, with `--ttl DAYS` on `add`/`run`, `--expired` on
  `prune`, `--json`, `--check`.
- `scripts/todo.mjs:1` is the CLI for todos: `add`, `list`, `update`, `start`,
  `done`, `block`, `remove`, `clear`, `--json`, `--check`.
- `scripts/goal.mjs:1` is the CLI for goals: `add`, `list`, `update`, `block`,
  `reopen`, `done`, `remove`, `clear`, `--json`, `--check`.
- `scripts/knowledge-mcp.mjs:1` exposes the same stores as MCP tools
  `remember`, `recall`, `context_add`, `context_search`, `context_get`,
  `todo_add`, `todo_list`, `todo_update`, `todo_remove`, `goal_add`,
  `goal_list`, `goal_update`, `goal_done` and `goal_remove`, plus the `status`
  dashboard; management commands are CLI-only.
- `scripts/memory-prime.mjs:1` refreshes the digest and prints the latest
  project handoff (`runs/*-handoff/HANDOFF.md`, clipped to 2400 characters),
  the digest (clipped to 3000 characters), up to 20 open project goals and up to
  20 open project todos as SessionStart `additionalContext` (total cap 9500
  characters).
- `scripts/handoff.mjs:1` composes a project handoff and redacts summary, next
  steps and verification text through `redactSecrets`.
- `scripts/guard.mjs:1` uses `scanSecrets` for command checks; its page is
  `knowledge/modules/guard.md`.
- Evidence events are append-only JSONL at `~/.factory/evidence/events.jsonl`,
  owned by `scripts/evidence.mjs`; the rebuildable context index SQLite cache
  lives under `~/.factory/context-index/`, owned by `scripts/context-index.mjs`.
  Both use `evidenceDir`/`contextIndexDir`, redaction and `withStoreLock`.
- `scripts/doctor.mjs:1` checks that the memory, context, todo, goal and
  evidence folders and context-index folder are writable.
- `scripts/status.mjs:1` reads the four stores, evidence rollup and
  context-index health for the active project, plus the install check and
  knowledge scan, to build one compact status object.

Invariants:

- Memory is JSONL at `~/.factory/memory/memory.jsonl`. Scope is `global` or
  `project`; kind is `fact`, `preference`, `decision`, `learning` or `note`.
- An identical memory text returns the existing id with `duplicate: true`.
  Memory ids are `m-` plus 12 hash characters. `updateMemory` recomputes the
  id, removes the old entry and reports `previousId`; `forgetMemory` removes an
  entry by id.
- The global digest at `~/.factory/memory/digest.md` refreshes on every memory
  change; it holds global-scope entries only, ordered preferences, decisions,
  facts, learnings, notes, and is capped at 6000 characters.
- `exportMemory` prints JSONL; `importMemory` merges by id and skips
  duplicates.
- Context entries are one JSON file per entry at `~/.factory/context/<id>.json`.
  Ids are `c-` plus 12 hash characters; any other id is refused.
- `addContext` returns a bounded preview with headings, signal lines, first and
  last lines, never the whole text.
- `searchContext` returns bounded line hits with line numbers. `getContext`
  returns a bounded slice; `lines` is capped at 200.
- `pruneContext` removes entries older than days and/or keeps the newest
  entries within a byte budget, returning removed, kept, bytesFreed and
  keptBytes.
- Todos are JSONL at `~/.factory/todo/todos.jsonl`. Each todo is scoped to the
  resolved project folder (cwd by default), has a `t-` plus 8 hex id, a title
  of at most 300 characters, an optional note of at most 2000 characters, and
  status `pending`, `in_progress`, `blocked` or `completed`.
- `addTodo` defaults to `pending` and generates a collision-free id.
  `listTodos` defaults to `open` (everything except `completed`), filters by
  project unless `allProjects` is set, and orders `in_progress`, `pending`,
  `blocked`, `completed`.
- `updateTodo` changes title, status or note, sets `updatedAt`, sets
  `completedAt` when a todo becomes `completed` and clears it when it moves
  away from `completed`. `removeTodo` deletes one todo by id. `clearTodos`
  removes completed todos for the project, or all projects with
  `allProjects`.
- Goals are JSONL at `~/.factory/goal/goals.jsonl`. Each goal is scoped to the
  resolved project folder (cwd by default), has a `g-` plus 8 hex id, an
  objective of at most 500 characters, optional `exitTest` and `nextStep` of at
  most 500 characters, an optional `note` of at most 2000 characters, and status
  `active`, `blocked` or `completed`.
- `addGoal` defaults to `active` and generates a collision-free id. `listGoals`
  defaults to `open` (active and blocked), filters by project unless
  `allProjects` is set, and orders `active`, `blocked`, `completed`.
- `updateGoal` changes objective, status, exitTest, nextStep or note, sets
  `updatedAt`, sets `completedAt` when a goal becomes `completed` and clears it
  when it moves away from `completed`; empty optional fields are removed.
  `removeGoal` deletes one goal by id. `clearGoals` removes completed goals for
  the project, or all projects with `allProjects`.
- Each memory entry is capped at 4000 characters. Each context entry is capped
  at 5 MB. The whole context file is stored; output to the model is bounded.
- `FACTORY_HOME`, `FACTORY_MEMORY_DIR`, `FACTORY_CONTEXT_DIR`,
  `FACTORY_TODO_DIR`, `FACTORY_GOAL_DIR`, `FACTORY_EVIDENCE_DIR`,
  `FACTORY_CONTEXT_INDEX_DIR` and `FACTORY_CONTEXT_INDEX_DB` override the
  default paths.
- Memory writes refuse secret-looking text through `assertNoSecret`; context
  storage redacts matches through `redactSecrets` before saving, and handoff
  redacts its summary, next steps and verification text. `scanSecrets` covers
  credential assignments, private keys, AWS access keys, GitHub and Slack
  tokens, API keys and bearer tokens.
- `pruneMemory({ olderThanDays, maxEntries, scope })` removes old memories
  and/or keeps the newest entries in scope; `compactMemory()` drops exact
  duplicates (keeping the newest), then drops project copies that match a
  global entry with the same normalized text, kind and tags. Both refresh the
  digest.
- `addContext` accepts `ttlDays` or `FACTORY_CONTEXT_TTL_DAYS` and records
  `expiresAt`; expired entries are hidden from `listContext`, refused by
  `getContext`, skipped by `searchContext`, and removed by
  `pruneContext({ expired: true })` (which also reports `expiredRemoved`).
- Read-modify-write updates lock `<store>.lock` with exclusive create, ignore
  stale locks older than `FACTORY_LOCK_STALE_MS` (default 30000) and fail after
  `FACTORY_LOCK_TIMEOUT_MS` (default 5000) instead of losing another writer's
  update.
- The store never writes into the repository. It writes only under the derived
  factory-home folders; context-index SQLite is a derived cache, never a source
  of truth.

Guard: `node scripts/memory.mjs --check && node scripts/context.mjs --check &&
node scripts/todo.mjs --check && node scripts/goal.mjs --check &&
node scripts/memory-prime.mjs --check && node scripts/status.mjs --check &&
node scripts/guard.mjs --check && node scripts/knowledge-mcp.mjs --check`
use temp folders for every fixture; `scripts/doctor.mjs` checks store
writability.

Gotchas:

- Reinstall keeps `memory/`, `context/`, `todo/`, `goal/`, `evidence/` and
  `context-index/`; it replaces only `scripts/`, `skills/`, `knowledge/`,
  `evals/` and `docs/`.
- Never store secrets. Memory, context, todos and goals are plain local files;
  the store refuses or redacts matches, but the redaction is a heuristic, not a
trust boundary.
- Run `pruneMemory`/`compactMemory` (or the memory CLI) periodically; the JSONL
  stores grow until pruned and old entries stay searchable.
- Recall scores tokens in the query; a query with no matching term returns the
  recent entries.
- The digest carries global-scope entries only; project-scope facts stay in
  the JSONL store.
- Todos and goals are scoped by resolved working directory. Run the CLI from
  the project folder, or pass `allProjects` to list or clear across projects.
- Session priming shows at most 20 open goals and 20 open todos and hides
  completed ones; use `goal_list`/`todo_list` or the CLIs for the rest.

Basis: scripts/workspace-store.mjs@574328e3a585, scripts/memory.mjs@19a1c3132146, scripts/context.mjs@0b4a33460c3d, scripts/todo.mjs@b90ed3953035, scripts/goal.mjs@11ee62875dfb, scripts/memory-prime.mjs@8c5e54c10bcb, scripts/handoff.mjs@534a2099905f, scripts/guard.mjs@db8fbd91cabf, scripts/doctor.mjs@a2f8e3f14611, scripts/status.mjs@54f274cbc2f9
