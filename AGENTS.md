# an-software-factory

A shared skill library. One skill per job. Each skill is plain Markdown with
minimal frontmatter, so Claude Code, OpenCode, Copilot and Codex read the same
file. The harness runs the work; there is no runner script.

Install, harness setup, the knowledge server and the repo map:
[docs/INSTALL.md](docs/INSTALL.md).

`node scripts/install.mjs` makes this one portable work environment on any
computer and any harness: one canonical copy at `~/.factory/`, skills in every
detected harness folder, a managed instruction block, the `factory-knowledge`
MCP server registered, and persistent memory, context, todo, goal and evidence
stores plus a rebuildable context index under `~/.factory/memory/`,
`~/.factory/context/`, `~/.factory/todo/`, `~/.factory/goal/`,
`~/.factory/evidence/` and `~/.factory/context-index/`.

## Start here

Every request starts with
[orchestrating-factory](skills/orchestrating-factory/SKILL.md). It does this:

1. The request names a skill. Read that skill and follow it.
2. Otherwise triage with [triaging-requests](skills/triaging-requests/SKILL.md).
   Its [route table](skills/triaging-requests/references/route-table.md) gives
   the chain, the model tier and the expected outcome for each kind of request.
3. A question: answer with evidence. No run, no plan, no subagent unless the
   read is long.
4. A job with one slice: do it, run the exit test, report. No `runs/` folder.
5. A job with two or more slices, or a request to run unattended: the full
   orchestration checklist.

When a session starts in a git repository, the factory adopts it or brings its
`AGENTS.md` block up to date; see
[decision 0008](knowledge/decisions/0008-setup-at-session-start.md).

## Model tiers

The model of each subagent is the main control on cost and quality.

| Tier | Role | Agent |
| --- | --- | --- |
| T1 cheap | read, search, record, run a named check, review one lens | `factory-t1` |
| T2 standard | implement, diagnose, review, write a document | `factory-t2` |
| T3 deep | design, audit, panel, trade-off decision | `factory-t3` |

- Model IDs live only in `scripts/tiers.json`. Run
  `node scripts/agents.mjs write` to regenerate the agent files for Copilot,
  Claude Code and OpenCode. Codex uses the IDs or the profiles in
  `.codex/config.toml`.
- Start at the tier of the route row. Escalate one tier after a failed check,
  at most twice. The reviewer uses a different model than the writer.
- A code review starts four T1 reviewers in one step: simplify, performance,
  security and quality. The lead confirms their findings and gives one verdict.
- Use a subagent for parallel slices, a long read or an independent review.
  Not for a question or a one-file change.

## Limits

- Default level L1: edit, test and commit locally. Never push, deploy, merge or
  publish unless the request names that act.
- Stop and report `blocked` on scope growth, a protected path, a secret, money,
  an act above the level, or a third failed check.
- Check a command or file write before running it with
  `node scripts/guard.mjs [--project DIR] [--level L0|L1|L2] -- <command>` or
  `--path FILE`. It blocks acts above the level, protected paths from
  `knowledge/adoption.md` and secret-looking arguments; exit 2 means blocked.
- Never claim done without a check you ran. List what you did not run.

## Learn once

The route table is the memory that stops the same approach being re-invented.
A composed chain used twice becomes a row. A row that fails twice is fixed. A
missing capability is one line in `knowledge/gaps.md`. A repo fact for the next
session is one line in `knowledge/journal.md`. Read `knowledge/MAP.md` before you
re-derive anything about this repo.

## Memory and context

- Durable facts across sessions and agents go in the memory store:
  `remember` and `recall`, or `node scripts/memory.mjs`. Correct an entry with
  `update`, remove one with `forget`, and read the short global digest at
  `~/.factory/memory/digest.md`; it refreshes on every memory change. Sync a
  machine with `memory.mjs export` and `memory.mjs import` (merge by id,
  duplicates skipped). Clean up with `memory.mjs prune --older-than 30d` or
  `--max-entries N`, and `memory.mjs compact` to drop redundant project copies
  of global memory. A project entry that repeats global text is flagged with
  `conflictWith` and overrides the global one in recall. Writes refuse
  secret-looking text and wait on a per-store lock before updating.
- Long output stays out of the context window: store it with `context_add`,
  then read a bounded range with `context_search` and `context_get`, or
  `node scripts/context.mjs`. For command output use
  `context.mjs run -- <command>`: it stores the full output, prints a bounded
  summary and keeps the command's exit code. Secrets are redacted before
  storage. Set `--ttl DAYS` (or `FACTORY_CONTEXT_TTL_DAYS`) to expire an entry;
  clean up with `context.mjs prune --expired`, `--older-than 30d` or
  `--max-bytes 10mb`.
- Outcome evidence lives in an append-only local ledger:
  `node scripts/evidence.mjs import runs/<id>/outcome/results.jsonl` captures
  records idempotently with redaction; `rollup` groups route, harness and model
  metrics; `advice` reports eligible routes by known cost, latency and lexical
  order without mutating config (`applied: false`). Unknown token and cost
  values remain `null`, never zero.
- The rebuildable context index (`node scripts/context-index.mjs` or MCP tools
  `context_index_build`, `context_index_status`, `context_index_search`,
  `context_pack`, `context_impact`) indexes repo Markdown, scripts, evals and
  CI files into local SQLite/FTS5 with citations, chunk bounds, freshness
  hashes, extracted links/imports/Basis edges, token-budgeted context packs and
  impact queries. It is a derived cache: never edit it or treat it as a source
  of truth; rebuild when stale.
- Open objectives live in the goal store, scoped to the project folder:
  `goal_add`, `goal_list`, `goal_update`, `goal_done` and `goal_remove`, or
  `node scripts/goal.mjs` (`add`, `list`, `update`, `block`, `reopen`, `done`,
  `remove`, `clear`). A goal holds an objective, an exit test, a next step and
  status `active`, `blocked` or `completed`. List open goals at the start, keep
  the objective and next step current as you work, mark `blocked` with a note
  when stopped, and complete a goal only after its exit test is verified.
  Session priming injects open goals where hooks are supported.
- Open work lives in the todo store, scoped to the project folder: `todo_add`,
  `todo_list`, `todo_update` and `todo_remove`, or `node scripts/todo.mjs`
  (`add`, `list`, `update`, `start`, `done`, `block`, `remove`, `clear`). Add a
  todo for each slice of multi-step work, mark it `in_progress` before starting,
  and mark it `completed` or `blocked` with a note. Session priming injects open
  todos where hooks are supported.
- The stores and `status` are MCP tools on `factory-knowledge` (`status`,
  `remember`, `recall`, `context_add`, `context_search`, `context_get`,
  `todo_add`, `todo_list`, `todo_update`, `todo_remove`, `goal_add`,
  `goal_list`, `goal_update`, `goal_done`, `goal_remove`, `evidence_add`,
  `evidence_list`, `evidence_rollup`, `evidence_advice`,
  `context_index_build`, `context_index_status`, `context_index_search`,
  `context_pack`, `context_impact`), and all fall back to the CLI when MCP is
  absent; management commands (`update`, `forget`, `digest`, `export`,
  `import`, `run`, `prune`, `start`, `done`, `block`, `clear`, `reopen`) are
  CLI-only.
- Get one compact picture with `node scripts/status.mjs` (or the `status` MCP
  tool): open goals and todos, memory digest state, recent context, outcome
  evidence rollup, context index freshness for the active project, stale
  knowledge pages and install health. `--project` selects the project and
  `--root` the factory checkout; `--json`, `--no-install` and `--no-knowledge`
  adjust the output.
- Prove an installed harness end to end with `node scripts/harness-smoke.mjs`:
  it runs a fixed prompt in a temporary project through each available CLI
  harness (Claude Code, OpenCode, Copilot), checks the result envelope and the
  expected route, probes the MCP `status` call and session priming, and writes
  `runs/<date>-harness-smoke/REPORT.md`. `--list`, `--harness`, `--dry-run` and
  `--check` cover planning and self-test.
- End or pause a session with `node scripts/handoff.mjs --summary ... --next ...`:
  it writes `runs/<date>-handoff/HANDOFF.md` with open goals and todos, recent
  context, memory digest, changed files and the verification command. Secret
  values in the summary, next step or verification command are redacted. The
  latest project handoff is injected by session priming where hooks are
  supported.
- Adopt a repository in one command with
  `node scripts/adopt-repo.mjs [project]` (or read
  [adopting-repos](skills/adopting-repos/SKILL.md)): it detects stack and verify
  command, adds the managed block to `AGENTS.md`, writes `knowledge/adoption.md`
  (including `Level:` and `Protected:`), `MAP.md`, `journal.md` and a starter
  `.repo-map.jsonc`.
- Unattended work writes `runs/<id>/RUN.md` from
  [the run record](skills/orchestrating-factory/references/run-record.md). Keep
  it with `node scripts/run-record.mjs new|slice|status|log|report|check`
  instead of editing by hand.
- Check the installed copy, harness folders, instruction blocks, MCP configs,
  memory priming, knowledge hashes and stores with
  `node ~/.factory/scripts/doctor.mjs` (or `node scripts/doctor.mjs` in a
  clone). `--fix` re-applies the install when config drift is found.
- The installer adds a SessionStart priming hook (`memory-prime.mjs`) for
  Claude Code, Codex and Gemini that prints the latest project handoff, digest,
  open project goals and open project todos, and registers the digest in
  OpenCode's `instructions`; trust the Codex hook once with `/hooks`. It also
  registers `guard.mjs --hook` as a pre-tool hook in Claude Code, Codex and
  Gemini; `adopt-repo.mjs` installs `guard.mjs --staged` and `--pre-push` as
  git hooks in an adopted repo.
- Update an installed copy with `node ~/.factory/scripts/install.mjs --update`:
  it snapshots `memory/`, `context/`, `todo/`, `goal/`, `evidence/` and
  `context-index/`, runs `git pull --ff-only` in the source checkout, reinstalls
  and runs the doctor.
- Never store secrets in memory, context, todo, goal or knowledge files. The
  stores refuse or redact secret-looking text, handoff redacts it, and
  `guard.mjs` blocks it in commands.

## Evals

Routing quality is checked against `evals/routing-golden.json` with
`node scripts/skill-eval.mjs --check`, `--sheet <id>` and
`--score <id> <file>`. `--live` runs the prompts through detected harness CLIs
and writes `runs/<date>-skill-eval-live/REPORT.md`. Add a case when a route row
or skill changes. See `evals/README.md`.

Executable outcomes use `scripts/skill-eval.mjs --suite outcome` and JSONL
under `runs/`: `node scripts/skill-eval.mjs --check --suite outcome` proves
false-done and untouched-broken cases fail, and
`--live --suite outcome --harness claude,opencode` records real routing and
artifact checks. `node scripts/improve-factory.mjs --check` proves isolated
improvement-candidate generation and canonical-tree integrity. Candidate
generation never installs or promotes a change; capture and compare evidence
with `node scripts/evidence.mjs import|rollup|advice`, and use
`node scripts/context-index.mjs build|search|pack|impact|status` for cited local
retrieval; see [improving-factory](skills/improving-factory/SKILL.md) and
[docs/OUTCOMES.md](docs/OUTCOMES.md).

## Result block

Every reply ends with the result block from `scripts/report-schema.json`:
`Outcome`, `Chain`, `Tiers used`, `Evidence`, `Changed`, `Docs impact`,
`Assumed`, `Blocked`, `Not verified`, `Learned`. Outcome is `done`, `blocked`,
`candidate` or `answered`. Run `node scripts/check-report.mjs <file>` on the
block before you ship the reply. The finish gate (`scripts/finish-gate.mjs`)
checks it when files changed, sends you back one time when it is wrong, and
adopts a repository that has no `knowledge/adoption.md`. The template and rules are in
`skills/orchestrating-factory/references/result-envelope.md`.

## Skills

Read a skill file before you do that job. Do not guess its steps.

| Skill | Use when |
| --- | --- |
| [triaging-requests](skills/triaging-requests/SKILL.md) | A request arrives with no plan, or must start without a person to ask. |
| [orchestrating-factory](skills/orchestrating-factory/SKILL.md) | A job has several slices, or must run to the end unattended. |
| [improving-factory](skills/improving-factory/SKILL.md) | Repeated measured failures need an isolated, reviewed improvement candidate. |
| [adopting-repos](skills/adopting-repos/SKILL.md) | The factory meets a new repository, or one with its own tooling. |
| [installing-knowledge-mcp](skills/installing-knowledge-mcp/SKILL.md) | A harness, computer or session needs the knowledge server. |
| [analyzing-data](skills/analyzing-data/SKILL.md) | A dataset, table, log or metrics export must become a verified answer, summary or chart. |
| [writing-communication](skills/writing-communication/SKILL.md) | A non-code message such as an email, update, announcement or summary must be written or rewritten. |
| [running-meetings](skills/running-meetings/SKILL.md) | A meeting needs an agenda, or notes must record decisions and action items. |
| [managing-projects](skills/managing-projects/SKILL.md) | Non-code work needs a plan, status report, milestone list, risk list or next actions. |
| [handing-off-work](skills/handing-off-work/SKILL.md) | A session is ending or pausing, or the user asks for a handoff or where to pick up next. |
| [mapping-repos](skills/mapping-repos/SKILL.md) | A repository needs its first repo map, or the map is partial or stale. |
| [navigating-repos](skills/navigating-repos/SKILL.md) | A question asks where code lives, and a repo map exists. |
| [scoping-tasks](skills/scoping-tasks/SKILL.md) | A request is vague, large, or has no clear end state. |
| [planning-work](skills/planning-work/SKILL.md) | A job splits into parts that can run in parallel. |
| [exploring-codebase](skills/exploring-codebase/SKILL.md) | You must find where behavior lives before you plan. |
| [reading-history](skills/reading-history/SKILL.md) | A question asks why code is the way it is. |
| [researching-sources](skills/researching-sources/SKILL.md) | The answer depends on an outside library, version or standard. |
| [diagnosing-failures](skills/diagnosing-failures/SKILL.md) | Something is broken and the cause is not known. |
| [implementing-changes](skills/implementing-changes/SKILL.md) | A slice is ready and needs code. |
| [verifying-changes](skills/verifying-changes/SKILL.md) | After a code change, before you call it done. |
| [verifying-ui](skills/verifying-ui/SKILL.md) | A change touches a page, route, component or style. |
| [verifying-claims](skills/verifying-claims/SKILL.md) | A document must be proved against its sources. |
| [simplifying-code](skills/simplifying-code/SKILL.md) | The simplify nudge stops a commit, or code changes are ready to commit. |
| [reviewing-code](skills/reviewing-code/SKILL.md) | A diff is ready to merge and needs a second opinion. |
| [landing-changes](skills/landing-changes/SKILL.md) | Parallel slices must become one branch, or a slice must be reverted. |
| [writing-docs](skills/writing-docs/SKILL.md) | A change needs a document, or a document drifted from the code. |
| [auditing-code](skills/auditing-code/SKILL.md) | The whole repo needs a risk pass, or a release is near. |
| [ingesting-documents](skills/ingesting-documents/SKILL.md) | Source documents need extraction and precise references. |
| [deriving-requirements](skills/deriving-requirements/SKILL.md) | Source evidence must become reviewable requirements. |
| [facilitating-panels](skills/facilitating-panels/SKILL.md) | An idea needs challenge from different perspectives. |
| [prototyping-ideas](skills/prototyping-ideas/SKILL.md) | An uncertain idea needs a bounded experiment. |
| [designing-architecture](skills/designing-architecture/SKILL.md) | An application needs architecture choices and trade-offs. |
| [maintaining-workspace-knowledge](skills/maintaining-workspace-knowledge/SKILL.md) | A workspace must be remembered, or the knowledge base is stale. |
| [authoring-skills](skills/authoring-skills/SKILL.md) | The same problem keeps returning, or a run proved a missing capability. |

Add a row here when you add a skill. The index and the folder list must agree.

## Rules for this repo

- One skill is one folder under `skills/`, with a `SKILL.md` inside.
- Frontmatter holds only `name` and `description`.
- Name is gerund form in lowercase kebab-case and matches the folder name.
- `description` is third person, says what the skill does, then "Use when".
- The body is plain Markdown and names no tool that only one harness has.
- Cross-references use `## Related` with relative links.
- A skill that emits a document names its standard and version; copy the
  skeleton from `skills/writing-docs/references/templates.md`.
- Run `node scripts/check-skills.mjs` before you commit. It must pass.
- Folders that start with `_` are templates and are never linked.
