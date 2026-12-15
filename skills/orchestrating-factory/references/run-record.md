# Run record

Unattended mode writes one file: `runs/<YYYYMMDD>-<slug>/RUN.md`. Assisted mode
writes none. Append; change only a slice row's status and evidence. Resume by
reading the file and continuing at the first row that is not done.

```markdown
# Run <YYYYMMDD>-<slug>

Goal:        <who gets which outcome, in one sentence>
Chain:       <skill> -> <skill>
Exit test:   `<command>` | <page or observation>
Level:       L0 | L1 | L2
Tier:        T1 | T2 | T3
Budget:      <agents or minutes, and the retry cap>
Constraints: <hard limits, protected paths, or "none">

## Slices

| # | Group | Agent | Slice | Files | Check | Status | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | G1 | factory-t2 | <name> | <path, path> | `<command>` | pending | - |

Status: `pending`, `running`, `done`, `failed`, `blocked`.
A `done` row has evidence: `<command> -> exit <n>`.
A `running` row with no evidence after a crash is read as failed.

## Log

- <time> assume | <decision> | reversible: yes|no
- <time> retry | <slice> | attempt <n> on <agent> | <result>
- <time> block | <reason> | <what would unblock>
- <time> review | reviewer <agent/model> | verdict ship|ship with notes|block

## Report

<the result envelope from [result-envelope.md](result-envelope.md); it passes `scripts/check-report.mjs`>
```
