# Report: 20261214-subagent-e2e

Goal:         Prove that the harness subagents run a slice with the tier agents, no runner and no CLI.
Type:         feature
Level:        L1
Phase reached: report
Slices:       1/1 -> done
Evidence:     node runs/20261214-subagent-e2e/check.mjs -> exit:0 evidence/s1-2.txt
Assumptions:  T2 writes, T3 reviews, so author and reviewer use different models.
Blocked:      none
Shipped:      scratch/sub.txt (test artifact, deleted after the run)
Cost:         agents started: 2 (task tool: factory-t2, factory-t3); retries: 0
Gaps:         A subagent cannot name its own model; the orchestrator reads it from the session log (subagent.started events).
Curated:      1 journal line
Not verified: Claude Code and OpenCode subagents were not run. Reasoning effort per tier was not set.
