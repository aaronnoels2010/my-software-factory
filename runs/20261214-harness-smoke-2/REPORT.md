# Report: 20261214-harness-smoke-2

Goal:         Prove that the Copilot harness runs the factory loop without the runner.
Type:         feature
Level:        L1
Phase reached: report
Slices:       1/1 -> done
Evidence:     node runs/20261214-harness-smoke-2/check.mjs -> exit:0 evidence/s1-4.txt
Assumptions:  Tier T2 for a trivial writer slice.
Blocked:      none
Shipped:      scratch/smoke2.txt (test artifact, deleted after the run)
Cost:         agents started: 2 (factory-t2 writer, rubber-duck reviewer); retries: 1 by the writer (self-made race)
Gaps:         none
Curated:      1 journal line
Not verified: The tier agents carry no model field, so the model used per tier was not checked. Other harnesses were not run.
