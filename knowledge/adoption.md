# Adoption: an-software-factory

Stack:        Markdown skills; Node 24 (ESM); no build tool
Verify:       node scripts/check-skills.mjs && node scripts/knowledge-mcp.mjs --check && node scripts/repo-map-scan.mjs --check
Baseline:     pass - "check-skills: ok - 27 skill(s)" on 2026-12-09
Protected:    none
Runner:       none
Tiers:        not set; T1-T3 are defined in skills/triaging-requests/references/route-table.md
Knowledge:    hand-written; knowledge/MAP.md, knowledge/journal.md; generated; knowledge/repo-map/ from .repo-map.jsonc and scripts/repo-map-scan.mjs; served by scripts/knowledge-mcp.mjs
Tickets:      none; the brief is runs/<id>/BRIEF.md
VCS:          git - main tracks origin/main
Checker:      node scripts/check-run.mjs
Exclude:      none
