# Adoption: an-software-factory

Stack:        Markdown skills; Node 24 (ESM); no build tool
Verify:       node scripts/check-skills.mjs && node scripts/knowledge-mcp.mjs --check && node scripts/repo-map-scan.mjs --check && node scripts/trace.mjs --check
Baseline:     pass - "check-skills: ok - 28 skill(s)" on 2026-12-10
Protected:    none
Runner:       scripts/factory.mjs (slices S1-S8 built 2026-12-10; design runs/20261210-runner-mvp/DESIGN.md; verify with node scripts/factory.mjs --check and doctor)
Tiers:        scripts/tiers.json - T1/T2/T3 per harness (opencode, copilot, claude, codex) with fallbacks; validated by scripts/check-run.mjs from 2026-12-10
Knowledge:    hand-written; knowledge/MAP.md, knowledge/journal.md; generated; knowledge/repo-map/ from .repo-map.jsonc and scripts/repo-map-scan.mjs; served by scripts/knowledge-mcp.mjs
Tickets:      none; the brief is runs/<id>/BRIEF.md
VCS:          git - main tracks origin/main
Checker:      node scripts/check-run.mjs
Exclude:      none
