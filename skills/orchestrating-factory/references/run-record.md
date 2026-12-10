# Run record templates

Three files per run, in `runs/<YYYYMMDD>-<slug>/`. Keep the labels and the column order: the checker reads them.

## BRIEF.md

```markdown
# Brief: <slug>

Goal:        <who gets which outcome, in one sentence>
Type:        feature | bug | docs | changelog | audit | refactor
Deliverable: <file, page, report, or "repo change">
Exit test:   <command, page or observation a second person can check>
Level:       L0 | L1 | L2
Delegation:  none | readers | readers+writers
Tier:        T1 cheap | T2 standard | T3 deep
Budget:      <tool calls or minutes, and the cap on retries>
Constraints: <hard limits, or "none">

## Source

<links, tickets, commits or documents the job needs; "none">
```

## RUN.md

```markdown
# Run <YYYYMMDD>-<slug>

Phase:   <phase>
Started: <YYYY-MM-DD HH:MM>
Level:   <L0 | L1 | L2>

## Slices

| # | Group | Role | Slice | Files | Check | Status | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | G1 | writer | <name> | <path, path> | <command or observation> | pending | - |

Role: `writer` edits files; `reader` explores, reviews or audits and edits nothing.
Status: `pending`, `running`, `done`, `failed`, `blocked`, `skipped`.
A `done` row has evidence. A `failed` or `blocked` row puts the reason in Evidence.
List every path a writer may touch, including a manifest or lockfile.

## Gates

| Gate | Result | Evidence |
| --- | --- | --- |
| plan | pending | - |
| protection | pending | - |
| evidence | pending | - |
| second-opinion | pending | - |
| report | pending | - |

Result: `pass`, `fail` or `pending`. A pass carries evidence.
`second-opinion` evidence reads: `author: <id>, reviewer: <id>, verdict: ship|ship with notes|block`.
From 2026-12-10, the `evidence` gate pass carries a stored exit result:
`<command> -> exit:<n> evidence/<file>` (checker v2 enforces this).
A `blocked`/`failed` report is a valid end state: gates may be `fail` or
`pending` when the report outcome on the Slices line is not `done`.

## Decisions and assumptions

- <decision> | because <reason> | reversible: yes|no

## Blocked

- <slice> | reason | what would unblock

## Retries

- <gate or slice> | attempt <n> | result

## Cost

- agents started: <n>
- retries: <n>
```

## REPORT.md

```markdown
# Report: <YYYYMMDD>-<slug>

Goal:
Type:
Level:
Phase reached:
Slices:       <done>/<total> -> done | failed | blocked
Evidence:     <command -> result>
Assumptions:  <decisions taken without a person>
Blocked:      <slice -> reason -> what would unblock>
Shipped:      <what changed and where>
Cost:         <agents started, retries>
Gaps:         <G-ids opened, proven, written or served> | none
Curated:      <journal lines folded, pages touched>
Not verified: <what remains unproved>
```
