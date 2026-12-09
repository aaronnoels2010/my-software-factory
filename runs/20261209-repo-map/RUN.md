# Run 20261209-repo-map

Phase:   report
Started: 2026-12-09
Level:   L1

## Slices

| # | Group | Role | Slice | Files | Check | Status | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | G1 | writer | scanner and verify | scripts/repo-map-scan.mjs | `--check` exits 0 on a 10k fixture; scan plus verify under 10s; wrong pattern and zero rows fail | done | `--check` ok: 10k fixture, scan 39 ms, verify 1 ms, 40 rows; stale and zero-row gates hold |
| 2 | G1 | writer | config example | .repo-map.jsonc.example, .repo-map.jsonc | the example loads and each facet yields at least one row on this repo | done | example on a fixture repo: 4 facets, 4 basis pairs fresh; this repo: 2 facets, 31 pairs fresh |
| 3 | G2 | writer | server facets and tiers | scripts/knowledge-mcp.mjs | `--check` still exits 0; tools/list is map,search; a facet query names a row | done | `--check` ok: 2 tools, facets group, tier 1 names the scanner, tier 2 finds hashContent |
| 4 | G3 | writer | install and build skill | skills/mapping-repos/SKILL.md | check-skills passes; the trigger names install and build | done | check-skills ok; description names a first map, a partial map and an empty facet |
| 5 | G3 | writer | use skill | skills/navigating-repos/SKILL.md | check-skills passes; the trigger names map, search and re-scan | done | check-skills ok; order, tiers and the stale rule are in the body |
| 6 | G4 | writer | index and memory | AGENTS.md, knowledge/MAP.md, knowledge/adoption.md, knowledge/modules/repo-map.md | check-skills passes with 27 skills; MAP lists repo-map | done | check-skills ok - 27 skills; MAP has the repo-map row; adoption Verify names the scanner |

## Gates

| Gate | Result | Evidence |
| --- | --- | --- |
| plan | pass | exit test names the fixture, the zero-row failure and the 2-call query; groups have disjoint paths |
| protection | pass | L1, no push, no protected path; adoption Protected is none |
| evidence | pass | scanner `--check` ok with 8 gates, server `--check` ok with 0 stale, check-skills ok - 27 skills, verify 31/31 fresh |
| second-opinion | pass | author: deepseek-v4.1-flash; reviewer: spec-reviewer and quality-reviewer; verdict: ship with notes |
| report | pass | REPORT.md written; check-run ok |

## Decisions and assumptions

- Extend `knowledge-mcp.mjs`, do not add a second server | one install, one client entry, one owner of search | reversible: yes
- The scanner writes structure, the agent writes meaning | bounded pass, safe re-scan | reversible: yes
- A zero-row facet fails the scan | a silent empty page is the worst outcome | reversible: yes
- Slice 1 writes no prose and reads no model | the scanner is provable alone | reversible: yes

## Blocked

- none

## Retries

- none

## Review rounds

- round 1, code quality | block | 16 findings: 1 block, 7 major, 8 minor
- round 1 fixes | block closed | facet name and map path are contained; `verify` rejects interior `..` and a symlink that leaves the root; scan hashes raw bytes, so a non-UTF8 file stays fresh; the scanner uses the server's sha256 fallback when `.git` is absent; an unreadable source is `missing`, not a stack trace; tier 2 applies `code` and `ignore`, checks the `rg` status and reports `truncated`; the summary is keyed by file and match, not by line; config types are validated in both files; `[ab]` and a trailing `/` are supported; a 0-row facet warns; a broken config warns and the forced tier is reported; `limit` uses `Math.max`
- review evidence | `repo-map-scan --check` covers merge, non-UTF8, traversal, zero-row, non-git, a moved line, a duplicate match and an absent source; `knowledge-mcp --check` covers tier 2 scope, a broken config and a 0-row facet
- round 2, spec | block | 24 findings: 2 block, 5 major, 17 minor; the snapshot predated the three-column re-scan
- round 2 fixes | block closed | tier 0 indexes the configured map folder outside `knowledge/`; the facet pages were re-scanned to three columns; the summary key adds an ordinal, so two equal matches do not share a cell; the skills name the scanner by absolute path, so a target repo needs no install; tier 2 with `rg` applies `cap.aiFiles`, the 30 MB bound and `truncated`; the design text now says 27 skills, `workspace`, tier 0 only without a config, and a row range in `verify`; the two skills were corrected for the real `search` arguments, the configurable map folder and a hand-written `flows` page
- round 3, code quality | ship | F8 and NEW-1 to NEW-6 confirmed fixed on md5 scanner c3c2d383, server b8743165; no new defect; notes: the server's `splitRow` is not escape-aware, and only `countTableRows` reads facet rows
- round 3 evidence | `repo-map-scan --check` ok, `knowledge-mcp --check` ok with 0 stale, `verify` 31 of 31 fresh
