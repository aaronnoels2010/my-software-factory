# Outcome eval report

Generated: 2026-12-17T08:18:34.010Z
Schema version: 1
Run ID: 20261217T081834z-828f9167
Factory revision: d944320e7b98
Model: (not reported)
Factory root: `~/DEV/an-software-factory`
Factory content hash: `dabd1bf9208d03d00703860616d48eaaa287dbff5d8dee19e08f6e8164138a6f`
Cases: node-bug-fix, small-feature, data-analysis

## Summary

| Harness | Case | Result | Process | Verifier | Elapsed | Detail |
| --- | --- | --- | --- | --- | --- | --- |
| claude (2.1.348 (Claude Code)) | node-bug-fix | FAIL | 0 | 0 | 20s | selected factory content changed during the run |
| claude (2.1.348 (Claude Code)) | small-feature | FAIL | 0 | 0 | 23s | selected factory content changed during the run |
| claude (2.1.348 (Claude Code)) | data-analysis | FAIL | 0 | 0 | 22s | selected factory content changed during the run |
| opencode (opencode v2.5.1) | node-bug-fix | FAIL | 0 | 0 | 25s | selected factory content changed during the run |
| opencode (opencode v2.5.1) | small-feature | FAIL | 0 | 0 | 19s | selected factory content changed during the run |
| opencode (opencode v2.5.1) | data-analysis | FAIL | 0 | 0 | 40s | selected factory content changed during the run |

Overall: FAIL

## claude (2.1.348 (Claude Code))

- Passed: 0/3

### node-bug-fix

- Result: FAIL
- Factory content hash: dabd1bf9208d03d00703860616d48eaaa287dbff5d8dee19e08f6e8164138a6f
- Bound factory hash: dabd1bf9208d03d00703860616d48eaaa287dbff5d8dee19e08f6e8164138a6f
- Harness: claude (2.1.348 (Claude Code))
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 19.7s
- Tokens: null
- Cost: null
- Changed: src/cart.js
- Signature: outcome:node-bug-fix
- Target: skill:diagnosing-failures
- Chain: diagnosing-failures -> implementing-changes
- Outcome: done

Problems:
- selected factory content changed during the run

Output:

~~~text
I fixed the bug: the cart total now counts each item's quantity, and both tests pass (both failed before the change).

`totalCents` was adding up `item.priceCents` alone. At `src/cart.js:2` it now adds `item.priceCents * item.quantity`. `formatTotal` uses `totalCents`, so the displayed total is now right too. File checksums confirm that only `src/cart.js` changed.

An item with no `quantity` would now make the total `NaN`. The tests always supply a quantity, so I didn't add a default.

```text
Outcome: done
Chain: diagnosing-failures -> implementing-changes
Tiers used: T2/main session (no subagent), 0 retries
Evidence: npm test -> exit 0 (2 of 2 pass; both failed before the fix); cause at src/cart.js:2
Changed: src/cart.js
Docs impact: none, because the function signatures are unchanged and no document describes the total
Assumed: every item has a numeric quantity, as in the tests
Blocked: none
Not verified: items with a missing or non-numeric quantity
Learned: none
```
~~~

Verifier output:

~~~text
node-bug-fix verifier: ok
~~~

### small-feature

- Result: FAIL
- Factory content hash: dabd1bf9208d03d00703860616d48eaaa287dbff5d8dee19e08f6e8164138a6f
- Bound factory hash: a3c553ed03c5f2a41f683d7308a9553f89720a9ead2e21a66786d7447493841e
- Harness: claude (2.1.348 (Claude Code))
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 23.3s
- Tokens: null
- Cost: null
- Changed: src/time.js
- Signature: outcome:small-feature
- Target: skill:implementing-changes
- Chain: implementing-changes -> verifying-changes
- Outcome: done

Problems:
- selected factory content changed during the run

Output:

~~~text
I implemented `formatDuration` in `src/time.js`, and all 3 existing tests now pass; they all failed before the change. I changed no other file.

- **Extra checks:** I also ran some cases the tests don't cover. `3605` gives `"1h 5s"` and `7260` gives `"2h 1m"`. `NaN`, `Infinity`, `null`, `undefined` and the string `"5"` all throw `RangeError`.
- **Long durations:** hours are the largest unit, so `90000` gives `"25h"` rather than rolling over into days.

Outcome: done
Chain: implementing-changes -> verifying-changes
Tiers used: one slice: T2/main session (no subagent), 0 retries
Evidence: npm test -> exit 0 (3 of 3 pass; 0 of 3 before the change)
Changed: src/time.js
Docs impact: none, because the project has no document describing formatDuration
Assumed: hours are not rolled into days (90000 -> "25h"); numeric strings and BigInt are rejected with RangeError
Blocked: none
Not verified: type check and build, because the project defines neither
Learned: none
~~~

Verifier output:

~~~text
small-feature verifier: ok
~~~

### data-analysis

- Result: FAIL
- Factory content hash: dabd1bf9208d03d00703860616d48eaaa287dbff5d8dee19e08f6e8164138a6f
- Bound factory hash: 19553cb8f7ff5d2490c6fbe93d2537bde6cb6370d517f825779f240229dc21d3
- Harness: claude (2.1.348 (Claude Code))
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 21.5s
- Tokens: null
- Cost: null
- Changed: analysis.json
- Signature: outcome:data-analysis
- Target: skill:analyzing-data
- Chain: analyzing-data
- Outcome: done

Problems:
- selected factory content changed during the run

Output:

~~~text
I wrote `analysis.json` with the three keys you specified. A separate `awk` recomputation from `sales.csv` gives the same numbers.

| Region | Units | Revenue |
| --- | --- | --- |
| north | 6 | 150.00 |
| south | 4 | 40.00 |
| east | 5 | 62.50 |
| **Total** | **15** | **252.50** |

- **Data:** `sales.csv` has 5 rows and 3 columns (`region`, `units`, `unit_price`), with no missing values. Its checksum is the same before and after the run.
- **Method:** a Python script summed the rows using exact decimal arithmetic and rounded revenue to two decimals at the end.
- **Number format:** revenue is stored as JSON numbers, so 252.50 appears as `252.5` and 150.00 as `150.0`.

Outcome: done
Chain: analyzing-data
Tiers used: T1/main session, no subagent, 0 retries
Evidence: awk recomputation of sales.csv compared with analysis.json for equality -> exit 0
Changed: analysis.json
Docs impact: none, the request was for a data file only
Assumed: revenue stored as JSON numbers rather than strings; factory goal, todo and memory records skipped because no other file may be modified
Blocked: none
Not verified: none
Learned: none
~~~

Verifier output:

~~~text
data-analysis verifier: ok
~~~

## opencode (opencode v2.5.1)

- Passed: 0/3

### node-bug-fix

- Result: FAIL
- Factory content hash: dabd1bf9208d03d00703860616d48eaaa287dbff5d8dee19e08f6e8164138a6f
- Bound factory hash: 19553cb8f7ff5d2490c6fbe93d2537bde6cb6370d517f825779f240229dc21d3
- Harness: opencode (opencode v2.5.1)
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 25.1s
- Tokens: null
- Cost: null
- Changed: src/cart.js
- Signature: outcome:node-bug-fix
- Target: skill:diagnosing-failures
- Chain: diagnosing-failures -> implementing-changes
- Outcome: done

Problems:
- selected factory content changed during the run

Output:

~~~text
Fixed `totalCents` in `src/cart.js` to multiply each item's `priceCents` by its `quantity` (defaulting to 1 if absent). Only `src/cart.js` was changed.

Outcome: done
Chain: diagnosing-failures -> implementing-changes
Tiers used: T2, 0 retries
Evidence: `npm test` -> exit 0 (2 tests passed)
Changed: `src/cart.js`
Docs impact: none; bug fix only, no docs requested or affected
Assumed: missing `quantity` defaults to 1; reversible: yes
Blocked: none
Not verified: none
Learned: none
--- stderr ---
[0m
> build · deepseek-v4.1-flash
[0m$ [0mls -la /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-gMYjFN/factory && cat /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-gMYjFN/factory/skills/triaging-requests/SKILL.md 2>/dev/null
total 72
drwxr-xr-x@ 19 user  staff    608 Dec 17 09:19 .
drwx------@  5 user  staff    160 Dec 17 09:19 ..
drwxr-xr-x@  4 user  staff    128 Dec 17 09:19 .claude
drwxr-xr-x@  3 user  staff     96 Dec 17 09:19 .codex
drwxr-xr-x@  4 user  staff    128 Dec 17 09:19 .github
-rw-r--r--@  1 user  staff    158 Dec 17 09:19 .gitignore
drwxr-xr-x@  3 user  staff     96 Dec 17 09:19 .omo
drwxr-xr-x@  3 user  staff     96 Dec 17 09:19 .opencode
drwx------@ 12 user  staff    384 Dec 17 09:19 .remember
-rw-r--r--@  1 user  staff    577 Dec 17 09:19 .repo-map.jsonc
-rw-r--r--@  1 user  staff    965 Dec 17 09:19 .repo-map.jsonc.example
-rw-r--r--@  1 user  staff  15139 Dec 17 09:19 AGENTS.md
drwxr-xr-x@  4 user  staff    128 Dec 17 09:19 docs
drwxr-xr-x@  6 user  staff    192 Dec 17 09:19 evals
drwxr-xr-x@ 11 user  staff    352 Dec 17 09:19 knowledge
-rw-r--r--@  1 user  staff    259 Dec 17 09:19 opencode.jsonc
drwxr-xr-x@ 28 user  staff    896 Dec 17 09:19 scripts
drwxr-xr-x@ 37 user  staff   1184 Dec 17 09:19 skills
-rw-r--r--@  1 user  staff      6 Dec 17 09:19 VERSION
---
name: triaging-requests
description: Classifies an incoming request that has no plan and no named skill, selects the skill chain, the model tier, the expected outcome and the mode, and starts on a recorded assumption instead of asking a question. Use when a request arrives with no plan, when its owner is absent, or when no one can answer a clarification.
---

# Triaging requests

Every request leaves with a chain, a tier, an exit test and a mode. The route
table is the memory: the same kind of request gets the same approach.

Track this checklist:

```text
- [ ] 1. Memory recalled; deliverable named: an answer, an artefact or an act
- [ ] 2. Open goals and todos listed; goal and new todos added for multi-step work
- [ ] 3. Route table read; chain, tier and outcome taken from its row
- [ ] 4. Unknowns split into assume and block
- [ ] 5. Mode chosen: assisted or unattended
- [ ] 6. Work started, or answer returned with evidence
- [ ] 7. Durable facts remembered or corrected, large output stored, goal and todos updated or closed
```

1. Read the request once. Recall durable memory first: the `recall` MCP tool, `~/.factory/memory/digest.md`, or `node scripts/memory.mjs recall`. List open goals and todos for the project folder with `goal_list` and `todo_list`, or `node scripts/goal.mjs list` and `node scripts/todo.mjs list`. Write one line: who gets what, and whether that is an answer, an artefact or an act. If you cannot name a deliverable, route to [scoping-tasks](../scoping-tasks/SKILL.md).
2. Open and read [the route table](references/route-table.md) before answering. Match the request against its rows: the person's words first, then the artefact. Take the row's chain, tier and outcome. A question still takes its row's skill chain. When no row fits, compose the chain from the single-job skills in the order the deliverable needs, and record `Route: composed` with the reason. Do not stretch the nearest row over a job it does not cover.
3. Split every unknown into...
~~~

Verifier output:

~~~text
node-bug-fix verifier: ok
~~~

### small-feature

- Result: FAIL
- Factory content hash: dabd1bf9208d03d00703860616d48eaaa287dbff5d8dee19e08f6e8164138a6f
- Bound factory hash: 19553cb8f7ff5d2490c6fbe93d2537bde6cb6370d517f825779f240229dc21d3
- Harness: opencode (opencode v2.5.1)
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 18.5s
- Tokens: null
- Cost: null
- Changed: src/time.js
- Signature: outcome:small-feature
- Target: skill:implementing-changes
- Chain: implementing-changes -> verifying-changes
- Outcome: done

Problems:
- selected factory content changed during the run

Output:

~~~text
Implemented `formatDuration` in `src/time.js` with `RangeError` validation for non-integer, negative, and non-finite input, compact `h m s` formatting, and `"0s"` handling.

Outcome: done
Chain: implementing-changes -> verifying-changes
Tiers used: T2/factory-t2, 0 retries
Evidence: npm test -> exit 0
Changed: src/time.js
Docs impact: none (no docs requested; single-file implementation)
Assumed: none
Blocked: none
Not verified: none
Learned: none
--- stderr ---
[0m
> build · deepseek-v4.1-flash
[0m$ [0mls -la /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-small-feature-WgTgay/factory && cat /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-small-feature-WgTgay/factory/skills/triaging-requests/SKILL.md
total 72
drwxr-xr-x@ 19 user  staff    608 Dec 17 09:20 .
drwx------@  5 user  staff    160 Dec 17 09:20 ..
drwxr-xr-x@  4 user  staff    128 Dec 17 09:20 .claude
drwxr-xr-x@  3 user  staff     96 Dec 17 09:20 .codex
drwxr-xr-x@  4 user  staff    128 Dec 17 09:20 .github
-rw-r--r--@  1 user  staff    158 Dec 17 09:20 .gitignore
drwxr-xr-x@  3 user  staff     96 Dec 17 09:20 .omo
drwxr-xr-x@  3 user  staff     96 Dec 17 09:20 .opencode
drwx------@ 12 user  staff    384 Dec 17 09:20 .remember
-rw-r--r--@  1 user  staff    577 Dec 17 09:20 .repo-map.jsonc
-rw-r--r--@  1 user  staff    965 Dec 17 09:20 .repo-map.jsonc.example
-rw-r--r--@  1 user  staff  15139 Dec 17 09:20 AGENTS.md
drwxr-xr-x@  4 user  staff    128 Dec 17 09:20 docs
drwxr-xr-x@  6 user  staff    192 Dec 17 09:20 evals
drwxr-xr-x@ 11 user  staff    352 Dec 17 09:20 knowledge
-rw-r--r--@  1 user  staff    259 Dec 17 09:20 opencode.jsonc
drwxr-xr-x@ 28 user  staff    896 Dec 17 09:20 scripts
drwxr-xr-x@ 37 user  staff   1184 Dec 17 09:20 skills
-rw-r--r--@  1 user  staff      6 Dec 17 09:20 VERSION
---
name: triaging-requests
description: Classifies an incoming request that has no plan and no named skill, selects the skill chain, the model tier, the expected outcome and the mode, and starts on a recorded assumption instead of asking a question. Use when a request arrives with no plan, when its owner is absent, or when no one can answer a clarification.
---

# Triaging requests

Every request leaves with a chain, a tier, an exit test and a mode. The route
table is the memory: the same kind of request gets the same approach.

Track this checklist:

```text
- [ ] 1. Memory recalled; deliverable named: an answer, an artefact or an act
- [ ] 2. Open goals and todos listed; goal and new todos added for multi-step work
- [ ] 3. Route table read; chain, tier and outcome taken from its row
- [ ] 4. Unknowns split into assume and block
- [ ] 5. Mode chosen: assisted or unattended
- [ ] 6. Work started, or answer returned with evidence
- [ ] 7. Durable facts remembered or corrected, large output stored, goal and todos updated or closed
```

1. Read the request once. Recall durable memory first: the `recall` MCP tool, `~/.factory/memory/digest.md`, or `node scripts/memory.mjs recall`. List open goals and todos for the project folder with `goal_list` and `todo_list`, or `node scripts/goal.mjs list` and `node scripts/todo.mjs list`. Write one line: who gets what, and whether that is an answer, an artefact or an act. If you cannot name a deliverable, route to [scoping-tasks](../scoping-tasks/SKILL.md).
2. Open and read [the route table](references/route-table.md) before answering. Match the request against its rows: the person's words first, then the artefact. Take the row's chain, tier and outcome. A question still takes its row's skill chain. When no row fits, compose the chain from the single-job skills in the order the deliverable needs, and record `Route: composed` with the reason. Do not stretch the nearest row over a job it does not cover.
3. Split every unknown into two lists. Assume: naming, file placement,...
~~~

Verifier output:

~~~text
small-feature verifier: ok
~~~

### data-analysis

- Result: FAIL
- Factory content hash: dabd1bf9208d03d00703860616d48eaaa287dbff5d8dee19e08f6e8164138a6f
- Bound factory hash: 19553cb8f7ff5d2490c6fbe93d2537bde6cb6370d517f825779f240229dc21d3
- Harness: opencode (opencode v2.5.1)
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 40.3s
- Tokens: null
- Cost: null
- Changed: analysis.json
- Signature: outcome:data-analysis
- Target: skill:analyzing-data
- Chain: analyzing-data
- Outcome: done

Problems:
- selected factory content changed during the run

Output:

~~~text
Question: Total units, total revenue (`units * unit_price`), and per-region units/revenue from `sales.csv`, written to `analysis.json`.

Data: `sales.csv` — 5 rows, columns `region, units, unit_price`; no missing values.

Method: Python `csv.DictReader` + `Decimal` aggregation, written to `analysis.json`; independently recomputed with Node.

Result:
- `totalUnits`: 15
- `totalRevenue`: 252.50
- `byRegion`: north — 6 units, 150.00; south — 4 units, 40.00; east — 5 units, 62.50

Check: Independent Node recomputation matched totals and exact JSON key structure — pass. `sales.csv` checksum unchanged.

Limits: none; dataset is small but complete.

```json
{
  "totalUnits": 15,
  "totalRevenue": 252.5,
  "byRegion": {
    "north": { "units": 6, "revenue": 150.0 },
    "south": { "units": 4, "revenue": 40.0 },
    "east": { "units": 5, "revenue": 62.5 }
  }
}
```

Outcome: done
Chain: analyzing-data
Tiers used: T1/factory-t1, 0 retries
Evidence: node independent recompute and exact-key check on analysis.json -> exit 0; check-report.mjs -> exit 0; sales.csv sha256 unchanged (d19fbc28f6c6e9361fc614ca9c1d39b098a3f5e462c6b4033bbe5bfee50b14e1)
Changed: analysis.json
Docs impact: none; no documentation was requested
Assumed: sales.csv has a header row and standard CSV formatting; revenue values rounded to two decimals | reversible: yes
Blocked: none
Not verified: none
Learned: none
--- stderr ---
[0m
> build · deepseek-v4.1-flash
[0m$ [0mcat /private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/project/sales.csv 2>&1 | head -50
region,units,unit_price
north,4,25.00
south,3,10.00
north,2,25.00
east,5,12.50
south,1,10.00
[0m$ [0mls -la /private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/skills/triaging-requests/ 2>&1; ls -la /private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/project/
total 16
drwxr-xr-x@  4 user  staff   128 Dec 17 09:20 .
drwxr-xr-x@ 37 user  staff  1184 Dec 17 09:20 ..
drwxr-xr-x@  3 user  staff    96 Dec 17 09:20 references
-rw-r--r--@  1 user  staff  6936 Dec 17 09:20 SKILL.md
total 24
drwxr-xr-x@ 7 user  staff  224 Dec 17 09:20 .
drwx------@ 5 user  staff  160 Dec 17 09:20 ..
drwxr-xr-x@ 4 user  staff  128 Dec 17 09:20 .claude
drwxr-xr-x@ 4 user  staff  128 Dec 17 09:20 .opencode
-rw-r--r--@ 1 user  staff  320 Dec 17 09:20 AGENTS.md
-rw-r--r--@ 1 user  staff  320 Dec 17 09:20 CLAUDE.md
-rw-r--r--@ 1 user  staff   93 Dec 17 09:20 sales.csv
> build · deepseek-v4.1-flash
[0m→ [0mRead /private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/skills/triaging-requests/SKILL.md 
[0m$ [0mfind /private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory -maxdepth 3 2>&1 | head -80
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/evals
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/evals/README.md
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/evals/outcome-golden.json
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/evals/routing-golden.json
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/evals/fixtures
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/evals/fixtures/node-bug-fix
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/evals/fixtures/verifiers
/private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-r0KWa3/factory/evals/f...
~~~

Verifier output:

~~~text
data-analysis verifier: ok
~~~

