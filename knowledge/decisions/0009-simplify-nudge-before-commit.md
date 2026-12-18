# 0009. A simplify nudge before each commit of code, through the guard hook

- Status: accepted
- Date: 2026-12-18
- Deciders: user, agent

## Context and Problem Statement

In Claude Code the owner uses a `simplify` skill and a nudge to run it before a
commit. The Bash tool of Claude Code tells the agent to run `/simplify` before
`git commit`, and a personal hook started a headless Haiku run that applied the
skill and stopped the commit one time. The factory had neither, so Codex,
Copilot, Gemini and OpenCode sessions committed code with no cleanup pass. The
four review lenses of `reviewing-code` already exist, but they report and run
only when a review is asked for.

## Considered Options

1. The guard hook stops the first commit of code and asks the agent for a pass
   with a new `simplifying-code` skill.
2. A hook starts a headless model run that applies the skill, as the Claude
   Code hook did.
3. Only a rule in the skill texts and the instruction block.

## Decision Outcome

Chosen option: "The guard hook stops the first commit of code and asks the
agent for a pass", because the guard hook is already installed before each
shell command in Claude Code, Codex, Gemini and Copilot, and it needs no model
call.

### Decision log

| Decision | Alternatives | Why |
| --- | --- | --- |
| The nudge lives in `guard.mjs --hook` and runs only after the guard allows the command | a new hook entry; the git pre-commit hook | No new install, removal or doctor step; the git hook would also stop a person |
| One nudge per repository, `HEAD` and set of code file names | one per state of the file contents, as the Claude Code hook did; one per `HEAD` only | The pass changes the contents, so a content key would stop the retry again; a `HEAD` key alone let new code files through without a pass |
| Only files with a source code extension count, and tests do not | leave out documents by folder | The Claude Code rule: "never for docs or tests"; a folder rule missed code under `docs/` |
| The skill is one pass by the agent itself, with no subagent | three parallel lenses, as the Claude Code skill had | The owner: review lenses already exist in `reviewing-code`; this pass runs only at a commit |
| The nudge text carries the short checklist | only the name of the skill | An agent may not read files outside its project |
| Any error, an unknown folder or a line the shell splitter refuses lets the commit go | fail closed, as the guard does | The nudge improves quality; it protects nothing |
| `FACTORY_SIMPLIFY_NUDGE=off` switches it off | no way out | Evals and a person in a hurry |
| In OpenCode the finish gate asks after the commit, at the end of the turn | a guard plugin on `execute.before`; a git pre-commit hook; a text rule only | The owner's choice; no new plugin, and the gate message reaches the model as a message, not as tool output |

### Consequences

- Good: the same pass before a commit in every harness with the guard hook.
- Good: no model call by the hook; a shell command without `git commit` costs
  no git call.
- Bad: an agent that already made the pass loses one step to the nudge.
- Changed on 2026-12-18: OpenCode has no guard hook entry, so the finish gate
  asks for the pass after the commit there, at the end of the turn, and the
  fixes go in a follow-up commit. The owner chose this over a guard plugin for
  OpenCode. A live probe showed that OpenCode gives an error from a plugin hook
  before a tool to the model as tool output, and the model refused to act on
  its instruction; the gate message of the finish gate does not have that
  problem.
- Bad: in OpenCode the commit without a pass is already in the history.
- Bad: in OpenCode a merge commit is not read, so a conflict that the agent
  resolved by hand gets no ask, and a commit with an older commit time, such
  as one with `GIT_COMMITTER_DATE` set, counts as pulled.
- Bad: a commit in a folder that only the shell can name, such as
  `cd $DIR && git commit`, `pushd` or `--git-dir`, gets no nudge.
- Bad: when the pass adds a new code file, the retry gets a second nudge.
- Revisit: when agents skip the pass after the nudge, or when the nudge costs
  more steps than it saves.

## Pros and Cons of the Options

### The guard hook stops the first commit of code and asks for a pass

- Good: works in each harness that runs the guard hook, with no model call.
- Bad: the agent must do the pass; a small model can do it badly.

### A hook starts a headless model run that applies the skill

- Good: the pass runs on a cheap model, outside the context of the agent.
- Bad: one model call and up to five minutes per commit, and a headless CLI
  exists only in some harnesses.

### Only a rule in the skill texts and the instruction block

- Good: the smallest change.
- Bad: the agent must remember it, and small models skip such steps.
