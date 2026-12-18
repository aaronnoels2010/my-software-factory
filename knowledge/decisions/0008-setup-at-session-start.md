# 0008. Set up each repository at session start, with orchestrating-factory as the door

- Status: accepted
- Date: 2026-12-18
- Deciders: user, agent
- Changes: 0004 (the route table stays, but `orchestrating-factory` calls it)
  and 0007 (adoption also at session start, not only at the first edit)

## Context and Problem Statement

Of 54 local git repositories, 4 were adopted. The finish gate adopted a
repository only after an agent changed files there, so a repository where the
user only asked questions stayed without the factory block. The block said
"start with `triaging-requests`", and the owner wants every request to start
with `orchestrating-factory`. Some repositories had no `AGENTS.md` and no
`CLAUDE.md` at all.

## Considered Options

1. One setup step in the existing start hook of the finish gate.
2. A separate start hook script for the setup.
3. Only a rule in the global instruction block, no hook.

## Decision Outcome

Chosen option: "One setup step in the existing start hook of the finish gate",
because the start hook is already installed and checked in four harnesses, and
a hook does the setup also when a small model skips an instruction.

### Decision log

| Decision | Alternatives | Why |
| --- | --- | --- |
| Set up at session start | ask first; keep it at the first edit; only a skill | Each repository where an agent works becomes a factory repository, also for questions |
| `AGENTS.md` holds the block; `CLAUDE.md` gets the line `@AGENTS.md` | the block in both files; a link | One copy of the text. Claude Code 2.1.352 also reads `AGENTS.md` itself, and the import does not double it; the owner kept the line for other versions |
| A missing `AGENTS.md` or `CLAUDE.md` is created | only add to files that exist | A repository without these files must also learn the rule |
| `orchestrating-factory` is the door in the block, the global block and "Start here" | only in the block; keep `triaging-requests` | One rule in every place; the skill starts with triage, so the route table stays |
| The start hook replaces an old block in an adopted repository | leave old blocks | Old repositories learn the new door without a second adoption |
| The start hook tells the agent what it changed | rely on the files | Copilot and OpenCode read a new file only in the next session |
| The global block tells an agent without a hook to run the adoption itself | nothing for those harnesses | Gemini and Windsurf have no start hook of the factory |
| The factory repository itself is never set up | treat it as any repository | Its `AGENTS.md` is the factory's own document |

### Consequences

- Good: in live runs, Claude Code read the files that its start hook wrote, in
  the same session.
- Good: each harness gets the message in its own field: `additionalContext` in
  Claude Code, Codex and Copilot, a first message from the `context` hook in
  OpenCode.
- Bad: opening a session in a repository of somebody else adds `AGENTS.md`,
  `CLAUDE.md`, `knowledge/` and git hooks there, unless
  `git config factory.adopt false` is set first.
- Bad: each request loads the longer `orchestrating-factory` skill, also for a
  short question.
- Bad: Cursor has no global instruction file and no hook, so it learns the rule
  only in a repository that another harness already adopted.
- Revisit: when the owner adopts repositories by mistake more often than on
  purpose.

## Pros and Cons of the Options

### One setup step in the existing start hook of the finish gate

- Good: no new hook entry, install step or doctor check.
- Bad: the finish gate does two jobs.

### A separate start hook script for the setup

- Good: one script, one job.
- Bad: a second hook entry in four harnesses, with its own install, removal and
  check.

### Only a rule in the global instruction block, no hook

- Good: the smallest change.
- Bad: the agent must act, and small models skip such steps.
