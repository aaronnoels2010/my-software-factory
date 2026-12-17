# Run record

Unattended mode writes one file: `runs/<YYYYMMDD>-<slug>/RUN.md`. Assisted mode
writes none. Append; change only a slice row's status and evidence. Resume by
reading the file and continuing at the first row that is not done.

Use `node <factory>/scripts/run-record.mjs` to create and update the file:

```bash
node <factory>/scripts/run-record.mjs new <slug> --goal TEXT --chain "a -> b" --exit-test TEXT
node <factory>/scripts/run-record.mjs slice <run> --name NAME --group G1 --agent factory-t2 --files PATHS --check CMD
node <factory>/scripts/run-record.mjs status <run> <#> done --evidence "<command> -> exit 0"
node <factory>/scripts/run-record.mjs log <run> "assume | ... | reversible: yes"
node <factory>/scripts/run-record.mjs report <run> --from envelope.txt
node <factory>/scripts/run-record.mjs check <run>
```

`check` validates the header, every skill in the chain, slice rows (`done`
needs `<command> -> exit 0`) and the report envelope.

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

For an improvement run, keep the outcome suite, baseline and candidate IDs,
canonical status checks, score/cost delta and regression results in the log.
Record apply, adoption and rollback as separate decisions with their own
authorization and evidence; a `done` generation slice does not approve them.

## Log

- <time> assume | <decision> | reversible: yes|no
- <time> retry | <slice> | attempt <n> on <agent> | <result>
- <time> block | <reason> | <what would unblock>
- <time> review | lenses simplify, performance, security, quality on <agent/model> | verdict ship|ship with notes|block

## Report

<the result envelope from [result-envelope.md](result-envelope.md); it passes `scripts/check-report.mjs` and `run-record.mjs check`>
```
