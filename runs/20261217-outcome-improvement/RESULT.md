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
