# Brief: tracing-runs

Goal:        Any harness that runs a factory job leaves one trace that a second person can read to find what went wrong.
Type:        feature
Deliverable: repo change: scripts/trace.mjs, skills/tracing-runs, runs/20261210-tracing-runs/DESIGN.md, wiring in AGENTS.md and orchestrating-factory
Exit test:   node scripts/trace.mjs --check passes; node scripts/check-skills.mjs passes; node scripts/knowledge-mcp.mjs --check shows 0 stale; a sample run written with trace.mjs passes `trace.mjs verify`
Level:       L1
Delegation:  readers
Tier:        T2 standard
Budget:      about 60 tool calls; 2 retries per gate
Constraints: step 1 of 3 only (format, skill, trace.mjs); no audit script, no change to check-run.mjs; Node 24, no dependency; no commit unless the user asks

## Source

- User request, 2026-12-10: logging and auditing so a failure is easy to trace in any harness.
- Plan agreed in the session: step 1 format and wrapper, step 2 audit-run.mjs, step 3 fault-injection cold run in a second harness.
