# workspace-store

Purpose: keeps durable memory across sessions and agents, keeps long text
outside the context window, and tracks open work as project-scoped todos, in
local files under `~/.factory/`.

Entry points:

- `scripts/workspace-store.mjs:1` owns the stores: `remember`, `recall`,
  `forgetMemory`, `updateMemory`, `exportMemory`, `importMemory`,
  `digestMemory`, `addContext`, `searchContext`, `getContext`, `listContext`,
  `pruneContext`, `addTodo`, `listTodos`, `updateTodo`, `removeTodo` and
  `clearTodos`.
- `scripts/memory.mjs:1` is the CLI for memory: `remember`, `recall`, `list`,
  `update`, `forget`, `digest`, `export`, `import`, `--json`, `--check`.
- `scripts/context.mjs:1` is the CLI for context: `add`, `search`, `show`,
  `list`, `run`, `prune`, `--json`, `--check`.
- `scripts/todo.mjs:1` is the CLI for todos: `add`, `list`, `update`, `start`,
  `done`, `block`, `remove`, `clear`, `--json`, `--check`.
- `scripts/knowledge-mcp.mjs:1` exposes the same stores as MCP tools
  `remember`, `recall`, `context_add`, `context_search`, `context_get`,
  `todo_add`, `todo_list`, `todo_update` and `todo_remove`; management commands
  are CLI-only.
- `scripts/memory-prime.mjs:1` refreshes the digest and prints it with up to 20
  open project todos as SessionStart `additionalContext`.
- `scripts/doctor.mjs:1` checks that the memory, context and todo folders are
  writable.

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
- Each memory entry is capped at 4000 characters. Each context entry is capped
  at 5 MB. The whole context file is stored; output to the model is bounded.
- `FACTORY_HOME`, `FACTORY_MEMORY_DIR`, `FACTORY_CONTEXT_DIR` and
  `FACTORY_TODO_DIR` override the default paths.
- The store never writes into the repository. It writes only under the memory,
  context and todo folders.

Guard: `node scripts/memory.mjs --check && node scripts/context.mjs --check &&
node scripts/todo.mjs --check && node scripts/memory-prime.mjs --check &&
node scripts/knowledge-mcp.mjs --check` use temp folders for every fixture;
`scripts/doctor.mjs` checks store writability.

Gotchas:

- Reinstall keeps `memory/`, `context/` and `todo/`; it replaces only
  `scripts/`, `skills/` and `knowledge/`.
- Never store secrets. Memory, context and todos are plain local files.
- Recall scores tokens in the query; a query with no matching term returns the
  recent entries.
- The digest carries global-scope entries only; project-scope facts stay in
  the JSONL store.
- Todos are scoped by resolved working directory. Run the CLI from the project
  folder, or pass `allProjects` to list or clear across projects.
- Session priming shows at most 20 open todos and hides completed todos; use
  `todo_list` or `todo.mjs list` for the rest.

Basis: scripts/workspace-store.mjs@c87ced7bd290, scripts/memory.mjs@94b36e652403, scripts/context.mjs@3972d3119733, scripts/todo.mjs@b90ed3953035, scripts/memory-prime.mjs@384dd18a3188
