# Report: 20261208-new-skills

Goal:        an unattended run can route a request and finish it without a
             person answering a question
Type:        feature
Level:       L1
Phase reached: report
Slices:       7/8 -> done, 1 blocked (verifying-ui, no browser)
Evidence:    node scripts/check-skills.mjs -> ok, 24 skills
             cold run diagnosing-failures -> cause at parse.mjs:2, test red then green
             cold run reading-history -> d1a23ad found past a format and a rename
             cold run researching-sources -> 4.2.0 cited, stale doc rejected
             cold run landing-changes -> shared index.mjs serialized, node check.mjs ok
             validator probe -> unindexed skill exits 1, clean tree exits 0
             second opinion -> 13 findings, all fixed, verdict ship with notes
Assumptions: diagnosing-failures added as a sixth skill, because the library must
             work in every harness and the only diagnosis skill lives in one
             route table kept as a reference file, not in the skill body
             a UI slice with no browser stays blocked rather than claimed done
Blocked:     verifying-ui -> no browser fixture -> a repo with a runnable page
Shipped:     skills/triaging-requests (skill and route table)
             skills/diagnosing-failures, reading-history, researching-sources,
             verifying-ui, landing-changes
             index check in scripts/check-skills.mjs, link scan over every
             reference file
             AGENTS.md, skills/README.md, run-record and planning-work wiring
             knowledge: decision 0004, MAP, adoption, journal
Cost:        9 agents started (6 cold runs, 2 review rounds, this author);
             4 retries, all from review findings
Curated:     journal has 7 new lines; pages not yet folded by a curator
Not verified: verifying-ui has no cold run; no browser was available
             the Copilot path was checked with `copilot skill list`; VS Code
             Copilot was not run
             no push was made, so the remote copy is one commit behind
