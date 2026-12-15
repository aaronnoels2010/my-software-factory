# validator

Purpose:      Rejects a skill that would fail in another harness, before it is linked.
Entry points: `scripts/check-skills.mjs:1` -> reads every `skills/*/SKILL.md`, prints problems, exits 1
Depends on:   skill-library
Depended on by: skill-library

## Invariants

| Invariant | Guarded by |
| --- | --- |
| Name matches `^[a-z0-9]+(-[a-z0-9]+)*$`, at most 64 chars, equals the folder | `.mjs` name checks |
| Description is under 1024 chars, has no XML tag, is not first person, contains `Use when` | `.mjs` description checks |
| No frontmatter key other than `name` and `description` | `.mjs` key filter |
| Body under 500 lines, no Windows path, every relative `.md` link exists | `.mjs` body and link checks |
| Every skill has a `## Related` section with at least one relative `.md` link | `.mjs` Related link check |
| Every skill appears in `skills/README.md`, `AGENTS.md` and `route-table.md` (unique there), with no unknown entries | `.mjs` catalogue check |
| `AGENTS.md` lists exactly the skills that exist, in both directions | `.mjs` index check |

## Gotchas

- It reads only the first line of the description. A long description folded over several lines will fail the `Use when` check even if the phrase is present further down.
- It skips folders starting with `.` as well as `_`.
- The index check matches the link form `](skills/<name>/SKILL.md)`. A row written as a bare path or a wiki link is not seen, so the skill reports as unindexed.
- The catalogue check requires `skills/README.md` to list each skill once and `AGENTS.md` plus `route-table.md` to mention each by name; a stale row fails.

Basis: scripts/check-skills.mjs@23cfe80598fa
