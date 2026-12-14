# 0005. The harness runs the loop; remove the runner scripts

- Status: accepted
- Date: 2026-12-14
- Deciders: library owner
- Supersedes in part: the runner design in `runs/20261210-runner-mvp/DESIGN.md`

## Context and Problem Statement

The factory had a runner CLI (`scripts/factory.mjs`) and, after it was paused,
a gate (`scripts/gate.mjs`), a trace tool (`scripts/trace.mjs`) and a run-record
checker (`scripts/check-run.mjs`) that the harness had to call. Every file edit
was a run with a brief, a baseline, trace files and two subagents. Runs blocked
on missing trace lines, stale baselines and launcher paths more often than on
the work itself. Each harness also needed Node and the launcher for a one-line
change.

## Considered Options

1. Keep the runner paused and the harness-called gate and trace scripts.
2. Remove the scripts. The harness runs the loop with its own tools; skills
   state the rules and the evidence the orchestrator must show.
3. Restart the runner.

## Decision Outcome

Chosen option: "2", because the value is in the route table, the tier-to-model
mapping and the review on a different model, and none of these needs a script.

### Consequences

- Good: a question or a one-slice job needs no `runs/` folder and no subagent.
- Good: the model per tier stays in one file, `scripts/tiers.json`, and
  `scripts/agents.mjs` writes the agent file per harness.
- Bad: nothing machine-checks the run record or the diff against the slice
  files. The orchestrator checks `git status` itself and quotes the exit code.
- Bad: Q-1 to Q-3 (native skill loading per harness) are open again, because
  the runner no longer injects skill text.
