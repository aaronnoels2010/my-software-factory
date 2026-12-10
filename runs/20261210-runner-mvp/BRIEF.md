# Brief: runner-mvp

Goal:        Specify an unattended runner that takes any question to a checked output in any supported harness, adaptive at the edges and rigid at the gates.
Type:        feature
Deliverable: runs/20261210-runner-mvp/DESIGN.md
Exit test:   node scripts/check-skills.mjs exits 0; this brief and the design hold context, goals, non-goals, design, alternatives, risks, open questions and acceptance
Level:       L1
Delegation:  none
Tier:        T3 deep
Budget:      1 writing slice, no model calls in this spec step
Constraints: Spec only. No runner code in this run. L1: no push, deploy, merge or publish.

## Source

- Gap audit 2026-12-10 (this conversation): no executor, no tier mapping, no harness conformance proof, no skill tests, presence-only checks, blocked-report contradiction, decision-owner gates, unchecked answer path, no secret scan, six hard-coded job types, manual adoption, prose-only landing.
- Harness support check 2026-12-10: `opencode run`, `claude -p` and `copilot --model/--allow-tool` are present on this machine; `codex` and `senpi` are not installed here.
- Adaptivity requirement 2026-12-10: new questions, new jobs, new models and new harnesses are absorbed by data, composition and candidate skills. Gates, levels and the block list never change at run time.
- Prior design notes: runs/20261209-knowledge-mcp/DESIGN.md, runs/20261209-repo-map/DESIGN.md.
