# an-software-factory

A shared skill library. One skill per job. Each skill is plain Markdown with
minimal frontmatter, so Claude Code, omo/senpi and Codex read the same file.

## Start here

Every request enters through one door. Follow these steps in order.

1. The request names a skill. Read that skill and follow it. Stop reading here.
2. The request has no plan and names no skill. Read
   [triaging-requests](skills/triaging-requests/SKILL.md). It returns a chain of
   skills, a model tier, a budget and a stop condition.
3. The request is a question. Triage returns the answer with its evidence and
   opens no run.
4. The request is a job. Triage writes `runs/<id>/BRIEF.md`.
   [orchestrating-factory](skills/orchestrating-factory/SKILL.md) then runs the
   brief to `done` or `blocked`.
5. The deliverable is unclear. Triage routes to
   [scoping-tasks](skills/scoping-tasks/SKILL.md) first.

Rules for an unattended run:

- Do not ask a question. Write the assumption in the run record and continue.
- Stop and report `blocked` on scope growth, a protected path, a secret, money,
  an act above the level, or a third gate failure.
- Never claim done without evidence that you ran. Report what you did not run.
- Trace the run. Write one line for each event with
  [tracing-runs](skills/tracing-runs/SKILL.md), so a failure can be found later.
- Start at level L1: edit, test and commit locally. Never push, deploy, merge or
  publish unless the brief names that act.
- Your harness may lack a tool, such as subagents. Set `Delegation: none` in the
  brief and do the slices one at a time.

## Skills

Read a skill file before you do that job. Do not guess its steps.

| Skill | Use when |
| --- | --- |
| [triaging-requests](skills/triaging-requests/SKILL.md) | A request arrives with no plan, or must start without a person to ask. |
| [adopting-repos](skills/adopting-repos/SKILL.md) | The factory meets a new repository, or one with its own tooling. |
| [installing-knowledge-mcp](skills/installing-knowledge-mcp/SKILL.md) | A new harness, computer or session needs the knowledge server, or its tools are missing. |
| [mapping-repos](skills/mapping-repos/SKILL.md) | A repository needs its first repo map, or the map is partial, stale or has an empty facet. |
| [scoping-tasks](skills/scoping-tasks/SKILL.md) | A request is vague, large, or has no clear end state. |
| [ingesting-documents](skills/ingesting-documents/SKILL.md) | Source documents need extraction and precise references. |
| [deriving-requirements](skills/deriving-requirements/SKILL.md) | Source evidence must become reviewable requirements. |
| [facilitating-panels](skills/facilitating-panels/SKILL.md) | An idea needs challenge from different perspectives. |
| [prototyping-ideas](skills/prototyping-ideas/SKILL.md) | An uncertain idea needs a bounded experiment. |
| [designing-architecture](skills/designing-architecture/SKILL.md) | An application needs architecture choices and trade-offs. |
| [maintaining-workspace-knowledge](skills/maintaining-workspace-knowledge/SKILL.md) | A workspace must be remembered, or the knowledge base is stale. |
| [planning-work](skills/planning-work/SKILL.md) | A job splits into parts that can run in parallel. |
| [exploring-codebase](skills/exploring-codebase/SKILL.md) | You must find where behavior lives before you plan. |
| [navigating-repos](skills/navigating-repos/SKILL.md) | A question asks where code lives, and a repo map exists or the map tools are installed. |
| [reading-history](skills/reading-history/SKILL.md) | A question asks why code is the way it is. |
| [researching-sources](skills/researching-sources/SKILL.md) | The answer depends on an outside library, version or standard. |
| [diagnosing-failures](skills/diagnosing-failures/SKILL.md) | Something is broken and the cause is not known. |
| [implementing-changes](skills/implementing-changes/SKILL.md) | A slice is ready and needs code. |
| [verifying-changes](skills/verifying-changes/SKILL.md) | After a code change, before you call it done. |
| [verifying-ui](skills/verifying-ui/SKILL.md) | A change touches a page, route, component or style. |
| [verifying-claims](skills/verifying-claims/SKILL.md) | A document must be proved against its sources before it ships. |
| [reviewing-code](skills/reviewing-code/SKILL.md) | A diff is ready to merge and needs a second pair of eyes. |
| [landing-changes](skills/landing-changes/SKILL.md) | Parallel slices must become one branch, or a slice must be reverted. |
| [writing-docs](skills/writing-docs/SKILL.md) | A change needs a document, or a document drifted from the code. |
| [auditing-code](skills/auditing-code/SKILL.md) | The whole repo needs a risk pass, or a release is near. |
| [authoring-skills](skills/authoring-skills/SKILL.md) | The same problem keeps returning, or a run proved a capability no skill covers. |
| [orchestrating-factory](skills/orchestrating-factory/SKILL.md) | Several slices must run through the loop without you. |
| [running-the-factory](skills/running-the-factory/SKILL.md) | The factory runner CLI must execute a prepared brief. |
| [tracing-runs](skills/tracing-runs/SKILL.md) | A run must leave a history that a reviewer in any harness can read, or a run failed and you must find where. |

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

A capability no skill covers goes into `knowledge/gaps.md`. That ledger is the
only door into `authoring-skills` without a repeat. A gap that blocks the work
is written as a candidate in `runs/<id>/skills/`, used, proven, then promoted.

## Harness setup

One link per skill in two folders covers every harness on this machine:

```bash
scripts/link-skills.sh          # create links in ~/.claude/skills and ~/.agents/skills
scripts/link-skills.sh --unlink # remove links that point into this repo
```

A harness folder may hold a link or a copy. Check either one before and after
a sync:

```bash
node scripts/check-links.mjs                    # default targets
node scripts/check-links.mjs "$HOME/.copilot/skills"
node scripts/check-links.mjs --strict DIR ...    # also fail on a missing skill
```

The check compares file content, so a stale copy cannot hide. It exits 1 on a
difference or a broken link.

### Where the scripts live

`scripts/install.mjs` writes one canonical copy to `~/.factory` and a launcher
to `~/.factory/bin`. Add that folder to `PATH` to run `factory` as a command:

```bash
export PATH="$HOME/.factory/bin:$PATH"   # macOS and Linux
```

```bat
set PATH=%USERPROFILE%\.factory\bin;%PATH%
```

Then `factory doctor`, `factory trace verify runs/<id>` and
`factory repo-map-scan scan` work from any folder. The dispatcher runs
`scripts/<name>.mjs` when that file exists, and `factory.mjs` otherwise.

A skill resolves `<factory>` in this order: `FACTORY_ROOT`, `~/.factory`, two
folders above the skill's real path, then the clone search.

| Harness | Reads | Extra work |
| --- | --- | --- |
| Claude Code | `~/.claude/skills` | none |
| omo / senpi | `~/.agents/skills` | none |
| OpenCode | `~/.claude/skills` and `~/.agents/skills` | none |
| GitHub Copilot, VS Code | `~/.claude/skills`, `~/.agents/skills`, `~/.copilot/skills` | none |
| GitHub Copilot CLI | `~/.agents/skills`, `~/.copilot/skills` | none |
| Codex | this file | none; it does not load skill folders |

Check a Copilot install with `copilot skill list`. A harness that reads only its
own folder takes a directory argument:

```bash
scripts/link-skills.sh "$HOME/.copilot/skills"
```

For a team that wants the skills in one repository only, copy them into
`.github/skills/`, which Copilot reads as a project folder.

### Install on another machine

Clone to any path. The path itself carries no meaning: skills resolve the
factory root from `FACTORY_ROOT`, `~/.factory`, the skill folder real path, or a
clone search (see
[running-the-factory](skills/running-the-factory/SKILL.md)). Example on
macOS or Linux, with `<clone>` = `~/DEV/an-software-factory`:

```bash
git clone https://github.com/aaronnoels2010/my-software-factory.git <clone>
cd <clone>
scripts/link-skills.sh
copilot skill list | grep -E "triaging-requests|landing-changes"
```

On Windows the same clone goes to a folder such as
`%USERPROFILE%\DEV\an-software-factory`. Set `FACTORY_ROOT` to that folder
when a session cannot resolve the root from the skill folder.

The clone holds every skill. The link script fills `~/.claude/skills` and
`~/.agents/skills`, and Copilot reads both. Update with `git pull`: a symlink
follows the change, so nothing is relinked unless a skill is new.

Copilot can also register the folder itself, with no symlink:

```bash
copilot skill add <clone>/skills
```

On Windows, use Git Bash or WSL for the link script, or skip it and use
`copilot skill add`, which needs no shell and no symlink. A Windows
junction also works where a symlink needs admin rights:
`mklink /J %USERPROFILE%\.claude\skills\<name> <clone>\skills\<name>`.
Node is needed for
`scripts/check-skills.mjs`, `scripts/check-run.mjs` and the knowledge server.

Do not edit a skill inside a harness folder. Edit it here; the symlink carries
the change everywhere.

End users install with the cross-platform installer instead of the clone
recipe. From a clone or an unpacked release zip:

```bash
node <clone>/scripts/install.mjs
```

The installer places one canonical copy under `~/.factory/` (or
`%USERPROFILE%\.factory\` on Windows), copies the skills into each detected
harness, registers the knowledge MCP server where the client CLI allows
it, and writes an install manifest for `--uninstall`. It needs no shell
and no git. The clone recipe above stays the contributor path.

Add the launcher folder to `PATH` on every computer, so `factory` works from
any folder:

```bash
export PATH="$HOME/.factory/bin:$PATH"   # macOS and Linux; add it to your shell profile
```

```bat
set PATH=%USERPROFILE%\.factory\bin;%PATH%
```

Then `factory doctor` checks the install. The dispatcher runs
`scripts/<name>.mjs` when that file exists, and `factory.mjs` otherwise, so
`factory trace verify runs/<id>` and `factory repo-map-scan scan` both work.

## Knowledge server

OpenCode connects the knowledge server from `opencode.jsonc` at the repo root:

```bash
node scripts/knowledge-mcp.mjs --check
opencode mcp list
```

The server answers `map` and `search` from `knowledge/`, `skills/` and `runs/`.
It is read-only and needs no dependency. Any other MCP client starts it with
`node scripts/knowledge-mcp.mjs` in the repo root. Write the config for that
client from `opencode.jsonc`, or see
`runs/20261209-knowledge-mcp/DESIGN.md` for the contract.

Install it once for every OpenCode project. Run this from the factory root:

```bash
opencode mcp add factory-knowledge --global -- \
  node "$(pwd -P)/scripts/knowledge-mcp.mjs"
```

Then add `"cwd": "."` and `"protocol": "legacy"` to that server entry in
`~/.config/opencode/opencode.json`. The server starts in each project folder, so
it reads that project's `knowledge/`.

`opencode mcp list` lists servers connected in the current directory. A global
server can show no entry before the first session there uses it.

## Repo map

`map` and `search` read a repo map when `.repo-map.jsonc` exists at the repo
root. The map is what makes the server useful on a codebase with no `knowledge/`
folder, at 10k files or more.

```bash
node scripts/repo-map-scan.mjs scan     # write the skeleton facet pages
node scripts/repo-map-scan.mjs verify   # check every Basis hash
```

In another repo, set `FACTORY` to the factory clone, `cd` to the target repo,
then run the same file. The scanner maps the folder it runs in, and it needs no
install:

```bash
FACTORY=${FACTORY:-$HOME/DEV/an-software-factory}
cd /path/to/target-repo
node "$FACTORY/scripts/repo-map-scan.mjs" scan
```

Write the config from `.repo-map.jsonc.example`. The scan writes structure only.
A person or an agent fills one summary per row, then runs `verify`. A facet with
zero rows is a wrong pattern and fails the scan. The pass is bounded by
`cap.aiFiles`, and `map` reports `partial` when the bound bites.

Skills: [mapping-repos](skills/mapping-repos/SKILL.md) builds the map;
[navigating-repos](skills/navigating-repos/SKILL.md) uses it. Design:
`runs/20261209-repo-map/DESIGN.md`.
