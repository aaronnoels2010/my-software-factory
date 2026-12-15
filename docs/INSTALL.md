# Install and harness setup

## Install

End users run the cross-platform installer from a clone or an unpacked release:

```bash
node <clone>/scripts/install.mjs
```

It needs no shell, no git and no dependency. It:

1. Places one canonical copy under `~/.factory/` (`%USERPROFILE%\.factory\` on
   Windows) with `scripts/`, `skills/` and `knowledge/`.
2. Copies every skill into each detected harness skill folder. The shared
   `~/.agents/skills` folder is always filled, because Codex, OpenCode, Cline
   and other harnesses read it.
3. Adds a managed `<!-- factory:start -->` block to the harness instruction
   file, so the harness finds the skills, the MCP server and the CLI fallbacks.
4. Registers the `factory-knowledge` MCP server with the client CLI where one
   exists, or merges it into the client config file.
5. Adds session priming for detected harnesses: a SessionStart hook runs
   `memory-prime.mjs` (global digest plus open project todos) for Claude Code,
   Codex and Gemini, and OpenCode gets the digest path in its `instructions`.
   The hook prints the digest and open todos as `additionalContext`; Codex
   requires trusting the hook once with `/hooks`.
6. Writes `~/.factory/install-manifest.json` for `--uninstall`.

Reinstall is safe: it replaces `scripts/`, `skills/` and `knowledge/` and
removes skills the new version no longer ships. It keeps `memory/`,
`context/` and `todo/`.

| Flag | Effect |
| --- | --- |
| `--home DIR` | Use another home folder (tests, portable install). |
| `--skills-dir DIR` | Also place the skills in another harness folder and record it for uninstall. |
| `--link` | Symlink skill folders instead of copying them. |
| `--skip-mcp` | Do not register the MCP server. |
| `--skip-verify` | Do not run `check-skills.mjs` after install. |
| `--uninstall` | Remove placements, managed instruction blocks, MCP entries and priming hooks; keep `memory/`, `context/` and `todo/`. |
| `--update` | Snapshot `memory/`, `context/` and `todo/` into `~/.factory/backups/`, run `git pull --ff-only` in the source checkout when present, reinstall and run the doctor. |
| `--dry-run` | Print the plan and write nothing. |
| `--check` | Run the installer self-test fixtures. |

| Harness | Skills folder | Instruction file | MCP config |
| --- | --- | --- | --- |
| Claude Code | `~/.claude/skills` | `~/.claude/CLAUDE.md` | `claude mcp add` |
| Shared agents | `~/.agents/skills` | - | - |
| Copilot | `~/.copilot/skills` | - | `~/.copilot/mcp-config.json` |
| Codex | `~/.codex/skills` | `~/.codex/AGENTS.md` | `~/.codex/config.toml` |
| OpenCode | `~/.config/opencode/skills` | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/opencode.json` |
| Cursor | `~/.cursor/skills` | - | `~/.cursor/mcp.json` |
| Gemini | `~/.gemini/skills` | `~/.gemini/GEMINI.md` | `~/.gemini/settings.json` |
| Windsurf | `~/.codeium/windsurf/skills` | - | `~/.codeium/windsurf/mcp_config.json` |
| Continue | `~/.continue/skills` | - | - |
| Qwen | `~/.qwen/skills` | - | - |

Run a script with node from the canonical copy:

```bash
node ~/.factory/scripts/check-skills.mjs
node ~/.factory/scripts/agents.mjs write
```

## Health check

After install, or when a harness stops seeing the factory, run the doctor from
the canonical copy or the clone:

```bash
node ~/.factory/scripts/doctor.mjs
```

It checks Node 24+, the canonical copy and manifest, every skill placement,
the managed instruction blocks, the MCP config entries, memory priming hooks,
stale knowledge hashes and whether the memory, context and todo folders are
writable. It exits 1 on a failure. `--json` prints the structured checks and
`--home DIR` checks another home folder. `--fix` re-applies the install to
restore placements, instruction blocks, MCP entries and priming hooks after
drift, then re-checks. `--check` runs its own fixture self-test.

## Persistent memory, context and todos

Memory holds durable facts across sessions and agents. Context holds long text
outside the context window: command output, logs, documents. Todos hold open
work for the project folder, so a new session or agent resumes the same list.

```bash
node ~/.factory/scripts/memory.mjs remember "User prefers short replies" --kind preference --scope global
node ~/.factory/scripts/memory.mjs recall "prefers"
node ~/.factory/scripts/memory.mjs update <id> "User prefers short replies and dates"
node ~/.factory/scripts/memory.mjs forget <id>
node ~/.factory/scripts/memory.mjs digest
node ~/.factory/scripts/memory.mjs export --file memories.jsonl
node ~/.factory/scripts/memory.mjs import --file memories.jsonl

node ~/.factory/scripts/context.mjs add --label build < build.log
node ~/.factory/scripts/context.mjs search "error"
node ~/.factory/scripts/context.mjs show <id>
node ~/.factory/scripts/context.mjs run --label tests -- npm test
node ~/.factory/scripts/context.mjs prune --older-than 30d
node ~/.factory/scripts/context.mjs prune --max-bytes 10mb

node ~/.factory/scripts/todo.mjs add "Run the release checks" --note "owner: sam"
node ~/.factory/scripts/todo.mjs list
node ~/.factory/scripts/todo.mjs start <id>
node ~/.factory/scripts/todo.mjs done <id>
node ~/.factory/scripts/todo.mjs block <id> --note "waiting on credentials"
node ~/.factory/scripts/todo.mjs remove <id>
node ~/.factory/scripts/todo.mjs clear
```

`remember`, `update`, `forget` and `import` refresh the global digest at
`~/.factory/memory/digest.md` (preferences first, capped at 6000 characters).
Harnesses read that file before opening the full store. `export` prints JSONL;
`import` merges by id and skips duplicates. `context run` stores the full
combined stdout/stderr, prints a bounded preview and exits with the command's
code. `context prune` removes entries older than a number of days or keeps the
newest entries within a byte budget (`b`, `kb`, `mb`, `gb` suffixes accepted).
Todos are JSONL at `~/.factory/todo/todos.jsonl`. A todo id is `t-` plus 8
hash characters; status is `pending`, `in_progress`, `blocked` or `completed`.
`todo list` shows open todos for the current project folder; `start`, `done`
and `block` move one todo, and `clear` removes completed todos. The installer
primes sessions with the digest and open project todos: Claude Code, Codex and
Gemini run `node <factory>/scripts/memory-prime.mjs` as a SessionStart hook,
and OpenCode loads `digest.md` through its `instructions` (its MCP tools cover
todos). Run
`node <factory>/scripts/doctor.mjs --fix` if a config loses the hook.

The `factory-knowledge` MCP server exposes `remember`, `recall`,
`context_add`, `context_search`, `context_get`, `todo_add`, `todo_list`,
`todo_update` and `todo_remove`. With no MCP, the CLI is the fallback;
management commands (`update`, `forget`, `digest`, `export`, `import`, `run`,
`prune`, `start`, `done`, `block`, `clear`) are CLI-only. `FACTORY_HOME`,
`FACTORY_MEMORY_DIR`, `FACTORY_CONTEXT_DIR` and `FACTORY_TODO_DIR` override the
default paths. Never store secrets.

## Quality evals

Routing and skill quality cases live in `evals/routing-golden.json`, compiled
from the route table. Score replies end to end:

```bash
node scripts/skill-eval.mjs --check                # validate the case file
node scripts/skill-eval.mjs --sheet <id>           # print the prompt
node scripts/skill-eval.mjs --score <id> <file>    # score one result envelope
```

See [evals/README.md](../evals/README.md) for the procedure.

## Tier agents in a repo

In each repo that should use the tier agents:

```bash
node <factory>/scripts/agents.mjs write
```

It writes `factory-t1/t2/t3` into `.github/agents/`, `.claude/agents/` and
`.opencode/agents/`, with the model IDs from `scripts/tiers.json`.
`node <factory>/scripts/agents.mjs verify` fails when a file is missing or stale.

## Contributor setup (links)

One link per skill in two folders covers every harness on this machine:

```bash
scripts/link-skills.sh          # links in ~/.claude/skills and ~/.agents/skills
scripts/link-skills.sh --unlink # remove links that point into this repo
node scripts/check-links.mjs    # compare link or copy content with the repo
```

On Windows, use Git Bash or WSL for the link script, or `copilot skill add
<clone>/skills`, or a junction per skill:
`mklink /J %USERPROFILE%\.claude\skills\<name> <clone>\skills\<name>`.

Do not edit a skill inside a harness folder. Edit it in the clone.

## Knowledge server

The server answers `map`, `search`, `remember`, `recall`, `context_add`,
`context_search`, `context_get`, `todo_add`, `todo_list`, `todo_update` and
`todo_remove`. It needs no dependency.

```bash
node scripts/knowledge-mcp.mjs --check
```

OpenCode connects it from `opencode.jsonc`. For a global OpenCode install:

```bash
opencode mcp add factory-knowledge --global -- node "$(pwd -P)/scripts/knowledge-mcp.mjs"
```

Then add `"cwd": "."` and `"protocol": "legacy"` to that entry in
`~/.config/opencode/opencode.json`. See
[installing-knowledge-mcp](../skills/installing-knowledge-mcp/SKILL.md).

## Repo map

`map` and `search` read a repo map when `.repo-map.jsonc` exists at the repo
root. Write the config from `.repo-map.jsonc.example`, then:

```bash
node scripts/repo-map-scan.mjs scan     # write the skeleton facet pages
node scripts/repo-map-scan.mjs verify   # check every Basis hash
```

In another repo, run the same file from that repo's root. See
[mapping-repos](../skills/mapping-repos/SKILL.md) and
[navigating-repos](../skills/navigating-repos/SKILL.md).
