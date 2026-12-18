# skill-library

Purpose:      Holds one folder per job under `skills/`, each with a SKILL.md that any harness can load; general work and specialised work are grouped in `skills/README.md`.
Entry points: `skills/README.md:1` -> the contract; `AGENTS.md:1` -> the index Codex reads, with `## Start here` naming `orchestrating-factory` as the door for every request, which triages with `triaging-requests`
Depends on:   validator
Depended on by: harness-linking

## Invariants

| Invariant | Guarded by |
| --- | --- |
| One folder is one job, and its name equals the `name` field | `scripts/check-skills.mjs` |
| Frontmatter holds only `name` and `description` | `scripts/check-skills.mjs` |
| A description says what the skill does, then `Use when`, in the third person | `scripts/check-skills.mjs` |
| Every relative `.md` link resolves | `scripts/check-skills.mjs` |
| Every skill is listed in `skills/README.md`, `AGENTS.md` and the route table, with no unknown entries | `scripts/check-skills.mjs` |

## Gotchas

- The index table and the folder list drift. `scripts/check-skills.mjs` fails
  when a row is missing, or names a folder that does not exist. Add the row in
  the same turn.
- Two skills whose descriptions route the same request are not detected by anything. Read the neighbouring descriptions before you add one, and merge them when they collide.
- A skill that names a skill which does not exist fails the link check, so cross-references ship in the same change as their target.
- `_template` is skipped by both scripts because the folder starts with `_`.

Basis: skills/README.md@3bae3c912a25, AGENTS.md@cd1889f96f8d
