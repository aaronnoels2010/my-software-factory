# run-record

Purpose: creates, updates and checks the unattended run record
`runs/<YYYYMMDD>-<slug>/RUN.md` from the template in
`skills/orchestrating-factory/references/run-record.md`.

Entry points:

- `scripts/run-record.mjs:1` commands: `new <slug> --goal --chain --exit-test`,
  `slice <run> --name`, `status <run> <#> <status> [--evidence TEXT]`,
  `log <run> TEXT`, `report <run> --from FILE`, `check <run>`, `--check`.
- `skills/orchestrating-factory/SKILL.md:1` requires the record for unattended
  mode and `run-record.mjs check <run>` before reporting done.

Invariants:

- A new record carries Goal, Chain, Exit test, Level (default L1), Tier (default
  T2), Budget and Constraints; the chain skills must exist in `skills/`.
- Slice rows carry status `pending`, `running`, `done`, `failed` or `blocked`;
  a `done` row needs evidence matching `<command> -> exit 0`.
- `report` validates the envelope with `check-report.mjs` before writing it to
  `## Report`; `check` validates header, chain, slice evidence and report.
- Writing to an existing run id requires `--force`.

Guard: `node scripts/run-record.mjs --check` runs new, slice, status, log,
report, check and invalid-input fixtures.

Gotchas:

- `--check` is the global self-test only when it is the first argument; after
  `new`, `slice`, or `status`, it is a flag whose value is a command.
- The report `Chain:` line duplicates the header Chain; the checker validates
  the `## Report` section separately.

Basis: scripts/run-record.mjs@5acca5abe31b, skills/orchestrating-factory/SKILL.md@803ad8a0cb87
