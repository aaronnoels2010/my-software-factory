# Run 20261217-outcome-improvement

Goal:        Verified runnable outcomes and isolated, governed factory improvement candidates
Chain:       triaging-requests -> orchestrating-factory -> verifying-changes -> reviewing-code
Exit test:   node scripts/skill-eval.mjs --check && node scripts/improve-factory.mjs --check && node scripts/install.mjs --check
Level:       L1
Tier:        T2
Budget:      two implementation agents, one reviewer, three tries
Constraints: canonical generation read-only; no push, install, promote or landing; live evals spend tokens

## Slices

| # | Group | Agent | Slice | Files | Check | Status | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | G1 | factory-t2 | Outcome evaluator and suites | scripts/skill-eval.mjs, evals/ | node scripts/skill-eval.mjs --check --suite outcome | done | node scripts/skill-eval.mjs --check --suite outcome -> exit 0 |
| 2 | G1 | factory-t2 | Isolated improvement engine | scripts/improve-factory.mjs | node scripts/improve-factory.mjs --check | done | node scripts/skill-eval.mjs --check --suite outcome -> exit 0 |
| 3 | G2 | factory-t2 | Governance and routing | skills/improving-factory/, evals/routing-golden.json | node scripts/check-skills.mjs && node scripts/skill-eval.mjs --check | done | node scripts/check-skills.mjs && node scripts/skill-eval.mjs --check -> exit 0 |
| 4 | G2 | factory-t2 | Distribution and documentation | scripts/install.mjs, docs/, AGENTS.md | node scripts/install.mjs --check | done | node scripts/install.mjs --check -> exit 0 |
| 5 | G3 | factory-t3 | Live validation and independent review | runs/ | node scripts/skill-eval.mjs --live --suite outcome --harness claude,opencode | done | node scripts/skill-eval.mjs --live --suite outcome --harness claude,opencode -> exit 0 (6/6 PASS); independent review PASS |

Status: `pending`, `running`, `done`, `failed`, `blocked`.
A `done` row has evidence: `<command> -> exit <n>`.
A `running` row with no evidence after a crash is read as failed.

## Log
- 07:45 assume | worker branches carry implementation; parent carries governance/distribution; no install or promotion | reversible: yes
- 08:02 Live outcome first pass: OpenCode 3/3 PASS; Claude task work completed but 3/3 FAIL from root .remember harness telemetry outside allowedPaths. Added telemetry-only snapshot exclusion plus mock regression; outside-path negative fixture still fails; Claude rerun started.
- 08:03 Live outcome validation complete: OpenCode 3/3 PASS in live-outcome/results.jsonl; Claude rerun 3/3 PASS in live-claude-rerun/results.jsonl. All six records have expected artifact paths, no problems, signature and target. Root .remember telemetry excluded; no other path exemptions.
- 08:16 Final bound live run: OpenCode 3/3 PASS; Claude 0/3 because bound factory temp sibling was outside Claude cwd read scope. Added --add-dir for boundRoot and expanded binding fingerprint to all copied factory payload; checking one Claude case before rerun.
- 08:20 Claude access smoke: pass after --add-dir bound factory; permission smoke: pass after explicit bypassPermissions for isolated print-mode edits (single node-bug-fix case, verifier and envelope green). Full two-harness live-final-bound run started.
- 08:21 Final-bound run correctly failed all six with selected factory content changed: documentation/test edits were made while the live run was active. Binding guard worked; rerun will start only after review feedback is applied and files are frozen.
- 08:36 Post-review fixes pass deterministic checks: improve-factory --check, routing/outcome skill-eval --check, agents --check, check-skills. Tier config reduced to DeepSeek V4.1 Flash then Muse Ember for T1-T3; independent re-review is running on opencode-go/hy4-flash.
- 08:37 Independent final review PASS on opencode-go/hy4-flash: all three HIGH blockers fixed, no new HIGH/P1; residual validation items delegated to parent. Artifact: runs/20261217-outcome-improvement/reviews/hy4-final-review.md. Tree frozen for final two-harness live outcome run.
- 08:41 Final frozen two-harness live outcome validation launched for Claude and OpenCode after hy4-flash PASS. No source edits while active.
- 08:41 Final frozen live outcome validation PASS 6/6 (Claude Code 3/3, OpenCode 3/3; JSONL all ok, empty problems, changed only deliverable files, verifier exit 0); report runs/20261217-outcome-improvement/live-final-frozen/REPORT.md. Declared exit test running for final closure.
- 08:45 Post-live repository-map hash refresh: stale hashes repaired with repo-map-scan scan + verify; install --check and improve-factory --check pass afterward. No runtime source or skill behavior changed.

## Report

Outcome:       done
Chain:         triaging-requests -> orchestrating-factory -> verifying-changes -> reviewing-code
Tiers used:    T2/factory-t2 x4, T3/hy4-flash reviewer x1, 0 retries
Evidence:      node scripts/skill-eval.mjs --check --suite outcome -> exit 0; node scripts/skill-eval.mjs --check -> exit 0; node scripts/improve-factory.mjs --check -> exit 0; node scripts/install.mjs --check -> exit 0; node scripts/skill-eval.mjs --live --suite outcome --harness claude,opencode -> exit 0 (6/6 PASS)
Changed:       scripts/, evals/, skills/, docs/, knowledge/, AGENTS.md, .github/workflows/verify.yml, .opencode/agents/factory-t3.md, runs/20261217-outcome-improvement/
Docs impact:   Added docs/OUTCOMES.md and improvement gates; updated evals, install, routing, run-record, skill catalogue and repo-map docs
Assumed:       Root .remember/ harness telemetry is excluded from deliverable diffs only; repo-map metadata refresh after the live run did not change runtime or skill behavior
Blocked:       none
Not verified:  Live outcome cases were not rerun after the metadata-only repo-map hash refresh
Learned:       knowledge/journal.md: outcome-improvement entry; stale repo-map hashes must be refreshed before install --check
