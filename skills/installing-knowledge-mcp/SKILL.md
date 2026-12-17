---
name: installing-knowledge-mcp
description: Installs and uses the factory knowledge MCP server, with one global config per client, the map, search, status, memory, context, todo, goal, evidence and context-index calls, the self check and the failure cases. Use when a new harness, computer or session needs the server, or when its tools are missing.
---

# Installing the knowledge MCP

The server is one Node 24 file, `scripts/knowledge-mcp.mjs`. It answers `map`
and `search` over `knowledge/`, `skills/` and `runs/` in the current repo, and
`status`, `remember`, `recall`, `context_add`, `context_search`, `context_get`,
`todo_add`, `todo_list`, `todo_update`, `todo_remove`, `goal_add`, `goal_list`,
`goal_update`, `goal_done`, `goal_remove`, `evidence_add`, `evidence_list`,
`evidence_rollup`, `evidence_advice`, `context_index_build`,
`context_index_status`, `context_index_search`, `context_pack` and
`context_impact` against the local stores. Markdown stays the truth for repo
knowledge. Memory, context, todos, goals and evidence stay under `~/.factory/`;
the context index is a rebuildable local cache there.

Track this checklist:

```text
- [ ] 1. Node 24 is present
- [ ] 2. The script path is absolute
- [ ] 3. The client config points at the script
- [ ] 4. The check passes
- [ ] 5. One session calls map, search or status
- [ ] 6. The call returns a result, not an error
```

## 1. Check the runtime

```bash
node --version                                  # 24 or later
node <factory>/scripts/knowledge-mcp.mjs --check
node <factory>/scripts/doctor.mjs               # full install health check
```

Resolve `<factory>` first: `FACTORY_ROOT`, then `~/.factory` (`%USERPROFILE%\.factory` on Windows), then the clone.

The check exits non-zero on a protocol, search, hash, alias or store failure. Read the
first `FAIL` line. Install Node 24 only when `node --version` is below 24.
`doctor.mjs` checks the canonical copy, harness skill folders, instruction
blocks, MCP config entries, memory priming hooks, knowledge hashes, the
evidence ledger, context index and store writability; use `--json` for
structured output and `--fix` to re-apply the install after config drift.

`node <clone>/scripts/install.mjs` registers the server for every detected
harness and writes the same config this skill describes.

## 2. Install for one client

One script copy serves the machine. Each client and each user account needs its
own registration. A client may have an add command, or a config file to edit.

Every registration needs the same three fields:

| Field | Value |
| --- | --- |
| command | `node` |
| argument | the absolute path to `<factory>/scripts/knowledge-mcp.mjs` |
| working directory | the project root |

Rules:

- Keep one script copy per machine. Register it once per client and account.
- Use the absolute script path from `<factory>`, not a relative path.
- Set the working directory to the project root. The server uses its current
  directory as the repo root. OpenCode uses the workspace by default; another
  client may use its home folder or its install folder.
- If the client probes a newer protocol revision and waits, set the older
  handshake. OpenCode V2 calls this `"protocol": "legacy"`.
- If the client has no add command, edit its config file directly with the same
  three fields.
- Do not copy the script into the project. Do not add `node_modules`.

Worked example, OpenCode V2 global config at
`~/.config/opencode/opencode.json`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "factory-knowledge": {
        "type": "local",
        "command": ["node", "/absolute/path/to/scripts/knowledge-mcp.mjs"],
        "cwd": ".",
        "protocol": "legacy"
      }
    }
  }
}
```

The CLI writes the entry. Run this with `<factory>` resolved:

```bash
opencode mcp add factory-knowledge --global -- \
  node "$FACTORY/scripts/knowledge-mcp.mjs"
```

Then add `"cwd": "."` and `"protocol": "legacy"` by hand. `scripts/install.mjs` writes
this entry directly. For another client, use its own add command or config file with the same three fields.

## 3. Verify

1. Run `node <factory>/scripts/knowledge-mcp.mjs --check`.
2. Start a fresh session in the project.
3. Call `map` with `scope: "modules"`. Compare `workspace` with the project
   folder name. A different name means the working directory is wrong.
4. Call `status` with `includeInstall: false, includeKnowledge: false`. Expect
   arrays for goals and todos plus memory and context counts.
5. Call `search` with a term you know is indexed, such as a module name from
   `knowledge/MAP.md` or a skill name. Expect a path, a line and a verdict.
   No hits for a term that is absent is not a failure.
6. In OpenCode, the list command can show no row before the first session in
   that folder uses the server. Other clients have their own status command.

## 4. Use

- Call `map` first when you do not know the repo. Scope it to keep the payload
  small. The default returns the full inventory.
- Call `search` for "where does X live?". Read the pointer. The page is truth.
- Call `status` (or `node <factory>/scripts/status.mjs`) for one compact view of
  open goals and todos, memory digest state, recent context, stale knowledge
  and install health. Run `node <factory>/scripts/harness-smoke.mjs` to prove an
  installed harness end to end; it writes `runs/<date>-harness-smoke/REPORT.md`.
- A `fresh` verdict means the page still matches its cited files.
- A `stale` or `missing` verdict means fall back to code, then correct the page.
- The server never writes repo knowledge. Do not wait for it to update a page.
- `remember` and `recall` keep durable facts across sessions; `context_add`,
  `context_search` and `context_get` keep long text out of the context window;
  `todo_add`, `todo_list`, `todo_update` and `todo_remove` track open work for
  the project folder; `goal_add`, `goal_list`, `goal_update`, `goal_done` and
  `goal_remove` keep durable project objectives, exit tests and next steps;
  `evidence_add`, `evidence_list`, `evidence_rollup` and `evidence_advice`
  capture outcome evidence and produce cost-aware route advice without
  changing config.
- `context_index_build`, `context_index_status`, `context_index_search`,
  `context_pack` and `context_impact` manage a rebuildable local SQLite/FTS5
  index with cited search results, token-bounded prompt packs and extracted
  link/import/Basis impact queries. Stale results flag their source; rebuild
  with `node <factory>/scripts/context-index.mjs build --incremental`. The
  index is a cache, never canonical knowledge.
  When the MCP tools are missing, use the shell fallbacks
  `node <factory>/scripts/memory.mjs`, `node <factory>/scripts/context.mjs`,
  `node <factory>/scripts/todo.mjs`, `node <factory>/scripts/goal.mjs`,
  `node <factory>/scripts/evidence.mjs`,
  `node <factory>/scripts/context-index.mjs` and
  `node <factory>/scripts/status.mjs`.
- The CLI also manages the stores: `memory.mjs update <id>`, `forget <id>`,
  `digest`, `export`, `import --file`, `prune --older-than 30d`, `prune
  --max-entries 500` and `compact` (drops project copies of global text);
  `context.mjs run -- <command>` stores full command output, `--ttl DAYS`
  expires an entry and `prune --expired`, `--older-than 30d` or `--max-bytes
  10mb` trims it; `todo.mjs start`, `done`, `block`, `remove` and `clear` move
  or delete todos; `goal.mjs update`, `block`, `reopen`, `done`, `remove` and
  `clear` move or delete goals. Secrets are redacted from context and handoff
  text, memory writes refuse secret-looking values, and store writes wait on a
  lock file. The global memory digest lives at `<factory>/memory/digest.md` and
  refreshes on every memory change. The installer primes sessions with the
  latest handoff, digest plus open project goals and todos: SessionStart hooks
  for Claude Code, Codex and Gemini call `scripts/memory-prime.mjs`, and
  OpenCode loads the digest through its `instructions` (its MCP tools cover
  goals and todos). If the handoff, digest, goals or todos are not in context,
  run `node <factory>/scripts/doctor.mjs --fix` or read the files directly.
- Never store secrets in memory, context, todo, goal or knowledge files.
  `guard.mjs` checks a command or file path against the session level,
  protected paths and secret-looking arguments before the act; exit 2 means
  blocked. The installer registers it as a Claude Code/Codex/Gemini pre-tool
  hook, and `adopt-repo.mjs` installs it as git pre-commit and pre-push hooks.

## 5. Failures

| Symptom | Cause | Fix |
| --- | --- | --- |
| No tools in the session | Wrong config path, or the client did not reload | Check the path, then reload the client |
| `map.workspace` is not the project | Working directory is not the project root | Set the working directory |
| Warning `knowledge: missing folder` | The repo has no `knowledge/` folder | Create it, or accept the warning |
| `--check` fails | A protocol, search, hash or alias assertion failed | Read the first `FAIL` line |
| `--check` fails on Node | Node is older than 24 | Install Node 24 |
| OpenCode list shows nothing | No session in this folder has used the server yet | Start a session and call `map` |
| Tools appear, then stop | The script path moved | Update the absolute path |
| Handoff, digest, goals or open todos not injected at session start | Priming hook missing or untrusted, or the harness does not support hooks | Run `doctor.mjs --fix`; on Codex trust the hook with `/hooks`; otherwise read `runs/*-handoff/HANDOFF.md`, `<factory>/memory/digest.md`, `goal.mjs list` and `todo.mjs list` |
| Harness smoke fails | Prompt, envelope, route, MCP or priming probe broke | Read `runs/<date>-harness-smoke/REPORT.md` and fix the failing harness section |

A valid project can have zero skills, zero runs, or no search hits. Empty
results alone do not indicate a failure.

## Rules

- One script copy serves every project. Project paths scope repo-reading tools.
- Markdown is the truth for repo knowledge; memory, context, todos, goals and evidence are local files, and the context index is a derived cache.
- Never edit the server to fit one repo. Change the page or the config.

## Related

- [adopting-repos](../adopting-repos/SKILL.md) writes the adoption block a new repo needs.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) keeps the pages and `Basis:` hashes current.
- [verifying-changes](../verifying-changes/SKILL.md) runs the check after a server change.
