# Install and harness setup

## Install

End users run the cross-platform installer from a clone or an unpacked release:

```bash
node <clone>/scripts/install.mjs
```

It needs no shell, no git and no dependency. It:

1. Places one canonical copy under `~/.factory/` (`%USERPROFILE%\.factory\` on
   Windows) with `scripts/`, `skills/`, `knowledge/`, `evals/` and `docs/`.
2. Copies every skill into each detected harness skill folder. The shared
   `~/.agents/skills` folder is always filled, because Codex, OpenCode, Cline
   and other harnesses read it.
3. Adds a managed `<!-- factory:start -->` block to the harness instruction
   file (Claude Code, Codex, Gemini, Antigravity via `~/.gemini/GEMINI.md`,
   OpenCode, Copilot and Windsurf), so the harness finds the skills, the MCP
   server, the status and smoke commands and the CLI fallbacks.
4. Registers the `factory-knowledge` MCP server with the client CLI where one
   exists, or merges it into the client config file.
5. Adds session priming for detected harnesses: a SessionStart hook runs
   `memory-prime.mjs` (global digest plus open project goals and todos) for
   Claude Code, Codex, Gemini and Antigravity (`~/.gemini/config/hooks.json`),
   and OpenCode gets the digest path in its `instructions`. Copilot gets the
   same SessionStart hook in its own file, `~/.copilot/hooks/factory.json`. The
   hook prints the digest, goals and todos as `additionalContext` (or
   `injectSteps` for Antigravity); Codex requires trusting the hook once with
   `/hooks`.
6. Adds guard hooks for Claude Code (PreToolUse), Codex (PreToolUse), Gemini
   (BeforeTool), Antigravity (PreToolUse in `~/.gemini/config/hooks.json`) and
   Copilot (PreToolUse in `~/.copilot/hooks/factory.json`) that call
   `guard.mjs --hook` before shell and file-write tools.
   The same hook stops the first `git commit` of code changes one time per
   `HEAD` and set of code files and asks the agent for a `simplifying-code` pass.
   OpenCode has no guard hook, so there the finish gate asks for the pass after
   a commit of code in the turn. Set `FACTORY_SIMPLIFY_NUDGE=off` to switch
   both off.
7. Adds the finish gate for Claude Code, Codex, Copilot, OpenCode and
   Antigravity (see [Finish gate](#finish-gate)).
8. Writes `~/.factory/install-manifest.json` for `--uninstall`.

Reinstall is safe: it replaces `scripts/`, `skills/`, `knowledge/`, `evals/`
and `docs/` and removes skills the new version no longer ships. It keeps
`memory/`, `context/`, `todo/`, `goal/`, `evidence/` and `context-index/`.

| Flag | Effect |
| --- | --- |
| `--home DIR` | Use another home folder (tests, portable install). |
| `--skills-dir DIR` | Also place the skills in another harness folder and record it for uninstall. |
| `--link` | Symlink skill folders instead of copying them. |
| `--skip-mcp` | Do not register the MCP server. |
| `--skip-verify` | Do not run `check-skills.mjs` after install. |
| `--uninstall` | Remove placements, managed instruction blocks, MCP entries, priming hooks, guard hooks and the finish gate; keep `memory/`, `context/`, `todo/`, `goal/`, `evidence/` and `context-index/`. |
| `--update` | Snapshot `memory/`, `context/`, `todo/`, `goal/`, `evidence/` and `context-index/` into `~/.factory/backups/`, run `git pull --ff-only` in the source checkout when present, reinstall and run the doctor. |
| `--dry-run` | Print the plan and write nothing. |
| `--check` | Run the installer self-test fixtures. |

| Harness | Skills folder | Instruction file | MCP config |
| --- | --- | --- | --- |
| Claude Code | `~/.claude/skills` | `~/.claude/CLAUDE.md` | `claude mcp add` |
| Shared agents | `~/.agents/skills` | - | - |
| Copilot | `~/.copilot/skills` | `~/.copilot/copilot-instructions.md` | `~/.copilot/mcp-config.json` |
| Codex | `~/.codex/skills` | `~/.codex/AGENTS.md` | `~/.codex/config.toml` |
| OpenCode | `~/.config/opencode/skills` | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/opencode.json` |
| Cursor | `~/.cursor/skills` | - | `~/.cursor/mcp.json` |
| Gemini | `~/.gemini/skills` | `~/.gemini/GEMINI.md` | `~/.gemini/settings.json` |
| Antigravity | `~/.gemini/config/skills` | `~/.gemini/GEMINI.md` | `~/.gemini/config/mcp_config.json` |
| Windsurf | `~/.codeium/windsurf/skills` | `~/.codeium/windsurf/memories/global_rules.md` | `~/.codeium/windsurf/mcp_config.json` |
| Continue | `~/.continue/skills` | - | - |
| Qwen | `~/.qwen/skills` | - | - |

Cursor keeps user-level rules in its settings, and Continue and Qwen have no
global instruction file, so those harnesses receive skills (Cursor also MCP)
but no managed instruction block.

Run a script with node from the canonical copy:

```bash
node ~/.factory/scripts/check-skills.mjs
node ~/.factory/scripts/agents.mjs write
node ~/.factory/scripts/skill-eval.mjs --check --suite outcome
node ~/.factory/scripts/improve-factory.mjs --check
node ~/.factory/scripts/evidence.mjs --check
node ~/.factory/scripts/context-index.mjs --check
node ~/.factory/scripts/status.mjs --check
```

Outcome results are JSONL under `~/.factory/runs/<date>-skill-eval-outcome-<runId>/`
by default; pass `--out DIR` to write elsewhere. Existing evidence directories
are never overwritten. The four persistent stores are unchanged. The
evaluator checks content and requested artifacts, not just process exit codes. The improvement engine
creates only isolated candidates by default and must leave the canonical tree
untouched. See [OUTCOMES.md](OUTCOMES.md) for suite, live-eval and candidate
commands. Applying, installing or promoting a candidate is a separate action
that requires explicit owner approval.

## Health check

After install, or when a harness stops seeing the factory, run the doctor from
the canonical copy or the clone:

```bash
node ~/.factory/scripts/doctor.mjs
```

It checks Node 24+, the canonical copy and manifest, every skill placement,
the managed instruction blocks, the MCP config entries, memory priming hooks,
guard hooks, the finish gate, stale knowledge hashes, the evidence ledger and context index,
and whether the memory, context, todo, goal, evidence and context-index folders
are writable. It exits 1 on a failure. `--json` prints the
structured checks and `--home DIR` checks another home folder. `--fix`
re-applies the install to restore placements, instruction blocks, MCP entries,
priming hooks, guard hooks and the finish gate after drift, then re-checks. `--check` runs its
own fixture self-test.

## Finish gate

When an agent ends a turn in which files changed, `finish-gate.mjs` looks at two
things: the reply ends with a correct result block, and no knowledge page went
stale in the turn. If something is wrong, it sends the agent back one time with
the list. The second time the agent always finishes.

**The gate adopts repositories.** When a session starts in a git repository
without `knowledge/adoption.md`, the gate runs `adopt-repo.mjs` there. In an
adopted repository it brings the `AGENTS.md` block and the `@AGENTS.md` line in
`CLAUDE.md` up to date. The block says that every request starts with
`orchestrating-factory`. When the start hook did not run, the gate adopts the
repository after the first file change.
This writes `AGENTS.md`, `knowledge/` and `.repo-map.jsonc` and installs the git
pre-commit and pre-push hooks. At level L1 the pre-push hook refuses every push,
also your own. You can control this:

```bash
git config factory.adopt false       # never adopt this repository
FACTORY_LEVEL=L2 git push            # one push from an adopted repository
export FACTORY_FINISH_GATE=off       # no gate at all
```

`Level: L2` in `knowledge/adoption.md` allows each push from that repository, also
by an agent.

| Harness | Where | Note |
| --- | --- | --- |
| Claude Code | `~/.claude/settings.json` | `SessionStart` and `Stop` |
| Codex | `~/.codex/hooks.json` | trust it once with `/hooks`; not proved in a live session |
| Copilot | `~/.copilot/hooks/factory-finish-gate.json` | `sessionStart` and `agentStop` |
| OpenCode | `~/.config/opencode/plugins/factory-finish-gate.js` | uses the hook `experimental.idle`, proved on 2.5.1 |
| Antigravity | `~/.gemini/config/hooks.json` | `SessionStart` and `Stop` (`factory-finish-gate`); reads `transcript_full.jsonl` when truncated |

## Status and harness smoke

`node ~/.factory/scripts/status.mjs` prints one compact factory status: open
goals and todos for the current folder, memory and digest state, recent
context, outcome evidence rollup, context index freshness, stale knowledge
hashes and install health. `--json` prints the object,
`--no-install` and `--no-knowledge` skip the slower scans, `--project` selects
active goals, todos and the context index (default cwd), `--root` selects the
factory checkout for knowledge and install checks, `--home` overrides the
factory home, and `--check` runs fixtures. The `factory-knowledge` MCP server
exposes the same object as the `status` tool.

`node ~/.factory/scripts/harness-smoke.mjs` runs one fixed prompt through each
available CLI harness (Claude Code, OpenCode, Copilot) in a temporary project,
scores the reply against the result envelope and the expected `analyzing-data`
route, probes the MCP server's `status` call and session priming with seeded
memory, goal and todo entries, and writes
`runs/<date>-harness-smoke/REPORT.md`. Flags: `--list`,
`--harness claude,opencode,copilot`, `--timeout SECONDS`, `--out DIR`,
`--no-save`, `--dry-run` and `--check`. A harness whose CLI is missing is
reported as SKIP.

## Handoff, repo adoption and run records

```bash
node ~/.factory/scripts/handoff.mjs --summary "Finished the parser slice" --next "Add the CLI flag"
node ~/.factory/scripts/adopt-repo.mjs [project] [--name NAME] [--verify CMD] [--run-verify]
node ~/.factory/scripts/run-record.mjs new <slug> --goal TEXT --chain "a -> b" --exit-test TEXT
node ~/.factory/scripts/guard.mjs [--project DIR] [--level L0|L1|L2] -- <command>
node ~/.factory/scripts/guard.mjs [--project DIR] [--level L0|L1|L2] --path FILE
node ~/.factory/scripts/guard.mjs --hook   # JSON on stdin from a harness hook
node ~/.factory/scripts/guard.mjs --staged --project DIR
node ~/.factory/scripts/guard.mjs --pre-push --project DIR
```

`handoff.mjs` writes `runs/<date>-handoff/HANDOFF.md` with open goals and todos,
recent context, memory digest, changed files (`git status --short`) and the
`Verify:` command from `knowledge/adoption.md`. Secret values in the summary,
next step and verify command are redacted. The latest project handoff is
injected at session start where priming hooks are supported. Flags:
`--project DIR`, `--out FILE`, `--verify CMD`, `--stdout`, `--json`, `--check`.

`adopt-repo.mjs` detects the stack and verify command, adds the managed
`<!-- factory:start -->` block to `AGENTS.md` (keeping user text), writes
`knowledge/adoption.md` (with `Level:` and `Protected:`), `knowledge/MAP.md`,
`knowledge/journal.md`, a starter `.repo-map.jsonc`, adds `runs/` to
`.git/info/exclude`, and installs executable `.git/hooks/pre-commit` and
`.git/hooks/pre-push` guards in a git repo. Existing user hooks are left
untouched. It is idempotent: existing files are kept.
Flags: `--name`, `--verify`, `--run-verify`, `--json`, `--check`.

`guard.mjs` checks a command or file path before the act. It blocks acts above
the session level (L0 write, L1 local commit, L2 outward), writes to paths
listed under `Protected:` in `knowledge/adoption.md` (globs or prefixes; `none`
ignored), and arguments that look like secrets. L1 blocks push, merge, deploy
and publish. Text that only names an act passes in a commit message, a search or
a todo note. It stays blocked in an argument of a command that could run it, such
as `npx` or `python3 -c`, and on a line with a function, a group or a
substitution, or with a script that the line writes and runs.
`--path FILE` checks one write target; otherwise pass the command
after `--`. Exit status 2 means blocked; `--json` prints the decision.
`--hook` reads the tool event from stdin and blocks shell commands, file
writes and Codex `apply_patch` targets through the same checks; the installer
registers it as a pre-tool hook in Claude Code, Codex, Gemini, Antigravity and
Copilot. For Antigravity (`--hook antigravity`), it exits 0 and emits
`{"decision":"allow"}` or `{"decision":"deny","reason":"..."}` on stdout. `--staged`
checks staged git files and `--pre-push` blocks an outward push; adopt-repo
installs both as git hooks.

`run-record.mjs` maintains `runs/<id>/RUN.md` for unattended work:
`new`, `slice`, `status <run> <#> <status> [--evidence TEXT]`, `log <run> TEXT`,
`report <run> --from FILE` (validates the envelope) and `check <run>` (validates
the header, chain skills, slice evidence and report). `--check` runs fixtures.

## Persistent memory, context, todos and goals

Memory holds durable facts across sessions and agents. Context holds long text
outside the context window: command output, logs, documents. Todos hold open
work for the project folder, so a new session or agent resumes the same list.
Goals hold durable objectives with an exit test and a next step, so later work
resumes the same deliverable instead of re-deriving it.

```bash
node ~/.factory/scripts/memory.mjs remember "User prefers short replies" --kind preference --scope global
node ~/.factory/scripts/memory.mjs recall "prefers"
node ~/.factory/scripts/memory.mjs update <id> "User prefers short replies and dates"
node ~/.factory/scripts/memory.mjs forget <id>
node ~/.factory/scripts/memory.mjs digest
node ~/.factory/scripts/memory.mjs export --file memories.jsonl
node ~/.factory/scripts/memory.mjs import --file memories.jsonl
node ~/.factory/scripts/memory.mjs prune --older-than 30d
node ~/.factory/scripts/memory.mjs prune --max-entries 500
node ~/.factory/scripts/memory.mjs compact

node ~/.factory/scripts/context.mjs add --ttl 7d --label build < build.log
node ~/.factory/scripts/context.mjs search "error"
node ~/.factory/scripts/context.mjs show <id>
node ~/.factory/scripts/context.mjs run --label tests -- npm test
node ~/.factory/scripts/context.mjs prune --expired
node ~/.factory/scripts/context.mjs prune --older-than 30d
node ~/.factory/scripts/context.mjs prune --max-bytes 10mb

node ~/.factory/scripts/todo.mjs add "Run the release checks" --note "owner: sam"
node ~/.factory/scripts/todo.mjs list
node ~/.factory/scripts/todo.mjs start <id>
node ~/.factory/scripts/todo.mjs done <id>
node ~/.factory/scripts/todo.mjs block <id> --note "waiting on credentials"
node ~/.factory/scripts/todo.mjs remove <id>
node ~/.factory/scripts/todo.mjs clear

node ~/.factory/scripts/goal.mjs add "Ship release 1.0" --exit-test "npm test exits 0" --next "Finish changelog"
node ~/.factory/scripts/goal.mjs list
node ~/.factory/scripts/goal.mjs update <id> --next "Run release checks"
node ~/.factory/scripts/goal.mjs block <id> --note "waiting on approval"
node ~/.factory/scripts/goal.mjs reopen <id>
node ~/.factory/scripts/goal.mjs done <id> --note "verified"
node ~/.factory/scripts/goal.mjs remove <id>
node ~/.factory/scripts/goal.mjs clear
```

`remember`, `update`, `forget` and `import` refresh the global digest at
`~/.factory/memory/digest.md` (preferences first, capped at 6000 characters).
Harnesses read that file before opening the full store. `export` prints JSONL;
`import` merges by id and skips duplicates. `memory prune` drops entries older
than a number of days or beyond an entry cap; `memory compact` removes project
entries that duplicate global text, and a project entry that repeats global
text is flagged with `conflictWith` while recall prefers the project copy.
`context run` stores the full combined stdout/stderr, prints a bounded preview
and exits with the command's code. Secrets are redacted from memory, context
and handoff text, and memory writes refuse secret-looking values. `context`
entries accept `--ttl DAYS` (or `FACTORY_CONTEXT_TTL_DAYS`), expire after that
window, and `context prune` removes expired entries, entries older than a
number of days, or keeps the newest entries within a byte budget (`b`, `kb`,
`mb`, `gb` suffixes accepted). Store writes use a lock file and wait when
another agent is writing (`FACTORY_LOCK_TIMEOUT_MS`).
Todos are JSONL at `~/.factory/todo/todos.jsonl`. A todo id is `t-` plus 8
hash characters; status is `pending`, `in_progress`, `blocked` or `completed`.
`todo list` shows open todos for the current project folder; `start`, `done`
and `block` move one todo, and `clear` removes completed todos.

Goals are JSONL at `~/.factory/goal/goals.jsonl`. A goal id is `g-` plus 8
hex characters; status is `active`, `blocked` or `completed`, with an optional
`exitTest`, `nextStep` and `note`. `goal list` shows open goals for the current
project folder; `block`, `reopen` and `done` move one goal, and `clear` removes
completed goals.

The installer primes sessions with the latest handoff, digest plus open project
goals and todos: Claude Code, Codex, Gemini and Antigravity run
`node <factory>/scripts/memory-prime.mjs` as a SessionStart hook (Antigravity
reads `cwd` from stdin and emits `injectSteps`), and OpenCode loads `digest.md`
through its `instructions` (its MCP tools cover goals and todos). Run
`node <factory>/scripts/doctor.mjs --fix` if a config loses the hook.

### Evidence ledger and route advice

Outcome results stay in their run directory and can be imported into an
append-only local ledger at `~/.factory/evidence/events.jsonl`:

```bash
node scripts/evidence.mjs import runs/<run-id>/outcome/results.jsonl
node scripts/evidence.mjs import runs/<run-id>/outcome
node scripts/evidence.mjs add --kind note --text "CI regression" --target skills/improving-factory/SKILL.md --ok
node scripts/evidence.mjs list --limit 50
node scripts/evidence.mjs rollup --json
node scripts/evidence.mjs advice --min-samples 2 --min-success 0.8 --json
```

`import` accepts outcome `results.jsonl` files or a run directory and skips
already captured records; append writes use a lock and redact secrets. `rollup`
groups outcome records by route, harness and model; unknown token and cost
values remain `null` and are not treated as zero. `advice` ranks eligible
routes by lowest known average cost, then lowest known average latency, then
lexically. It is an advisory report only: it never rewrites routes, tiers or
configuration and returns `applied: false`.

### Context index and packs

The context index is a rebuildable local SQLite/FTS5 cache at
`~/.factory/context-index/index-<root-hash>.sqlite`. It indexes Markdown,
scripts, evals, CI files and repo-map facets with line ranges, heading
chunks, freshness hashes and extracted links/imports/Basis edges:

```bash
node scripts/context-index.mjs build --incremental
node scripts/context-index.mjs status --json
node scripts/context-index.mjs search "outcome signature"
node scripts/context-index.mjs pack --query "improvement gates" --budget 4000
node scripts/context-index.mjs impact skills/improving-factory/SKILL.md --json
```

`pack` returns a prompt-sized context pack with citations, headings, token
estimates and stale-source warnings. `impact` returns outgoing/incoming links
and reachable stale files from extracted references. The index skips symlinks,
ignored directories and oversized/binary files, redacts secret-looking lines
before indexing, and is always safe to rebuild. It is a cache, not source of
truth: `knowledge/` Markdown and the code remain canonical.

The `factory-knowledge` MCP server exposes `status`, `remember`, `recall`,
`context_add`, `context_search`, `context_get`, `todo_add`, `todo_list`,
`todo_update`, `todo_remove`, `goal_add`, `goal_list`, `goal_update`,
`goal_done`, `goal_remove`, `evidence_add`, `evidence_list`, `evidence_rollup`,
`evidence_advice`, `context_index_build`, `context_index_status`,
`context_index_search`, `context_pack` and `context_impact`. With no MCP, the CLI
is the fallback; management commands (`update`, `forget`, `digest`, `export`,
`import`, `run`, `prune`, `start`, `done`, `block`, `clear`, `reopen`) are
CLI-only. `FACTORY_HOME`, `FACTORY_MEMORY_DIR`, `FACTORY_CONTEXT_DIR`,
`FACTORY_TODO_DIR`, `FACTORY_GOAL_DIR`, `FACTORY_EVIDENCE_DIR`,
`FACTORY_CONTEXT_INDEX_DIR` and `FACTORY_CONTEXT_INDEX_DB` override the default
paths. Never store secrets.

## Quality evals

Routing and skill quality cases live in `evals/routing-golden.json`, compiled
from the route table. Score replies end to end:

```bash
node scripts/skill-eval.mjs --check                # validate the case file
node scripts/skill-eval.mjs --sheet <id>           # print the prompt
node scripts/skill-eval.mjs --score <id> <file>    # score one result envelope
node scripts/skill-eval.mjs --live                 # run all cases through detected harness CLIs
```

`--live` copies the factory into a temporary project per case, runs each
detected harness CLI (Claude Code, OpenCode, Copilot) without an interactive
user, scores the reply and writes `runs/<date>-skill-eval-live/REPORT.md`.
Limit it with `--harness claude,opencode,copilot`, `--case id,id`,
`--max-cases N`, `--timeout SECONDS`, `--out DIR`, `--no-save` or `--json`.
A missing CLI is reported as SKIP.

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

The server answers `map`, `search`, `status`, `remember`, `recall`,
`context_add`, `context_search`, `context_get`, `todo_add`, `todo_list`,
`todo_update`, `todo_remove`, `goal_add`, `goal_list`, `goal_update`, `goal_done`,
`goal_remove`, `evidence_add`, `evidence_list`, `evidence_rollup`,
`evidence_advice`, `context_index_build`, `context_index_status`,
`context_index_search`, `context_pack` and `context_impact`. It needs no
dependency.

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
