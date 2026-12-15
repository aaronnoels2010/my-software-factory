# Portable work environment

Standard: Google design doc skeleton (see `skills/writing-docs/references/templates.md`).

## Context

The factory is a skill library plus Node scripts installed to `~/.factory`.
It already has route-based triage, tier agents, a result envelope checker, a
read-only knowledge MCP server and repo-level Markdown knowledge. It does not
yet work as one personal work environment: the installer covers three harnesses,
there is no durable memory outside a repo, there is no portable tool for keeping
large tool output out of context, and the skill catalogue is mostly software work.

## Goals

- One installer places the environment on any computer and in every detected
  AI harness, with a fallback path for harnesses without MCP.
- Behaviour is the same in every harness: the same bootstrap instruction,
  skill routing, result envelope and evidence rules.
- Durable memory persists across sessions, agents and projects on the machine.
- Long text and command output can be stored and searched without loading it all.
- The skill catalogue covers general knowledge work and specialised work.

## Non-goals

- Syncing memory between computers. The user can sync `~/.factory` with
  existing dotfile tooling.
- Automatic interception of tool output. Harnesses differ; the portable path is a
  shell pipe to `context.mjs` or an MCP tool call.
- A model-guarded memory service. Memory is local files.
- Replacing harness-specific hooks. The contract is instruction-level plus
  checkable scripts.

## Design

### Layout

```text
~/.factory/
  scripts/          canonical code (replaced on reinstall)
  skills/           canonical skills (replaced on reinstall)
  knowledge/        factory knowledge pages (replaced on reinstall)
  memory/           persistent memory JSONL (kept on reinstall)
  context/          stored context entries (kept on reinstall)
```

`FACTORY_HOME`, `FACTORY_MEMORY_DIR` and `FACTORY_CONTEXT_DIR` override the
locations for tests and custom installs.

### Memory

`scripts/workspace-store.mjs` owns storage. Memory is append-only JSONL:
`{id, createdAt, kind, scope, project, text, tags, source}`.

- `scope: global` is returned in every project.
- `scope: project` records the current directory and is returned only there.
- A deterministic id deduplicates the same text in the same scope.

### Context reduction

- `context add` reads stdin or a file, stores the full text under `context/`,
  and prints a compact summary: id, size, line count, headings and leading and
  trailing lines.
- `context search` returns bounded matching lines with line numbers.
- `context show` returns one line range.

The store is exposed by both the CLI and the MCP server, so harnesses without
MCP still have the capability.

### MCP tools

`scripts/knowledge-mcp.mjs` keeps `map` and `search` and adds `remember`,
`recall`, `context_add`, `context_search` and `context_get`. One server covers
knowledge, memory and context. Where MCP is absent, the same store is reachable
through `scripts/memory.mjs` and `scripts/context.mjs`.

### Harness adapters

`scripts/install.mjs` holds a registry of harnesses. Each row names its config
marker or binary, global skills directory, global instruction file and MCP
writer. The installer:

1. copies the canonical tree to `~/.factory`;
2. places skills in every detected harness skills directory (deduplicated);
3. upserts one marked instruction block in each detected instruction file;
4. registers the MCP server using the client's format;
5. records placements and instruction files in the manifest for uninstall.

Unknown harnesses work through the shared Agent Skills directory
`~/.agents/skills` or the generic `--skills-dir` option.

### Quality contract across harnesses

The installed instruction block points every harness at
`skills/triaging-requests/SKILL.md` and the result envelope. Skills state their
fallback when a harness lacks a capability: memory via CLI instead of MCP,
sequential slices and self-review instead of subagents, direct file reads
instead of search.

### Skill catalogue

General-work skills join the existing software and document skills:
`analyzing-data`, `writing-communication`, `running-meetings` and
`managing-projects`. Route table rows select them, and `skills/README.md`
groups the catalogue into general and specialised work.

## Alternatives

- Per-harness forks of the library. Rejected: two copies drift and double the
  maintenance.
- A full context-mode clone with hooks. Rejected: hooks are harness-specific;
  a store plus search plus shell pipe works everywhere.
- A hosted memory service. Rejected: adds accounts, secrets and network
  failure modes for a personal tool.
- One global memory file inside every repo. Rejected: mixes user memory with
  project history and creates git noise.

## Risks

- Vendor config formats change. Mitigation: each adapter is a table row and a
  fixture; failures are reported as `FAILED` with manual instructions.
- Secrets written into memory. Mitigation: skills warn not to store secrets;
  memory stays local under the user's home folder.
- Context store growth. Mitigation: entries are plain files the user can delete;
  search returns bounded snippets.
- Instruction blocks can be ignored by a weak model. Mitigation: the result
  envelope is checkable and skills are auto-discovered by description.
- Real-harness smoke tests are not run for every vendor. Listed as not verified.

## Open questions

- Which additional specialist domains get skills next?
- Should `~/.factory` sync between computers, and with what tool?
- What retention limit should `context/` have?
