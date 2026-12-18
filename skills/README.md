# Skills

One skill per job. Every skill is plain Markdown with minimal frontmatter, so
Claude Code, omo/senpi and Codex read the same file.

The rules below follow the Claude skill authoring guide:
https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices

## Layout

```text
knowledge/     workspace memory, see the section below
scripts/       check-skills.mjs, check-report.mjs, report-schema.json, skill-eval.mjs, improve-factory.mjs, evidence.mjs, context-index.mjs, agents.mjs, tiers.json, install.mjs, doctor.mjs, memory-prime.mjs, status.mjs, harness-smoke.mjs, handoff.mjs, adopt-repo.mjs, guard.mjs, run-record.mjs, link-skills.sh, knowledge-mcp.mjs, workspace-store.mjs, memory.mjs, context.mjs, todo.mjs, goal.mjs, repo-map-scan.mjs
skills/        one folder per skill
```

## Catalogue

**General work** — usable in any project:

| Skill | Job |
| --- | --- |
| [analyzing-data](analyzing-data/SKILL.md) | Turn a dataset into a verified answer, summary or chart |
| [writing-communication](writing-communication/SKILL.md) | Write or rewrite emails, updates, announcements and summaries |
| [running-meetings](running-meetings/SKILL.md) | Prepare agendas and record decisions and action items |
| [managing-projects](managing-projects/SKILL.md) | Track goals, milestones, risks and next actions |
| [handing-off-work](handing-off-work/SKILL.md) | Write a session handoff for the next agent or computer |
| [writing-docs](writing-docs/SKILL.md) | Write documents against a named standard |
| [verifying-claims](verifying-claims/SKILL.md) | Prove prose against its sources |
| [researching-sources](researching-sources/SKILL.md) | Answer from outside libraries, versions or standards |
| [ingesting-documents](ingesting-documents/SKILL.md) | Extract readable content from PDF, Word, Excel, PowerPoint |
| [deriving-requirements](deriving-requirements/SKILL.md) | Turn evidence into traceable requirements |
| [scoping-tasks](scoping-tasks/SKILL.md) | Turn a vague request into an in-scope boundary and exit test |
| [planning-work](planning-work/SKILL.md) | Split work into parallel slices |
| [facilitating-panels](facilitating-panels/SKILL.md) | Challenge an idea from several perspectives |
| [prototyping-ideas](prototyping-ideas/SKILL.md) | Test an uncertain idea with a bounded experiment |
| [designing-architecture](designing-architecture/SKILL.md) | Compare architecture options and trade-offs |
| [triaging-requests](triaging-requests/SKILL.md) | Classify a request and choose its skill chain |

**Specialised work** — software, repositories and the factory itself:

| Skill | Job |
| --- | --- |
| [adopting-repos](adopting-repos/SKILL.md) | Read a new repository and record its conventions |
| [exploring-codebase](exploring-codebase/SKILL.md) | Find where behavior lives |
| [navigating-repos](navigating-repos/SKILL.md) | Query a repo map |
| [mapping-repos](mapping-repos/SKILL.md) | Build or refresh a repo map |
| [reading-history](reading-history/SKILL.md) | Answer why code is the way it is |
| [diagnosing-failures](diagnosing-failures/SKILL.md) | Find the cause of a failure |
| [implementing-changes](implementing-changes/SKILL.md) | Change code along an existing pattern |
| [verifying-changes](verifying-changes/SKILL.md) | Prove a code change works |
| [verifying-ui](verifying-ui/SKILL.md) | Prove a page, route or component works |
| [simplifying-code](simplifying-code/SKILL.md) | Make one simplify pass over code changes before a commit |
| [reviewing-code](reviewing-code/SKILL.md) | Review a diff for findings |
| [auditing-code](auditing-code/SKILL.md) | Audit a repository for risk |
| [landing-changes](landing-changes/SKILL.md) | Turn parallel slices into one branch |
| [orchestrating-factory](orchestrating-factory/SKILL.md) | The first skill for every request: triage, size the work, run slices |
| [improving-factory](improving-factory/SKILL.md) | Turn repeated measured failures into isolated, reviewed candidates |
| [maintaining-workspace-knowledge](maintaining-workspace-knowledge/SKILL.md) | Keep workspace knowledge current |
| [authoring-skills](authoring-skills/SKILL.md) | Turn a proven procedure into a skill |
| [installing-knowledge-mcp](installing-knowledge-mcp/SKILL.md) | Install and check the knowledge MCP server |

Folders that start with `_` are templates and are never linked.

## The contract

`node scripts/check-skills.mjs` enforces these. A skill is valid when all hold:

1. **Name** uses lowercase letters, digits and single hyphens, is at most 64
   characters, equals the folder name, and contains no reserved word
   (`anthropic`, `claude`). Use the gerund form: `scoping-tasks`, not `scope`.
2. **Description** is third person, says what the skill does, then names the
   trigger with "Use when". It is at most 1024 characters, has no XML tags, and
   is the only text a harness reads before loading the skill.
3. **Frontmatter** holds `name` and `description` and nothing else. Extra keys do
   not travel between harnesses.
4. **Body** stays under 500 lines and holds only what the model cannot infer.
   Delete every sentence that explains what a PDF is, why the skill exists, or
   how a library works.
5. **References** point one level deep. A skill names its sibling skills in
   `## Related`, never a chain of files; `## Related` needs at least one link.
6. **Standards.** A skill that emits a document names the standard and its
   version (MADR, Standard Readme, Keep a Changelog, Google design doc, Google
   SRE playbook, OpenAPI) and points at the skeleton in
   `writing-docs/references/templates.md`. Invent no structure.
7. **No time-sensitive text** ("before August 2025"), no Windows paths, one
   default option plus an escape hatch.
8. **Catalogue.** Every skill is listed in this README, `AGENTS.md` and
   `triaging-requests/references/route-table.md` (the route table is unique),
   with no unknown entries.

## Result envelope

Every reply ends with the result envelope in `scripts/report-schema.json`. It
holds ten fields: `Outcome`, `Chain`, `Tiers used`, `Evidence`, `Changed`,
`Docs impact`, `Assumed`, `Blocked`, `Not verified` and `Learned`. Check it with
`node scripts/check-report.mjs <file>` or on stdin; `--check` runs the
self-test. The template and rules are in
`skills/orchestrating-factory/references/result-envelope.md`.

## Frontmatter

```yaml
---
name: scoping-tasks
description: Turns a vague request into an in-scope boundary with an observable exit test. Use when a request has no clear end state or spans several modules.
---
```

The description is a router: it must say *what* and *when*, in the third person.
Write "Processes Excel files", not "I can help you process Excel files".

## Body shape

Keep this order. Delete a section when the job does not need it.

```text
# Title
<one line: the job>

checklist     multi-step work gets a copy-paste checkbox list
steps         numbered; name the input and the output of each
rules         only constraints the model cannot infer
output        exact template when the format matters
related       relative links to sibling skills
```

Use the checklist for any job with more than two steps. Put the validation step
last and loop back to the failing step until it passes.

## Degrees of freedom

- Open-ended judgment (code review, writing): give direction, not steps.
- Known pattern (report, refactor): give a template and let the model adapt it.
- Fragile sequence (migration, release): give the exact command and say "do not
  add flags".

## Unattended runs

A skill that can stop must leave four things: the partial result, the assumption
it took, the reason (in `RUN.md` in unattended mode), and what would unblock it. A run that ends
`blocked` is a result. A run that waits for a person is a failure.

## Cross-references

```markdown
## Related

- [verifying-changes](../verifying-changes/SKILL.md) runs the exit test written here.
```

Relative links resolve inside the repo and after a symlink. The validator fails
on a broken link.

## Add a skill

```bash
mkdir skills/<skill-name>
cp skills/_template/SKILL.md skills/<skill-name>/SKILL.md
# edit name, description, body
node scripts/check-skills.mjs
scripts/link-skills.sh
```

## Workspace knowledge

A workspace that agents revisit needs memory that outlives one session. The
answer is `knowledge/` in the repo it describes: Markdown pages a human can
review and every harness can read.

| File | Holds | Cap |
| --- | --- | --- |
| `MAP.md` | What the workspace is, each module with its entry point, the decision list | 60 lines |
| `modules/<name>.md` | Purpose, entry points, invariants and their guard, gotchas, `Basis:` | 120 lines |
| `flows/<behavior>.md` | One behavior end to end, written on the second ask only | 60 lines |
| `decisions/NNNN-title.md` | MADR 4.0.0 decision record | - |
| `questions.md` | Open questions, so the next agent does not ask again | - |
| `gaps.md` | Capabilities no skill covers; the door into `authoring-skills` | - |
| `journal.md` | Append-only lines; one curator folds them into pages | - |

Store reasons, invariants and entry points. Compute edges; never store a caller
list, because a stored list is stale after the next merge.

Every page ends with `Basis: path@hash`. On a match the page is current. On a
mismatch, read the code and correct the page. For larger corpora, the
rebuildable local SQLite/FTS5 context index (`scripts/context-index.mjs`)
provides cited search, context packs and impact queries without replacing
`knowledge/` as the canonical workspace memory.

## How harnesses find them

| Harness | Path | Mechanism |
| --- | --- | --- |
| Claude Code | `~/.claude/skills/<name>` | symlink to this repo |
| omo / senpi | `~/.agents/skills/<name>` | symlink to this repo |
| OpenCode | `~/.claude/skills` or `~/.agents/skills` | the same symlinks |
| GitHub Copilot, VS Code | `~/.claude/skills`, `~/.agents/skills`, `~/.copilot/skills` | the same symlinks |
| GitHub Copilot CLI | `~/.agents/skills`, `~/.copilot/skills` | the same symlinks |
| Codex | `AGENTS.md` at the repo root | index table; Codex reads the file on demand |

A project can also hold skills in `.github/skills/` or `.claude/skills/`, which
Copilot and OpenCode read per repository.

Symlinks mean one edit reaches every harness at once. `scripts/link-skills.sh
--unlink` removes only links that point back into this repo.
