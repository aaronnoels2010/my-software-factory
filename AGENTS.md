# an-software-factory

A shared skill library. One skill per job. Each skill is plain Markdown with
minimal frontmatter, so Claude Code, omo/senpi and Codex read the same file.

## Skills

Read a skill file before you do that job. Do not guess its steps.

| Skill | Use when |
| --- | --- |
| [adopting-repos](skills/adopting-repos/SKILL.md) | The factory meets a new repository, or one with its own tooling. |
| [scoping-tasks](skills/scoping-tasks/SKILL.md) | A request is vague, large, or has no clear end state. |
| [ingesting-documents](skills/ingesting-documents/SKILL.md) | Source documents need extraction and precise references. |
| [deriving-requirements](skills/deriving-requirements/SKILL.md) | Source evidence must become reviewable requirements. |
| [facilitating-panels](skills/facilitating-panels/SKILL.md) | An idea needs challenge from different perspectives. |
| [prototyping-ideas](skills/prototyping-ideas/SKILL.md) | An uncertain idea needs a bounded experiment. |
| [designing-architecture](skills/designing-architecture/SKILL.md) | An application needs architecture choices and trade-offs. |
| [maintaining-workspace-knowledge](skills/maintaining-workspace-knowledge/SKILL.md) | A workspace must be remembered, or the knowledge base is stale. |
| [planning-work](skills/planning-work/SKILL.md) | A job splits into parts that can run in parallel. |
| [exploring-codebase](skills/exploring-codebase/SKILL.md) | You must find where behavior lives before you plan. |
| [implementing-changes](skills/implementing-changes/SKILL.md) | A slice is ready and needs code. |
| [verifying-changes](skills/verifying-changes/SKILL.md) | After a code change, before you call it done. |
| [verifying-claims](skills/verifying-claims/SKILL.md) | A document must be proved against its sources before it ships. |
| [reviewing-code](skills/reviewing-code/SKILL.md) | A diff is ready to merge and needs a second pair of eyes. |
| [writing-docs](skills/writing-docs/SKILL.md) | A change needs a document, or a document drifted from the code. |
| [auditing-code](skills/auditing-code/SKILL.md) | The whole repo needs a risk pass, or a release is near. |
| [authoring-skills](skills/authoring-skills/SKILL.md) | The same problem or manual procedure keeps returning and needs a skill. |
| [orchestrating-factory](skills/orchestrating-factory/SKILL.md) | Several slices must run through the loop without you. |

Add a row here when you add a skill. The index and the folder list must agree.

## Rules for this repo

- One skill is one folder under `skills/`, with a `SKILL.md` inside.
- Frontmatter holds only `name` and `description`. No other keys: they do not
  travel between harnesses.
- Name is gerund form in lowercase kebab-case and matches the folder name.
- `description` is third person, says what the skill does, then names the trigger
  with "Use when". It is the router, so write it for selection.
- The body is plain Markdown and names no tool that only one harness has.
- Cross-references use `## Related` with relative links to other skills.
- Every skill that emits a document names its standard and version. Copy the
  skeleton from `skills/writing-docs/references/templates.md`; do not invent a
  structure.
- Run `node scripts/check-skills.mjs` before you commit. It must pass.
- Folders that start with `_` are templates and are never linked.

## Workspace knowledge

This repo remembers itself in `knowledge/`. Read it before you re-derive anything.

1. Open `knowledge/MAP.md`. It is short and lists every module, its entry
   point and its page.
2. Open the one page you need, not the code, when the page answers the question.
3. Check the `Basis:` line at the end of the page. A hash that no longer matches
   means the page is stale: read the code and correct the page.
4. Cite `path:line`. Your own conclusion goes in `knowledge/journal.md`, one
   line, never directly into a page. One curator folds the journal into pages
   after the other agents stop.

A question asked twice becomes `knowledge/flows/<behavior>.md`. The first ask
only goes into `knowledge/questions.md`.

## Harness setup

Claude Code and omo read symlinked copies of every skill:

```bash
scripts/link-skills.sh          # create links in ~/.claude/skills and ~/.agents/skills
scripts/link-skills.sh --unlink # remove links that point into this repo
```

Codex does not load skill folders. It reads this file. A Codex session in this
repo sees the table above and opens the skill file it needs.

Do not edit a skill inside a harness folder. Edit it here; the symlink carries
the change everywhere.
