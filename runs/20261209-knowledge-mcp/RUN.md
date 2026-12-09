# Run 20261209-knowledge-mcp

Phase:   report
Started: 2026-12-09
Level:   L1

## Slices

| # | Group | Role | Slice | Files | Check | Status | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | G1 | writer | server | scripts/knowledge-mcp.mjs | `--check` passes protocol, map, search, budget, hashes, aliases and staleness | done | `check-knowledge-mcp: ok - 2 tools, 24 skills, 4 modules, 4 stale entry(ies)` |
| 2 | G1 | writer | install and docs | opencode.jsonc, AGENTS.md, knowledge/modules/knowledge-mcp.md, knowledge/MAP.md, knowledge/adoption.md, knowledge/journal.md | `opencode mcp list` connected; skill validator passes | done | `factory-knowledge connected`; `check-skills: ok - 24 skill(s)` |
| 3 | G2 | writer | curate stale pages | knowledge/modules/harness-linking.md, knowledge/modules/skill-library.md, knowledge/modules/validator.md | check reports 0 stale | done | read link-skills.sh, check-skills.mjs, skills/README.md and AGENTS.md; updated four Basis pairs; skill-library now names check-skills as the index guard |
| 4 | G2 | writer | install skill | skills/installing-knowledge-mcp/SKILL.md, AGENTS.md | check-skills passes; both harness links exist | done | `check-skills: ok - 27 skill(s)`; `~/.claude/skills` and `~/.agents/skills` carry the link; reviewer verdict ship with notes |

## Gates

| Gate | Result | Evidence |
| --- | --- | --- |
| plan | pass | design exit test names two questions; the two slices have disjoint files |
| protection | pass | L1; no push; adoption Protected is none |
| evidence | pass | check ok; four stale pages found, then curated to 0; check-skills ok; fresh OpenCode session made 2 MCP calls and named SKILL.md:63 and the stale Basis lines |
| second-opinion | pass | author: implementer; reviewer: independent-reviewer; verdict: ship (server); install skill: ship with notes |
| report | pass | REPORT.md written; check-run ok |

## Decisions and assumptions

- One standalone Node file, no dependency | clone-and-run is a repo rule | reversible: yes
- Markdown stays the only truth; skills and runs are computed | decision 0003 | reversible: yes
- Canonical trees are read before any alias | an alias must not hide a page | reversible: yes
- 600 tokens means 2400 characters on the acceptance search | no tokenizer dependency | reversible: yes

## Blocked

- none

## Retries

- review round 1 | block | path jail bypass on file and folder reads
- review round 2 | block | runs folder bypass, alias cycle, protocol envelope, table header
- review round 3 | block | reverse alias hid a knowledge page
- review round 4 | block | top-level runs alias hid a knowledge page
- review round 5 | ship | all findings fixed and re-probed
