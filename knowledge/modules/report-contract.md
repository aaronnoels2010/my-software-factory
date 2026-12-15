# report-contract

Purpose:      Defines one result envelope that every factory reply ends with, and checks an envelope before the reply ships.
Entry points: `scripts/report-schema.json:1` -> the ten fields, allowed Outcome values and the done/blocked rules. `scripts/check-report.mjs:1` -> the checker; flags `--check` (self-test), optional file argument (stdin when absent). `skills/orchestrating-factory/references/result-envelope.md:1` -> the template and rules the skills point at.
Depends on:   skill-library
Depended on by: nothing

## Invariants

| Invariant | Guarded by |
| --- | --- |
| All ten fields are present and not empty | `scripts/check-report.mjs` |
| Outcome is done, blocked, candidate or answered | `scripts/check-report.mjs` |
| Chain names skills that exist under `skills/`, and Tiers used names T1, T2 or T3 | `scripts/check-report.mjs` |
| Outcome done needs `-> exit 0` in Evidence; Outcome blocked needs Blocked other than `none` | `scripts/check-report.mjs` |
| The template document carries one line per schema field | `scripts/check-report.mjs --check` |
| A duplicate field fails, so a file holding two envelopes fails | `scripts/check-report.mjs` |

## Gotchas

- The checker ignores other lines in the file, so it accepts a reply, a `RUN.md` or a pasted block.
- Skill names in Chain resolve against `<factory>/skills`. `FACTORY_ROOT` overrides the script's parent folder.
- The schema is a plain JSON definition, not JSON Schema.

Basis: scripts/report-schema.json@3eb0f11441ba, scripts/check-report.mjs@8e6866e89852, skills/orchestrating-factory/references/result-envelope.md@9e08eb0ca6de
