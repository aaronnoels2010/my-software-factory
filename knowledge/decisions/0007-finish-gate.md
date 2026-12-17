# 0007. A finish gate that nudges one time and adopts repositories

- Status: accepted
- Date: 2026-12-17
- Deciders: user, agent

## Context and Problem Statement

The rules ask for a result block at the end of each reply and for knowledge
pages that match the code. Nothing checked this when an agent stopped. In eight
past sessions, 15 of 35 final messages had a result block, although some of the
others were only progress messages. Most local repositories were not adopted, so
they had no knowledge pages and no git guards at all.

In the same sessions the agents did run their checks: after every code edit
before a reply, and before seven of nine commits.

## Considered Options

1. A gate at the end of a turn that compares a fingerprint of the repository.
2. A hook after each edit that records the changed files.
3. A search in the session transcript for edits and checks.
4. A second model that judges the reply.

## Decision Outcome

Chosen option: "A gate at the end of a turn that compares a fingerprint of the
repository", because it is the only option that works the same way in each
harness and also sees a change made by a shell command.

### Decision log

| Decision | Alternatives | Why |
| --- | --- | --- |
| The gate sends the agent back one time, then always lets it finish | block until correct; only print a warning | A wrong alarm costs one step, and a session can never hang |
| The gate looks only when files changed | look at every turn | A question does not need a result block |
| It reports only pages that went stale since the last look | all stale pages | The agent must not repair old work of others |
| A repository without `knowledge/adoption.md` is adopted in full when an agent changes files in it | stay silent; write only local files that git ignores | The owner wants each repository where agents work to be a factory repository, and accepted that `AGENTS.md` and `knowledge/` become visible to a team and that the pre-push hook also stops the owner at level L1 |
| `git config factory.adopt false` keeps one repository out; temporary folders are never adopted | no way out | A repository of somebody else, and the throwaway repositories of evals |
| Adoption refuses a repository in which `AGENTS.md`, `.repo-map.jsonc` or `knowledge/` is a link that leaves it | follow the link, as a person would expect from the command | The gate starts the adoption without a person, also in a hostile clone |
| Any error lets the agent finish | fail closed, as the guard does | The gate improves quality; it does not protect anything |
| No check that a test ran | search the transcript for the verify command | The measured sessions had almost no miss to repair |
| Claude Code, Codex, Copilot and OpenCode | also Gemini, Cursor and Windsurf | The owner chose these harnesses |

### Consequences

- Good: in live runs in three harnesses the agent corrected a page that the
  change had made wrong.
- Good: no model call by the gate, and about 0.3 seconds at the end of a turn.
- Bad: a person or a second session that edits the same folder can cause one
  nudge that the agent did not earn.
- Bad: the OpenCode plugin uses the hook `experimental.idle`, which the OpenCode
  plugin page does not describe. A new version can remove it, and the gate is
  then silent there.
- Bad: the Codex hook is proved with fixtures only, not in a live session.
- Revisit: when the nudge is wrong more often than right, or when sessions show
  replies that claim a check that did not run.

## Pros and Cons of the Options

### A gate at the end of a turn that compares a fingerprint of the repository

- Good: one place, little state, sees every kind of change.
- Bad: cannot tell who made a change.

### A hook after each edit that records the changed files

- Good: knows which session made the change.
- Bad: runs on each edit, and misses a change made by a shell command.

### A search in the session transcript for edits and checks

- Good: can also find which checks ran.
- Bad: each harness has its own transcript format.

### A second model that judges the reply

- Good: can judge meaning, not only form.
- Bad: costs money and time at each turn, and its verdict changes between runs.
