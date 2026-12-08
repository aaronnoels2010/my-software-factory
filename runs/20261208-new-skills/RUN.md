# Run 20261208-new-skills

Phase:   review
Started: 2026-12-08 14:40
Level:   L1

## Slices

| # | Group | Role | Slice | Files | Check | Status | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | G1 | writer | route the request | skills/triaging-requests | cold run returns a chain, a tier and a block list | done | cold run: chain T2, CSV item blocked, no question asked; one wording defect fixed |
| 2 | G1 | writer | diagnose a failure | skills/diagnosing-failures/SKILL.md | cold run names the cause and proves red then green | done | cause at parse.mjs:2, new test failed before and passed after |
| 3 | G2 | writer | read the history | skills/reading-history/SKILL.md | cold run finds the introducing commit past a format and a rename | done | d1a23ad found; format and rename reported as no behaviour change |
| 4 | G2 | writer | pin an outside source | skills/researching-sources/SKILL.md | cold run pins the version and rejects the stale doc | done | 4.2.0 cited; docs/fake-lib.md rejected as stale |
| 5 | G3 | writer | prove a UI change | skills/verifying-ui/SKILL.md | cold run on a real page | blocked | no browser fixture in this run; contract checked only, skill unproven |
| 6 | G3 | writer | land the slices | skills/landing-changes/SKILL.md | cold run lands two branches on one green check | done | shared index.mjs detected and serialized; node check.mjs ok |
| 7 | G4 | writer | guard the index | scripts/check-skills.mjs, AGENTS.md, skills/README.md | validator fails on an unindexed skill | done | probe folder removed: exit 1, then exit 0 after removal |
| 8 | G4 | writer | wire the loop | skills/orchestrating-factory/SKILL.md, skills/planning-work/SKILL.md, skills/orchestrating-factory/references/run-record.md | every relative link resolves | done | check-skills.mjs ok on 24 skills |

## Gates

| Gate | Result | Evidence |
| --- | --- | --- |
| plan | pass | brief has an exit test; groups G1 to G4 have disjoint writer paths |
| protection | pass | no protected path, no secret, no push; level L1 |
| evidence | pass | six cold runs and one validator probe; verifying-ui reported unproven |
| second-opinion | pass | author: deepseek-v4.1-flash; reviewer: cold-review-agent; verdict: ship with notes; 13 findings fixed |
| report | pass | REPORT.md written; node scripts/check-run.mjs ok |

## Decisions and assumptions

- Added diagnosing-failures as a sixth skill | the library is harness-neutral and the only diagnosis skill lives in one harness | reversible: yes
- Route table kept as a reference file, not in the skill body | one page, one row per job, cheaper to review | reversible: yes
- A blocked UI slice stays blocked | a page check needs a browser, and this run has none | reversible: yes

## Blocked

- verifying-ui | no browser fixture | a repo with a runnable page and a browser

## Retries

- triaging-requests | attempt 1 | cold run read only SKILL.md and invented the chain; route table made readable, fallback rule added
- triaging-requests | attempt 2 | step 4 wording blocked the code read; sentence narrowed to the page-answer case
