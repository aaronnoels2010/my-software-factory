# Report: 20261210-runner-mvp

Goal:        Specify and build an unattended runner that takes any question to a checked output in any supported harness.
Type:        feature
Level:       L1
Phase reached: report
Slices:      8/8 -> blocked (all slices built; second-opinion review by an independent reviewer is pending with the owner)
Evidence:    node scripts/factory.mjs --check -> exit:0 (S2-S8 fixtures, stub adapter)
             node scripts/check-run.mjs --check -> exit:0 (8 fixtures)
             node scripts/factory.mjs doctor -> opencode/claude/copilot ready, codex missing (binary absent), configs 9/9
             node scripts/factory.mjs eval -> exit:0 (10/10 golden prompts, stub)
             full verify line -> check-skills, knowledge-mcp, repo-map-scan, trace all ok
Assumptions: delegation owner = repo owner (knowledge/delegation.md); checker v2 rules from 2026-12-10 with legacy note; live eval on demand only; Codex tier IDs unverified until a Codex install is probed
Blocked:     second-opinion -> no independent reviewer ran in-session -> owner review or one review round
Shipped:     scripts/factory.mjs (run/doctor/adopt/eval/explain/--check, adapters opencode/claude/copilot/codex/prompt-file/stub), scripts/tiers.json, scripts/job-types.json, checker v2 in scripts/check-run.mjs, evals/golden.json, .github (instructions, agents, CI workflow), .claude/settings.json, .codex/config.toml, knowledge/delegation.md, knowledge/modules/factory-runner.md, this run record
Cost:        0 subagents; 0 live model calls in verification (stub fixtures and local probes only)
Gaps:        G-1 (CI pipeline) closed by .github/workflows/verify.yml once pushed; Codex live probe open until binary installed
Curated:     knowledge/adoption.md Runner/Tiers lines updated (file also carries uncommitted tracing-run lines; left for the tracing commit); module page knowledge/modules/factory-runner.md added
Not verified: no live model run through a real adapter in this session (doctor probes are local CLI checks only); no independent second-opinion review; CI workflow not run on GitHub (no push at L1); knowledge-mcp reports 1 stale Basis entry (pre-existing pattern)
