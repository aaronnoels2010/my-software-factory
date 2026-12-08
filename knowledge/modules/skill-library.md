# skill-library

Purpose:      Holds one folder per job under `skills/`, each with a SKILL.md that any harness can load.
Entry points: `skills/README.md:1` -> the contract; `AGENTS.md:1` -> the index Codex reads
Depends on:   validator
Depended on by: harness-linking

## Invariants

| Invariant | Guarded by |
| --- | --- |
| One folder is one job, and its name equals the `name` field | `scripts/check-skills.mjs` |
| Frontmatter holds only `name` and `description` | `scripts/check-skills.mjs` |
| A description says what the skill does, then `Use when`, in the third person | `scripts/check-skills.mjs` |
| Every relative `.md` link resolves | `scripts/check-skills.mjs` |
| `AGENTS.md` lists exactly the skills that exist | manual, no check |

## Gotchas

- The index table and the folder list drift silently. Nothing validates `AGENTS.md`. When adding a skill, add the row in the same turn.
- Two skills whose descriptions route the same request are not detected by anything. Read the neighbouring descriptions before you add one, and merge them when they collide.
- A skill that names a skill which does not exist fails the link check, so cross-references ship in the same change as their target.
- `_template` is skipped by both scripts because the folder starts with `_`.

Basis: skills/README.md@22ab7aaa1134, AGENTS.md@661855a1067c
