---
name: orchestrating-factory
description: Is the first skill for every request in a factory repository. Triages the request, sizes it, and runs a job through plan, build, verify and review with tier subagents chosen per slice, one writer per path, and evidence the orchestrator ran itself. Use when any request arrives in a factory repository, when a job has two or more slices, or when work must run to the end without a person.
---

# Orchestrating the factory

The harness runs the loop. There is no runner script. You use the tools your
harness has: subagents, a shell, file edits and git. Where a name below differs,
use the nearest equivalent in your harness.

```text
triage -> [scope] -> [plan] -> build -> verify -> review -> report
```

Every request starts here. Triage first with
[triaging-requests](../triaging-requests/SKILL.md), then size the work:

| Size | Do |
| --- | --- |
| the request names a skill | follow that skill |
| a question | answer with evidence; no run, no plan, no subagent unless the read is long |
| one slice | do it, run the exit test, report; no `runs/` folder |
| two or more slices, or unattended | the full checklist below |

Every size ends with the result envelope (see [Report](#report)).

Track this checklist:

```text
- [ ] 1. Mode chosen: assisted or unattended
- [ ] 2. Chain, tier and exit test known (from triage)
- [ ] 3. Slices have disjoint writer paths
- [ ] 4. Exit test run by you, with its exit code
- [ ] 5. Four-lens review on T1 agents, when the chain has code review
- [ ] 6. Goal and every slice tracked, updated and closed or blocked
- [ ] 7. Outcome reported; new route or gap recorded
```

## Modes

| Mode | When | Record |
| --- | --- | --- |
| assisted | default; a person reads the reply | none. The reply holds chain, tier, exit test, result |
| unattended | the request says run to the end, overnight or unattended | one file: `runs/<YYYYMMDD>-<slug>/RUN.md` |

Assisted mode does not write a `runs/` folder. A one-line change needs no brief,
no plan and no review subagent. Unattended mode writes one file from
[the run record](references/run-record.md). Create and update it with
`node <factory>/scripts/run-record.mjs new|slice|status|log|report|check`
rather than editing by hand; keep it short and true.

## Goal tracking

Durable objectives live in the goal store, scoped to the project folder, so a
new session, agent or model resumes the same deliverable. Use `goal_add`,
`goal_list`, `goal_update`, `goal_done` and `goal_remove` on the
factory-knowledge MCP server, or `node <factory>/scripts/goal.mjs` (`add`,
`list`, `update`, `block`, `reopen`, `done`, `remove`, `clear`).

- At the start, list open goals and continue an existing goal before creating a
  near duplicate.
- Record one goal per deliverable with its objective, exit test and next step.
  Keep them current as work moves; a todo is one step inside a goal.
- Mark it `blocked` with a note when stopped. Mark it `completed` only after its
  exit test is verified.
- Goals are scoped to the project folder. Do not change another project's goals
  unless the request names it.
- Use `node <factory>/scripts/status.mjs` (or the `status` MCP tool) for one
  compact view of open goals and todos, memory digest state, recent context,
  stale knowledge and install health.

## Todo tracking

Open work lives in the harness todo store, so a new session, agent or model
resumes the same list. Use `todo_add`, `todo_list`, `todo_update` and
`todo_remove` on the factory-knowledge MCP server, or
`node <factory>/scripts/todo.mjs` (`add`, `list`, `update`, `start`, `done`,
`block`, `remove`, `clear`).

- At the start, list open todos for the project folder and continue an existing
  todo before creating a near duplicate.
- Create one todo per slice or step of the plan. A one-step answer needs none;
  link it to the goal in its note when it helps.
- Set it `in_progress` before starting, `blocked` with a note when stopped, and
  `completed` only after its exit test passes.
- Todos are scoped to the project folder. Do not change another project's
  todos unless the request names it.

## Model selection

This is the main control on cost and quality. The tier is a role. The harness
maps the role to a model.

| Tier | Role | Effort | Agent |
| --- | --- | --- | --- |
| T1 cheap | read, search, record, run a named check, review one lens | low | `factory-t1` |
| T2 standard | implement, diagnose, review, write a document | medium | `factory-t2` |
| T3 deep | design, audit, panel, trade-off decision | high | `factory-t3` |

- Take the tier from the route table row. Do not raise it without a reason.
- The model IDs live only in `scripts/tiers.json`. `node scripts/agents.mjs write`
  turns them into the `factory-t1/t2/t3` agent files for Copilot and VS Code
  (`.github/agents/`), Claude Code (`.claude/agents/`) and OpenCode
  (`.opencode/agents/`). Codex has no agent folder: start the slice with the
  model ID from `tiers.json`, or the `t1/t2/t3` profile in `.codex/config.toml`.
- Do not override the model of a tier agent in a call. Change `tiers.json` and
  regenerate instead, so every harness agrees.
- Escalate one tier after a failed check. Two escalations are the maximum. A
  third failure ends the slice as `blocked`.

## Subagents

Use a subagent when it buys something. Do not use one by default.

| Situation | Subagent |
| --- | --- |
| a question or a one-file change | none; do it yourself |
| two or more independent slices | one tier agent per slice, started in the same step |
| a long read that would flood your context | one T1 reader |
| the chain ends in code review | four T1 reviewers in the same step: simplify, performance, security, quality; you are the lead, per [reviewing-code](../reviewing-code/SKILL.md) |
| the chain ends in document review | a fresh reviewer on another model; see [verifying-claims](../verifying-claims/SKILL.md) |
| the harness has no subagent tool | none; do the slices in order and mark the review `self-review` |

The orchestrator does not accept a subagent's claim of success. Run the exit
test yourself and read its exit code.

## Parallel slices

- Give each slice a group. Slices in one group run at once; groups run in order.
- Within a group, writer paths are disjoint. A directory covers its subtree. A
  manifest or lockfile belongs to one slice only.
- Run verify once per group, after the last writer. Review starts after verify.
- A failed writer does not cancel its group. The failed slice retries alone.
- The orchestrator is the only writer of `RUN.md`. A subagent returns its
  Output block; you append it.

## Levels

| Level | Allowed without a person |
| --- | --- |
| L0 | read, explore, audit, review, report |
| L1 | L0 plus edits, tests and local commits; never push, deploy, merge or publish |
| L2 | L1 plus the outward acts the request names |

The default is L1. Proceed on a recorded assumption for naming, file placement,
format inside a named standard, and approach inside the plan. Stop and report
`blocked` on scope growth, a protected path, a secret, money, an act above the
level, or a third failed check. Check a command or file write before running it
with `node <factory>/scripts/guard.mjs [--project DIR] [--level L0|L1|L2] -- <command>`
or `--path FILE`; exit 2 means blocked. It enforces the level, `Protected:` paths
from `knowledge/adoption.md` and secret-looking arguments.

## Done means

1. The exit test ran, and you saw exit 0. Quote the command and the exit code.
2. `git status` and `git diff --stat` show only the paths the slices owned.
3. When the chain has code review, all four lenses reported and the verdict is
   `ship` or `ship with notes`. A `block` verdict or a missing lens means not
   done.
4. One docs-impact line: the documents you updated, or `none` and why.
5. Anything you did not run is listed as `Not verified`.
6. Every todo for this job is `completed` or `blocked`; no work is left
   `pending` or `in_progress`.
7. The reply ends with the result envelope, and
   `node <factory>/scripts/check-report.mjs` passes on it.
8. When the change touches an installed harness,
   `node <factory>/scripts/harness-smoke.mjs --harness <name>` passes for that
   harness; put the report path in Evidence.
9. In unattended mode, `node <factory>/scripts/run-record.mjs check <run>`
   passes and `RUN.md` agrees with the reply.

A decision that needs an owner (requirements, architecture, prototype pick)
ends `candidate`, never `done`. See `knowledge/delegation.md`.

## Learn once

The route table stops the factory from inventing a new approach for each
request. After the job:

- A composed chain that worked: when it changes the canonical factory, open
  a candidate per [improving-factory](../improving-factory/SKILL.md) and add it
  as a row in the [route table](../triaging-requests/references/route-table.md)
  only after an authorized application step. A row that failed its check twice
  is fixed the same way: open an isolated candidate when the route table is the
  target. For any measured, repeatable improvement, do not experiment in the
  canonical tree or promote a candidate from one passing run.
- A missing capability: one line in `knowledge/gaps.md`.
- A fact about the repo that the next session needs: one line in
  `knowledge/journal.md`.
- Measured outcome evidence: import results with `scripts/evidence.mjs` and
  cite `rollup` or `advice`; unknown cost/tokens stay `null`, and advice never
  changes routes or config. Use `scripts/context-index.mjs` for cited lookup,
  packs and impact queries when the repo is too large to read by hand.

## Report

End with this block, in the reply and, in unattended mode, in `RUN.md`. It is
the result envelope; the schema is `scripts/report-schema.json` and the rules
are in [result-envelope.md](references/result-envelope.md).

```text
Outcome:       done | blocked | candidate
Chain:         <skill> -> <skill>
Tiers used:    <slice: tier/agent, retries>
Evidence:      <command -> exit code>
Changed:       <paths>
Docs impact:   <paths | none, because ...>
Assumed:       <decisions taken without a person>
Blocked:       <item -> what would unblock> | none
Not verified:  <what did not run>
Learned:       <route row, gap or journal line> | none
```

Validate the block before you ship it:
`node <factory>/scripts/check-report.mjs <file>`, or pipe the block on stdin.
`done` needs `-> exit 0` in Evidence; `blocked` needs a Blocked item other
than `none`.

## Related

- [triaging-requests](../triaging-requests/SKILL.md) picks the chain, the tier and the exit test.
- [scoping-tasks](../scoping-tasks/SKILL.md) and [planning-work](../planning-work/SKILL.md) supply scope and slices.
- [implementing-changes](../implementing-changes/SKILL.md) runs a build slice.
- [diagnosing-failures](../diagnosing-failures/SKILL.md) runs a bug slice.
- [verifying-changes](../verifying-changes/SKILL.md), [verifying-ui](../verifying-ui/SKILL.md) and [verifying-claims](../verifying-claims/SKILL.md) supply the evidence.
- [reviewing-code](../reviewing-code/SKILL.md) is the second opinion: four T1 lenses and one verdict.
- [auditing-code](../auditing-code/SKILL.md) is the audit station.
- [writing-docs](../writing-docs/SKILL.md) runs a document slice.
- [landing-changes](../landing-changes/SKILL.md) turns finished slices into one branch.
- [ingesting-documents](../ingesting-documents/SKILL.md), [deriving-requirements](../deriving-requirements/SKILL.md), [facilitating-panels](../facilitating-panels/SKILL.md), [prototyping-ideas](../prototyping-ideas/SKILL.md) and [designing-architecture](../designing-architecture/SKILL.md) run the discovery work that needs an owner.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) keeps the pages the next session reads.
- [handing-off-work](../handing-off-work/SKILL.md) writes the handoff when the session ends or pauses.
- [authoring-skills](../authoring-skills/SKILL.md) turns a repeated gap into a skill.
- [improving-factory](../improving-factory/SKILL.md) turns repeated measured failures into isolated, reviewed candidates.
