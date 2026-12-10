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

## Review addendum (2026-12-10)

A fresh-context independent reviewer ran the second-opinion review. Verdict: **block**. The `second-opinion` gate stays fail and this run stays blocked. All stub fixtures still exit 0.

Blockers, all in `scripts/factory.mjs` unless noted:

- Attempt 3 takes the second model in the same tier, so tier escalation fails for multi-entry tiers (`scripts/factory.mjs:488`).
- Run-local candidate skills under `runs/<id>/skills` stay undiscovered, and an unknown skill errors with no gap ID (`scripts/factory.mjs:276`).
- Budget stays free text with no parsed cap and no stop rule (`scripts/factory.mjs:396`).
- Absent usage vanishes from the trace instead of reading `unmeasured` (`scripts/factory.mjs:197`).
- Intake-blocked and manual-pending paths write no valid BRIEF/RUN/REPORT set, so `scripts/check-run.mjs:62` fails them (`scripts/factory.mjs:443`).
- The protection gate always passes, and landing commits each changed file outside `runs/` with no allowlist check (`scripts/factory.mjs:562`).
- Claude gets no level flags and Copilot gets only `--add-dir`, so L0 triage runs edit-capable (`scripts/factory.mjs:109`).
- Copilot args place `--add-dir` between `-p` and the prompt, between flags and prompt in the wrong order (`scripts/factory.mjs:112`).
- For T3 the reviewer model equals the build model, and author/reviewer strings are fixed synthetic names, not recorded call IDs (`scripts/factory.mjs:489`).

Acceptance: items 1 and 8 met. Items 2, 3, 4, 5, 6, 7, 9, and 10 not met. The fixes need a follow-up build run; this addendum is the finding record for that run.
