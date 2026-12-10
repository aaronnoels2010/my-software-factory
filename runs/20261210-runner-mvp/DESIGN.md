# Factory runner MVP

Design note. Standard: Google design doc.
Status: accepted for implementation. Owner approved 2026-12-10, with the
logging and tracing section below and the delegation defaults adopted.

## Understanding summary

- One zero-dependency Node CLI, `scripts/factory.mjs`, executes the loop that
  today exists only as Markdown skills.
- The runner owns intake, triage, brief, plan, execution, verify, review,
  report, curate and landing. The model proposes. The runner disposes.
- Harnesses are executors behind one adapter contract. The runner reads skills
  itself and injects the needed text into each prompt. It never trusts harness
  skill discovery. Codex, senpi and Copilot therefore work the same way.
- Adaptivity lives in data: `scripts/tiers.json` (models per harness),
  `scripts/job-types.json` (evidence shapes), the route table, and skills
  discovered dynamically from `skills/*/SKILL.md`.
- Unknown questions take a composed route. Unknown jobs take a candidate skill
  written inside the run and proven by its check. Neither path rewrites gates,
  levels or the block list at run time.
- MVP proves the design on three harnesses (OpenCode, Claude Code, Copilot
  CLI), one prompt-file fallback, a golden eval set, CI, and a checker that
  runs exit tests instead of trusting claims.

## Context

The audit of 2026-12-10 found instructions without an executor:

- `knowledge/adoption.md:7` records `Runner: none`. `knowledge/MAP.md:29`
  states that nothing runs in production and there are no tests.
- `knowledge/adoption.md:8` records `Tiers: not set`. The route table defines
  T1/T2/T3 only in abstract words
  (`skills/triaging-requests/references/route-table.md:40`).
- `scripts/check-run.mjs` validates presence, not truth
  (`skills/orchestrating-factory/SKILL.md:81`). It ignores Tier and Budget
  (fields checked at `scripts/check-run.mjs:52`), hard-codes six job types
  (`scripts/check-run.mjs:7`), and fails a `blocked` run that carries a
  `REPORT.md` (`scripts/check-run.mjs:152`). The tracing run hits that
  contradiction today (`runs/20261210-tracing-runs/RUN.md`).
- Four harness-loading questions are open (`knowledge/questions.md:5`):
  Claude Code symlinks, senpi nested references, Codex `AGENTS.md` discovery,
  stale links after a rename.
- The `discover` phase, requirements approval and prototype choice need a
  decision owner (`skills/orchestrating-factory/SKILL.md:46`,
  `skills/deriving-requirements/SKILL.md:12`,
  `skills/prototyping-ideas/SKILL.md:17`). Unattended, those questions cannot
  end `done` today.
- Pure questions return an answer with no run record and no checker
  (`skills/triaging-requests/SKILL.md:28`).
- Headless modes verified on the owner machine, 2026-12-10:
  `opencode run --model provider/model#variant --format json --worktree --auto`
  exists; `claude -p` exists; `copilot --model` with
  `--allow-tool`/`--deny-tool`/`--add-dir` exists. `codex` and `senpi` binaries
  are absent here, so their adapters are proven by `doctor`, not assumed.

## Goals

- Take any question to a checked output with no person in the loop, on every
  harness with a headless CLI.
- Execute the loop in code: triage, brief, plan, build, verify, review,
  report, curate, landing (L1 local commit).
- Map T1/T2/T3 to a concrete model per harness, with a fallback chain and an
  enforced budget (turns, minutes, cost where the harness reports usage).
- Run the exit test in the runner and store its output and exit code as
  evidence. Replace presence checks with result checks.
- Absorb new questions by composed routes, new jobs by candidate skills, new
  models and harnesses by data files. Record every adaptation in the trace.
- Prove harness equality with `doctor` plus a golden eval set in CI.
- End every run as `done` or `blocked`, with a valid report in both cases.

## Non-goals

- No raw-API agent loop in MVP. An API-only model has no files or shell. The
  runner tool loop for APIs is phase 2.
- No UI harness support. VS Code chat has no headless mode. Use Copilot CLI.
- No gate, level or block-list change at run time. Those changes are reviewed
  code changes with tests.
- No automatic promotion of a candidate skill into the library without its
  cold-run check passing and a normal commit.
- No push, deploy, merge or publish except L2 acts named in the brief.
- No new skill library. The runner executes the existing 28 skills.

## Assumptions

- Node 24 ESM, zero dependencies, clone-and-run, as in `knowledge/adoption.md:3`.
- Each harness exposes a headless CLI or accepts a prompt file. `doctor`
  verifies this per machine; a missing CLI is a reported state, not a crash.
- Model availability depends on plan and organisation policy. `tiers.json`
  carries fallbacks, and `doctor` probes the live model list.
- Usage reporting varies by harness. Where tokens or cost are absent, the
  budget cap falls back to turns and wall-clock minutes.
- The target repo has (or `factory adopt` writes) `knowledge/adoption.md`
  with stack, verify command, protected paths and tier mapping.

## Design

### Shape

```text
question
  -> intake      runner: target repo, level, budget caps
  -> triage      T1 adapter call -> JSON (kind, type, chain, exit test, tier)
  -> brief       runner validates JSON, writes BRIEF.md
  -> plan        slices, one writer per path, one worktree per slice
  -> build       one adapter call per slice (parallel where disjoint)
  -> verify      RUNNER runs exit test, secret scan, trace verify
  -> review      second adapter call, different tier/model, JSON verdict
  -> report      runner writes REPORT.md and RUN.md gate rows
  -> curate      journal lines; check-run must pass
  -> land        L1: local commit. L2: only acts named in the brief
```

Files added by MVP:

```text
scripts/factory.mjs            CLI: run, doctor, adopt, eval
scripts/adapters/opencode.mjs
scripts/adapters/claude.mjs
scripts/adapters/copilot.mjs
scripts/adapters/codex.mjs
scripts/adapters/prompt-file.mjs
scripts/tiers.json             T1/T2/T3 -> model per harness + fallbacks
scripts/job-types.json         evidence shapes (replaces hard-coded TYPES)
evals/golden.json              one prompt per route-table row, with checks
.github/workflows/verify.yml   checks + eval on every push
.github/muse-instructions.md
.github/agents/factory-*.md    Copilot tier agents (T1/T2/T3)
.claude/settings.json          Claude Code permissions, mirrors L0/L1/L2
.codex/config.toml             Codex sandbox + model defaults
```

### Skill injection (the harness-proof rule)

The runner never relies on a harness to discover skills:

1. Discover skills from `skills/*/SKILL.md` at run start. No hard-coded list.
2. Route with `skills/triaging-requests/references/route-table.md`, read by
   the runner and injected into the triage prompt.
3. For each step, inject the full text of the step skill, plus its one-level
   `references/` files on demand.
4. Candidate skills in `runs/<id>/skills/` join the discovered set for that
   run only.

This closes open questions Q-1 to Q-4 by construction: Claude Code, senpi and
Codex receive identical skill text. Symlinks stay a convenience for
interactive sessions; unattended runs do not depend on them.

### Adapter contract

```js
// every adapter implements the same six operations
{
  doctor(),        // CLI exists, version, live model list, capability flags
  models(),        // model IDs available on this account and plan
  run(prompt, { tier, level, worktree, files }),  // -> { text, usage, exitCode }
  options(tier, level),  // -> { model, effort, allow, deny } for this harness
  parseUsage(out), // -> { input, output, costUsd } or null
  capabilities(),  // { shell, edit, network, browser, ... } for slice checks
}
```

Adapter notes, from the verified flags:

| Adapter | Headless call | Level translation |
| --- | --- | --- |
| OpenCode | `opencode run --model p/m#variant --format json` | `--auto` plus deny rules per level; `--worktree` per slice |
| Claude Code | `claude -p --model <id> --output-format json` | Permission mode per level |
| Copilot CLI | `copilot --model <id> -p <prompt>` | `--allow-tool` / `--deny-tool` per level; `--add-dir` for the repo |
| Codex | headless exec mode, probed by `doctor` | Sandbox mode per level |
| Prompt file | Writes `runs/<id>/prompt-s<N>.md`, waits for an output file | Manual-start fallback; doctor marks the harness `manual` |

### Tier and budget resolution

`scripts/tiers.json` is the only model map in the repo:

```json
{
  "opencode": {
    "T1": ["opencode-go/glm-5.3-flash#low", "opencode-go/gpt-6-luna#low"],
    "T2": ["opencode-go/qwen3.7-plus#medium", "opencode-go/deepseek-v4-pro#high"],
    "T3": ["opencode-go/kimi-k3.1-pro#high", "opencode-go/gemini-4-argon#high"]
  },
  "copilot": {
    "T1": ["gpt-6-luna"], "T2": ["gpt-6.1-terra"], "T3": ["gpt-6.2-astra"]
  },
  "claude": { "T1": ["haiku"], "T2": ["sonnet"], "T3": ["opus"] }
}
```

Resolution rules:

1. `doctor` intersects each list with the live model list.
2. The runner takes the first available entry. No entry means `blocked`
   with the missing model named.
3. Budget: `maxTurns`, `maxMinutes`, `maxCostUsd` per brief. The runner stops
   a slice at the first cap it can measure. A cap it cannot measure is
   recorded as `unmeasured`, never as zero.
4. Escalation: a failed gate retries at the same tier twice, then one tier
   up. A third failure ends the slice `blocked`. (Route-table cost rule,
   `skills/triaging-requests/references/route-table.md:50`.)

### Job types as data

`scripts/job-types.json` replaces the hard-coded set:

```json
{
  "feature":  { "phases": ["plan", "build", "verify", "review"], "evidence": "exit test + suite" },
  "bug":      { "phases": ["plan", "build", "verify", "review"], "evidence": "red test, then green" },
  "docs":     { "phases": ["write", "claims"], "evidence": "claims pass" },
  "changelog":{ "phases": ["derive", "claims"], "evidence": "entry per commit" },
  "audit":    { "phases": ["audit", "triage", "fix", "reaudit"], "evidence": "ranked findings" },
  "refactor": { "phases": ["plan", "build", "verify", "review"], "evidence": "suite passes" },
  "composed": { "phases": ["scope", "build", "verify", "review"], "evidence": "brief exit test" }
}
```

- `check-run.mjs` reads this file. An unknown type is accepted as `composed`
  with a recorded assumption; it is never a hard rejection.
- Adding a type is a data change plus one eval fixture. No code edit.

### Triage output contract

The triage call returns JSON only. The runner validates it before any work:

```json
{ "goal": "...", "kind": "answer|artefact|act", "type": "bug|composed|...",
  "chain": ["diagnosing-failures", "verifying-changes"], "route": "table|composed",
  "tier": "T1|T2|T3", "exitTest": "node scripts/...", "level": "L1",
  "assumed": ["..."], "blocked": [] }
```

Invalid JSON or a missing field costs one retry. A second invalid answer
ends the run `blocked` at intake. The model never writes the brief.

### Answer path

Questions get a run too, in light form:

- `runs/<id>/ANSWER.md` holds the answer, the evidence (`path:line` or URL)
  and the source tier reached.
- `check-run.mjs` accepts `ANSWER.md` in place of `RUN.md` slices when
  `Kind: answer`, and requires at least one evidence citation per claim row.
- Cost: one reader slice, no plan, no review gate beyond citation presence.

### Verify, review and checker v2

The runner, not the model, produces gate evidence:

| Gate | Evidence produced by the runner |
| --- | --- |
| plan | Brief fields validated; slice paths pairwise disjoint (existing overlap check) |
| protection | Slice writes checked against `Protected:`; secret scan of diff and trace |
| evidence | Exit-test command run by the runner; stdout, exit code and hash stored |
| second-opinion | Review call on a different tier or harness; `author`/`reviewer` are runner-recorded call IDs, not model text |
| report | `REPORT.md` written by the runner; trace verified by `scripts/trace.mjs verify` |

`check-run.mjs` changes in MVP:

1. Read `job-types.json`; unknown type falls back to `composed`.
2. Validate `Tier` and `Budget` fields (present, tier in T1/T2/T3).
3. Accept a `REPORT.md` whose outcome is `blocked` when every gate row
   matches the trace verdict. This closes the tracing-run contradiction.
4. Require the stored exit-test result (command, exit code, evidence path)
   for an `evidence` pass. Presence of words no longer passes a gate.
5. Run the secret scan patterns over trace and evidence files.

### Adaptation rules (fixed in code, not negotiable per run)

| Situation | Behaviour |
| --- | --- |
| Route-table row fits | Use row chain and tier |
| No row fits | Compose from single-job skills; record `Route: composed` |
| No skill fits | Candidate skill in `runs/<id>/skills/`; gap row in `knowledge/gaps.md` before build |
| Candidate check passes | Run may finish `done`; candidate promotion is a later reviewed commit |
| Candidate fails or no candidate | Run ends `blocked` with gap ID and missing capability |
| Route used twice | Becomes a route-table row (authoring-skills owns the edit) |
| Row fails its check twice | Fix the row, not the question |
| Question names no check | Scope/design skills produce a decision artifact; status `candidate` |
| Job needs an owner decision | Status `candidate` until the delegation policy (below) allows the runner to decide |

Immutable core: block list (secrets, money, protected paths, scope growth,
acts above level), stop rules (retry twice, third failure blocks), evidence
rule (no done without a runner-produced result), level limits. A run cannot
change these. A reviewed code change can.

### Delegation policy for owner decisions

`knowledge/delegation.md` (new, written by `factory adopt`):

- Names the decision owner per decision class (requirements approval,
  architecture choice, prototype pick).
- States which classes the runner may decide alone at L1 (reversible,
  inside an approved plan) and which always end `candidate`.
- Until the file names an owner, those classes end `candidate`. The runner
  never invents an approver.

### Doctor and harness configs

`factory doctor` prints, per harness: CLI path and version, live model list
intersected with `tiers.json`, capability flags, the level-to-flags
translation, and skill-load state. Exit 0 only when at least one harness is
`ready`. `manual` (prompt-file) counts as degraded, exit 0 with a warning.

Committed configs make interactive sessions match unattended ones:
`.github/muse-instructions.md`, `.github/agents/factory-t1.md` /
`factory-t2.md` / `factory-t3.md`, `.claude/settings.json`,
`.codex/config.toml`, and the existing `opencode.jsonc`.

### Adoption and landing as commands

- `factory adopt <path>`: writes `knowledge/adoption.md` (stack, verify,
  protected, runner, tiers copied from `tiers.json`), the repo-map skeleton
  when `.repo-map.jsonc` exists, and the agent-file pointer. Then runs the
  verify command and records the baseline.
- Landing: after `check-run` passes, the runner creates the slice worktree
  commits itself (one commit per slice, message from the brief goal). Push
  and pull request stay L2-only and need `gh` plus a named act in the brief.

### CLI surface

```bash
node scripts/factory.mjs doctor
node scripts/factory.mjs run "<question>" [--harness H] [--tier T1|T2|T3] [--level L0|L1|L2]
node scripts/factory.mjs adopt <path>
node scripts/factory.mjs eval [--harness H]     # golden prompts, report pass rate
node scripts/factory.mjs --check                # self-test on fixtures, no model calls
```

`--check` follows the repo pattern (`trace.mjs --check`, `knowledge-mcp.mjs
--check`): fixtures in a temp folder, a stub adapter, no network, no model.

### MVP slices

| Slice | Work | Check |
| --- | --- | --- |
| S1 data + checker | `tiers.json`, `job-types.json`, checker v2 (tier/budget fields, composed fallback, blocked-report rule, exit-test evidence, secret scan) | `node scripts/check-run.mjs` on fixture runs: pass, blocked-with-report, missing-tier, unknown-type |
| S2 triage core | `factory.mjs` skeleton: intake, triage JSON contract, brief writer, answer path | `--check` with stub adapter: valid JSON writes a brief; invalid JSON blocks at intake |
| S3 adapters | OpenCode, Claude Code, Copilot CLI, prompt-file; permission translation; worktree per slice | `factory doctor` green for the three CLIs; one stub run per adapter records flags used |
| S4 verify + review | Runner runs exit test, trace verify wired in, second-opinion call on a different tier, cost caps, `usage` fields on trace lines, `factory explain` | Fixture run: failing exit test yields gate `fail`, retry, then `blocked` at third failure |
| S5 configs + adopt | `.github/`, `.claude/`, `.codex/` configs; `factory adopt` | Adopt on a temp repo writes adoption file and passes its verify command |
| S6 eval + CI | `evals/golden.json` (10 prompts), `factory eval`, `.github/workflows/verify.yml` | CI green on push; eval report in `runs/` evidence |
| S7 landing | Runner-made worktree commits at L1 | Fixture run ends with one commit per done slice, clean tree |
| S8 delegation | `knowledge/delegation.md` template from `adopt`; candidate outcome wired in checker | Fixture architecture question ends `candidate`, not `done` |

Dependencies: S1 before S2. S2 before S3 and S4. S5, S6, S8 after S3. S7 last.

### Errors and stop conditions

| Case | Result |
| --- | --- |
| No adapter ready | `doctor` exit 1; `run` refuses to start |
| Triage JSON invalid twice | Run `blocked` at intake, trace holds both replies |
| Model in tier list missing on plan | Next fallback; none left means `blocked` naming the model |
| Exit test fails twice | Retry once at one tier up; third failure blocks the slice |
| Block-list item appears (secret, money, protected path, scope growth) | Run ends `blocked` immediately, reason in `RUN.md` |
| Harness lacks a needed capability | Slice `blocked`; doctor output names the missing flag |
| Budget cap reached | Slice stops; report records turns, minutes, measured or unmeasured cost |
| Crash mid-slice | `running` row with no evidence reads as failed on resume (existing rule) |

## Logging and tracing

Three layers, as in `skills/tracing-runs/SKILL.md`, with one change of
authorship: the runner writes the trace. Today a model calls
`scripts/trace.mjs` by hand and can forget, or write after the fact. In the
runner, code emits each line at the event.

| Layer | Location | Committed | Holds |
| --- | --- | --- | --- |
| Trace | `runs/<id>/trace/*.jsonl` | yes | One JSON line per event, format `v:1` |
| Evidence | `runs/<id>/evidence/` | no | Full command output, hashed in the trace line |
| Native transcript | harness session store | no | Full conversation, linked by `session`/`transcript` on the `start` line |

- One file per writer stays: the runner owns `run.jsonl`, each slice owns
  `s<N>.jsonl`. Two processes never share a file.
- The runner emits `start`, `assume`, `command`, `gate`, `retry`, `block`,
  `handoff` and `end` lines. `command` lines come only from commands the
  runner spawns, which includes every exit test.
- Two optional fields join format `v:1`: `usage` (`in`, `out`, `costUsd` per
  adapter call, absent means unmeasured) and `tier`/`route` on start and
  intake lines. `verify` accepts the new fields; old traces stay valid.
- Failure classes stay the six from `skills/tracing-runs/SKILL.md:48`. The
  runner assigns them from facts where possible: exit 127/126/signal and
  network errors are `environment`; a doctor-flagged missing capability is
  `harness-limit`; invalid triage JSON or a missing exit test is `spec`; a
  failed candidate check is `skill-gap`; a failed gate with a working exit
  test is `model-error`. A model may propose a class; the runner stores its
  own.
- Safety in code: summaries are one sentence, at most 200 characters,
  enforced by the runner. The S1 secret scan runs before any line or
  evidence file is written. Prompts are hashed, never stored in the trace.
  Adapter raw output goes to evidence first; the terminal shows the
  redacted summary only.
- Live view: lines land at event time, so `tail -f` works during an
  overnight run. `RUN.md` refreshes at each phase change.
- `factory explain runs/<id>` prints the first `fail`/`blocked` line, the
  lines before it, its failure class and the evidence excerpt.
- Checker v2 requires the `end` line, closing the gap noted at
  `skills/tracing-runs/SKILL.md:57` (`verify` checks format only).
- Cross-run learning: `route`, `tier` and `failure_class` fields feed
  `factory eval`. A composed route with two passes becomes a route-row
  proposal.

## Alternatives

- Trust harness skill discovery — rejected: Codex loads no skill folders and
  senpi nested-reference behaviour is unproven (Q-2, Q-3). Injection removes
  the dependency.
- One mega-skill for `any question` — rejected: one skill per job is the repo
  contract, and composed routes already cover new jobs.
- Runner as a hosted service — rejected: breaks clone-and-run and offline use.
- Python or Go runner — rejected: Node 24 is the repo runtime and every
  existing script is Node ESM.
- Raw-API agent loop in MVP — rejected for MVP: scope. Adapters cover the
  harnesses the owner uses. Phase 2 adds API adapters with a runner tool loop.
- Auto-promote candidate skills — rejected: promotion is a library change and
  needs a reviewed commit, per `authoring-skills`.
- Let a run amend its own gates — rejected: untestable and unsafe.

## Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| A harness changes CLI flags | medium | Adapter owns flags; `doctor` probes `--help` surface; eval runs per release |
| Model IDs in `tiers.json` rot | high | Fallback lists; `doctor` intersects with live models; eval catches drift |
| Triage JSON drifts from contract | medium | Schema check in runner; fixtures in `--check` |
| Parallel slices collide on shared files | medium | Existing overlap check; one worktree per slice; landing merges in slice order |
| Cost cap unmeasurable on a harness | medium | Turns and minutes caps always apply; cost recorded as `unmeasured` |
| Candidate skill quality varies | medium | Promotion needs a passing cold-run check and a reviewed commit |
| `codex` adapter wrong when first installed | medium | `doctor` capability probe; prompt-file fallback stays available |
| Checker v2 breaks old run records | low | Fixtures include all six existing runs in `runs/` |

## Open questions

- Resolved 2026-12-10: decision owner. The repo owner named at `adopt` time
  approves requirements and architecture choices. The runner decides alone
  only reversible choices inside an approved plan at L1. Until a repo names
  an owner in `knowledge/delegation.md`, those classes end `candidate`.
- Resolved 2026-12-10 by default: trace evidence patterns. Known key shapes
  block the run before write. Entropy-based scanning is phase 2.
- Resolved 2026-12-10 by default: eval cost. CI runs stub-only `--check`
  plus fixtures. Real model eval runs on demand locally.
- Resolved 2026-12-10 by default: worktrees live under `runs/<id>/wt/`,
  created by the runner. The harness receives the path.

## Decision log

| # | Decision | Alternatives | Why |
| --- | --- | --- | --- |
| D1 | Runner owns the loop; model proposes, runner verifies | skill-only loop | Evidence must come from code, not claims |
| D2 | Inject skill text; never trust harness discovery | symlinks per harness | Codex and senpi gaps disappear by construction |
| D3 | Adapters: six operations, one per harness | one generic shell-out | Flags, permissions and usage differ per harness |
| D4 | Tiers and job types as JSON data | constants in code | Model and type churn is data churn, not releases |
| D5 | Unknown type or route falls back to `composed` | reject unknown | New questions must not break the runner |
| D6 | Candidate skill inside the run, promotion by reviewed commit | auto-promote, or block | Proof before library entry, no silent self-modification |
| D7 | Gates, levels and block list immutable at run time | adaptive gates | Safety and testability |
| D8 | Answer path gets a light record and checker | answers stay gateless | The common case needs a gate too |
| D9 | Blocked report is a valid end state | fail the checker | A correct `blocked` must not look broken |
| D10 | Budget caps: turns and minutes always, cost where reported | cost only | Usage reporting varies by harness |
| D11 | Reviewer is a different runner call, IDs recorded by runner | model-written names | The current text parse is fabricable |
| D12 | Prompt-file adapter for unknown harnesses | drop support | Manual start beats no path, and `doctor` says so |
| D13 | Landing commits are runner-made at L1 | model commits | One commit convention, clean audit trail |
| D14 | `--check` with stub adapter, no model calls | test only with live models | CI stays free, fast and deterministic |
| D15 | Runner writes the trace at event time | model calls trace CLI by hand | No forgotten or after-the-fact lines |
| D16 | `usage`, `tier`, `route` as optional v1 fields | bump format to v2 | Old traces stay valid; `verify` accepts the additions |
| D17 | Runner assigns failure classes from facts | model proposes class | Exit codes beat judgement; disagreement stays visible |
| D18 | Legacy runs keep old rules, noted not failed | rewrite history | Run records are append-only; v2 applies from 2026-12-10 |

## Acceptance

1. `node scripts/factory.mjs --check` exits 0 with no network and no model call.
2. `node scripts/factory.mjs doctor` exits 0 and lists OpenCode, Claude Code
   and Copilot CLI as `ready`, with model lists intersected with `tiers.json`.
3. One unattended run on each ready harness ends `done` or `blocked` with a
   `REPORT.md` that passes `node scripts/check-run.mjs`.
4. A fixture run with a failing exit test retries twice, escalates one tier,
   then ends `blocked` — never `done`.
5. A new-domain question with no route row completes via a composed route or
   ends `blocked` with a gap ID. It never crashes the runner.
6. A candidate-skill fixture proves its check inside the run and finishes
   `done` without modifying `skills/`.
7. `factory eval` runs the 10 golden prompts on the local harness; the
   report lands in run evidence. CI runs `--check`, the four existing
   checks and the stub eval on every push.
8. `node scripts/check-skills.mjs` and the four-command verify line in
   `knowledge/adoption.md` still pass; `knowledge/adoption.md` `Tiers:` and
   `Runner:` lines name the mapping and `scripts/factory.mjs`.
9. `factory adopt` on a fresh temp repo writes `knowledge/adoption.md` with
   tiers copied from `tiers.json` and a passing baseline verify line.
10. No run in acceptance spends beyond its brief budget; unmeasured cost is
    recorded as `unmeasured`, never as zero.

Docs impact: `AGENTS.md` gains a runner section; `knowledge/MAP.md` gains a
`runner` module page; `knowledge/adoption.md` `Runner:` and `Tiers:` lines
are set; `knowledge/questions.md` Q-1 to Q-4 close with the injection rule;
`knowledge/gaps.md` G-1 (CI pipeline) closes when S6 lands the workflow.
