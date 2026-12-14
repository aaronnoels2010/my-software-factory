# Brief: subagent-e2e

Goal:        Prove that the harness subagents run a slice with the tier agents, no runner and no CLI.
Type:        feature
Deliverable: scratch/sub.txt
Exit test:   `node runs/20261214-subagent-e2e/check.mjs`
Level:       L1
Delegation:  readers+writers
Tier:        T2 standard
Budget:      10 tool calls, 2 retries
Constraints: Edit only scratch/sub.txt. The trace tool writes under runs/20261214-subagent-e2e/; that is allowed. Nothing else.

## Source

none
