---
name: orchestrating-factory
description: Runs a scoped job through intake, plan, build, verify, review and report phases, with parallel slices under one writer per path and gates that must pass before the next phase. Use when a plan must run to completion without a person in the loop, when several agents write at the same time, or when a gate must decide who merges.
---

# Orchestrating the factory

You own the loop. One brief starts one run. The run ends as `done` or `blocked`; it does not wait for a person.

```text
adopt -> intake -> scope -> [discover] -> plan -> [explore] -> build (groups: code or docs)
      -> verify -> review -> report -> curate
```

Track this checklist:

```text
- [ ] 1. Adoption block exists
- [ ] 2. Brief written; type, level and delegation known
- [ ] 3. Scope has an exit test; plan groups are disjoint
- [ ] 4. Evidence and second opinion recorded
- [ ] 5. Report written
- [ ] 6. Knowledge base curated
```

## Start a run

**Runner first.** Read `Runner:` in `knowledge/adoption.md`. When it names
`scripts/factory.mjs`, or `node <factory>/scripts/factory.mjs doctor` passes
(see [running-the-factory](../running-the-factory/SKILL.md) for resolving
`<factory>`), delegate execution to that skill and do not hand-run the steps
below. Your job becomes the review duties: read `REPORT.md`, re-run
`factory check-run runs/<id>`, and report the checked outcome. The steps below are
the manual fallback for a repo or harness with no runner.

1. Create `runs/<YYYYMMDD>-<slug>/` at the repo root. Keep it local while the run is open. Commit `BRIEF.md`, `RUN.md`, `REPORT.md` and `trace/*.jsonl` with the change they prove, so a reviewer can audit the evidence. Never commit scratch output or `evidence/`.
2. Write `BRIEF.md` from the request: goal, type, deliverable, exit test, level, delegation, constraints.
3. Run `adopt` when `knowledge/adoption.md` is missing. Start the trace with [tracing-runs](../tracing-runs/SKILL.md): one `start` line in `trace/run.jsonl`, then one line for each assumption, gate, retry and block.
4. Read the type in the table. If it is missing, infer it, record the assumption, and continue.

Templates: [run record](references/run-record.md).

### Job types

| Type | Work phases | Evidence means |
| --- | --- | --- |
| feature | plan, build, verify, review | exit test, suite, build and one docs-impact line |
| bug | plan, build, verify, review | cause at path:line, failing test red, then green |
| docs | write, claims | claims pass; links and commands run |
| changelog | derive, claims | every entry maps to a commit or a run id |
| audit | audit, triage, fix, re-audit | ranked findings, triage record, re-audit, report reviewed |
| refactor | plan, build, verify, review | behavior unchanged, suite passes, docs impact |

A type selects which work phases run. `report` and `curate` always run. `discover` (panel, prototype, architecture) runs only when the brief names an open question; it needs a decision owner, so the loop does not start it alone. The `build` station makes the deliverable: code for a feature or a bug fix, a document for `docs` and `changelog` (the table calls these `write` and `derive`), findings and fixes for `audit`.

### Levels

| Level | Allowed without a person |
| --- | --- |
| L0 | read, explore, audit, review, report; writes only inside `runs/` |
| L1 | L0 plus edits, tests, local commits and curation; never push, deploy, merge or publish |
| L2 | L1 plus the outward acts the brief names |

Proceed on a recorded assumption: naming, file placement, approach inside the approved plan, standard document structure. Block and end the run on scope growth, a protected path, secrets or auth, money, an act above the level, or three gate failures. Write the reason in `RUN.md` and `REPORT.md`.

Requirements and document structures that need an owner stay `candidate`. Never report them as approved.

## Gates

1. No plan without an exit test.
2. No build without one writer per path in a group.
3. No done without evidence. A claim of success is not evidence.
4. No done after a `block` verdict. The reviewer is never the author.
5. No scope growth mid-run. A slice that needs more stops the run as blocked.
6. No report, no run.
7. No run ends with an uncurated journal.
8. No second orchestrator. When the repo already has a runner, its planner, budgets and gates win: call that runner, fill only the stations it lacks, and never plan the same work twice.

After a change that alters behavior, record one docs-impact line: the documents you updated, or `none` and why. Evidence without that line is incomplete.

The run record carries five gate rows: `plan`, `protection`, `evidence`, `second-opinion`, `report`. The run is done only when all five pass. `curate` has no row of its own; the `report` row carries it, and that row's evidence names the journal lines added. For a prose deliverable, `evidence` is [verifying-claims](../verifying-claims/SKILL.md) and `second-opinion` is its verdict.

Before the report, run `factory trace verify runs/<id>`, then the checker where adoption installed one:

```bash
factory check-run runs/<id>
```

`factory` is the launcher in `<factory>/bin`; see [running-the-factory](../running-the-factory/SKILL.md) for resolving `<factory>`. Without it on `PATH`, use `node <factory>/scripts/<name>.mjs`.

It checks presence, not truth. A red result blocks the report.

## Parallel slices

- Give each slice a `group`. Slices in one group run at once; groups run in order.
- Within a group, writer paths are pairwise disjoint. A directory covers its subtree. A manifest or lockfile belongs to one slice only.
- One verify run per group, after the last writer. Review starts after verify. A reader may run beside a writer only when it does not review a changed path.
- A failed writer does not cancel its group. Members finish; the failed slice retries alone; the group verify runs again.
- Retry a gate twice. On the third failure, mark the slice blocked and report it.
- The orchestrator is the only writer of `RUN.md` and `trace/run.jsonl`. A subagent returns its Output block with its slice id; the orchestrator appends it. A subagent writes its own `trace/s<N>.jsonl`, so no two agents share a trace file.

## Run record

Append lines; change only a slice row's status and evidence. Never rewrite history. A `running` row with no evidence after a crash is read as failed.

Resume by reading the brief and the record, then continuing at the first row that is not done.

## Report

`REPORT.md` holds the outcome. Keep it in `runs/<id>/` and reproduce it in the final message.

## Related

- [ingesting-documents](../ingesting-documents/SKILL.md) extracts source content and records its limits.
- [deriving-requirements](../deriving-requirements/SKILL.md) produces traceable candidate requirements.
- [facilitating-panels](../facilitating-panels/SKILL.md) challenges an idea with relevant perspectives.
- [prototyping-ideas](../prototyping-ideas/SKILL.md) tests uncertain assumptions.
- [designing-architecture](../designing-architecture/SKILL.md) evaluates and records design choices.
- [scoping-tasks](../scoping-tasks/SKILL.md) and [planning-work](../planning-work/SKILL.md) supply the first two phases.
- [triaging-requests](../triaging-requests/SKILL.md) writes the brief this loop consumes, with its tier and budget.
- [diagnosing-failures](../diagnosing-failures/SKILL.md) runs the bug station and produces the cause.
- [implementing-changes](../implementing-changes/SKILL.md) runs the build phase.
- [verifying-changes](../verifying-changes/SKILL.md) and [reviewing-code](../reviewing-code/SKILL.md) are the gates.
- [verifying-ui](../verifying-ui/SKILL.md) supplies the evidence for a slice whose exit test is a page.
- [landing-changes](../landing-changes/SKILL.md) turns finished slices into one branch and one pull request.
- [writing-docs](../writing-docs/SKILL.md) runs the write station and derives a changelog from history.
- [auditing-code](../auditing-code/SKILL.md) is the audit station, with triage and re-audit, plus the scheduled whole-repo pass.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) runs the final curate phase.
- [running-the-factory](../running-the-factory/SKILL.md) executes this loop through `scripts/factory.mjs` when a runner is present.
- [tracing-runs](../tracing-runs/SKILL.md) records the history of the run, so a failure can be traced in any harness.
- [authoring-skills](../authoring-skills/SKILL.md) writes the skill when a gap's procedure passed its check, or when the same wall is hit twice.
