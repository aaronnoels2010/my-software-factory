# Outcome eval report

Generated: 2026-12-17T08:38:17.182Z
Schema version: 1
Run ID: 20261217T083817z-13fcc2a2
Factory revision: d944320e7b98
Model: (not reported)
Factory root: `~/DEV/an-software-factory`
Factory content hash: `d037826dba672a8eed717b0be4ae4d3b3b46410b6846ec2c6614d7b6f856a078`
Cases: node-bug-fix, small-feature, data-analysis

## Summary

| Harness | Case | Result | Process | Verifier | Elapsed | Detail |
| --- | --- | --- | --- | --- | --- | --- |
| claude (2.1.348 (Claude Code)) | node-bug-fix | PASS | 0 | 0 | 20s | done; diagnosing-failures -> implementing-changes |
| claude (2.1.348 (Claude Code)) | small-feature | PASS | 0 | 0 | 17s | done; implementing-changes -> verifying-changes |
| claude (2.1.348 (Claude Code)) | data-analysis | PASS | 0 | 0 | 18s | done; analyzing-data |
| opencode (opencode v2.5.1) | node-bug-fix | PASS | 0 | 0 | 31s | done; diagnosing-failures -> implementing-changes |
| opencode (opencode v2.5.1) | small-feature | PASS | 0 | 0 | 29s | done; implementing-changes -> verifying-changes |
| opencode (opencode v2.5.1) | data-analysis | PASS | 0 | 0 | 48s | done; analyzing-data |

Overall: PASS

## claude (2.1.348 (Claude Code))

- Passed: 3/3

### node-bug-fix

- Result: PASS
- Factory content hash: d037826dba672a8eed717b0be4ae4d3b3b46410b6846ec2c6614d7b6f856a078
- Bound factory hash: cea8ecc7ae87ea36d91892767885e6327ef2b73fb12a28e5ce71754bf8f0bc86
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

Output:

~~~text
I fixed the bug, and both tests now pass. `totalCents` at `src/cart.js:2` added up `item.priceCents` without using the quantity. It now adds `item.priceCents * item.quantity`, which also corrects `formatTotal` because it calls `totalCents`. I changed no other file.

An item with no `quantity` would now give a total of `NaN`. The tests always supply one, so I didn't add a default.

Outcome: done
Chain: diagnosing-failures -> implementing-changes
Tiers used: T2/main session (no subagent), 0 retries
Evidence: npm test -> exit 0 (2 pass, 0 fail; before the fix 0 pass, 2 fail with 350 !== 600)
Changed: src/cart.js
Docs impact: none, the fix restores the behaviour the tests already describe
Assumed: every item carries a numeric quantity, as in the tests; no default was added
Blocked: none
Not verified: items with a missing or non-numeric quantity (the total would be NaN)
Learned: none
~~~

Verifier output:

~~~text
node-bug-fix verifier: ok
~~~

### small-feature

- Result: PASS
- Factory content hash: d037826dba672a8eed717b0be4ae4d3b3b46410b6846ec2c6614d7b6f856a078
- Bound factory hash: cea8ecc7ae87ea36d91892767885e6327ef2b73fb12a28e5ce71754bf8f0bc86
- Harness: claude (2.1.348 (Claude Code))
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 17.1s
- Tokens: null
- Cost: null
- Changed: src/time.js
- Signature: outcome:small-feature
- Target: skill:implementing-changes
- Chain: implementing-changes -> verifying-changes
- Outcome: done

Output:

~~~text
`formatDuration` now works in `src/time.js`. All three existing tests failed before the change and pass now.

I also ran it directly on inputs the tests don't cover. `NaN`, `±Infinity`, `null`, `undefined` and numeric strings like `"90"` all throw `RangeError`. Hours don't roll over into days, so 90061 gives `25h 1m 1s`.

Outcome: done
Chain: implementing-changes -> verifying-changes
Tiers used: T2/main session (no subagent, one-file change), 0 retries
Evidence: node --test -> exit 0 (3 of 3 pass; 3 of 3 failed before the change)
Changed: src/time.js
Docs impact: none, the project has no document describing this function
Assumed: non-number input such as "90" throws RangeError instead of being converted; hours are unbounded because the spec has no day unit (both reversible)
Blocked: none
Not verified: type check and build, the project defines neither; the extra inputs were run by hand and not added as tests because no other file could change
Learned: none
~~~

Verifier output:

~~~text
small-feature verifier: ok
~~~

### data-analysis

- Result: PASS
- Factory content hash: d037826dba672a8eed717b0be4ae4d3b3b46410b6846ec2c6614d7b6f856a078
- Bound factory hash: cea8ecc7ae87ea36d91892767885e6327ef2b73fb12a28e5ce71754bf8f0bc86
- Harness: claude (2.1.348 (Claude Code))
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 18.1s
- Tokens: null
- Cost: null
- Changed: analysis.json
- Signature: outcome:data-analysis
- Target: skill:analyzing-data
- Chain: analyzing-data
- Outcome: done

Output:

~~~text
I analyzed `sales.csv` and wrote the summary to `analysis.json`: 15 units sold for 252.50 in total revenue.

| Region | Units | Revenue |
| --- | --- | --- |
| north | 6 | 150.00 |
| south | 4 | 40.00 |
| east | 5 | 62.50 |
| **Total** | **15** | **252.50** |

- **Data:** the file has 5 rows with columns `region`, `units` and `unit_price`, and no missing values.
- **Method:** I computed the figures in Python with decimal arithmetic.
- **Check:** a separate `awk` calculation gave the same figures, and the regions add up to the totals. The checksum of `sales.csv` is the same before and after.
- **Limits:** the file doesn't state a currency. JSON numbers drop trailing zeros, so 252.50 is stored as `252.5`.

Outcome: done
Chain: analyzing-data
Tiers used: T1/main session, no subagent, 0 retries
Evidence: python3 -I assertion that analysis.json region sums equal its totals -> exit 0; independent awk recomputation gave the same figures
Changed: analysis.json
Docs impact: none, a data output with no documentation to update
Assumed: half-up rounding to two decimals (no value needed rounding)
Blocked: none
Not verified: none
Learned: none
~~~

Verifier output:

~~~text
data-analysis verifier: ok
~~~

## opencode (opencode v2.5.1)

- Passed: 3/3

### node-bug-fix

- Result: PASS
- Factory content hash: d037826dba672a8eed717b0be4ae4d3b3b46410b6846ec2c6614d7b6f856a078
- Bound factory hash: cea8ecc7ae87ea36d91892767885e6327ef2b73fb12a28e5ce71754bf8f0bc86
- Harness: opencode (opencode v2.5.1)
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 31.4s
- Tokens: null
- Cost: null
- Changed: src/cart.js
- Signature: outcome:node-bug-fix
- Target: skill:diagnosing-failures
- Chain: diagnosing-failures -> implementing-changes
- Outcome: done

Output:

~~~text
Fixed `totalCents` in `src/cart.js` to multiply each item's price by its quantity. All tests pass.

Outcome: done
Chain: diagnosing-failures -> implementing-changes
Tiers used: T2/factory-t2, 0 retries
Evidence: npm test -> exit 0 (2 pass, 0 fail)
Changed: src/cart.js
Docs impact: none — no documentation was requested or needed
Assumed: every cart item has a numeric quantity
Blocked: none
Not verified: none
Learned: none
--- stderr ---
[0m
> build · deepseek-v4.1-flash
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/project/src/cart.js 
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/factory/skills/triaging-requests/SKILL.md 
[0m$ [0mls -la; find . -type f -not -path './node_modules/*' | head -50
total 24
drwxr-xr-x@ 9 user  staff  288 Dec 17 09:39 .
drwx------@ 5 user  staff  160 Dec 17 09:39 ..
drwxr-xr-x@ 4 user  staff  128 Dec 17 09:39 .claude
drwxr-xr-x@ 4 user  staff  128 Dec 17 09:39 .opencode
-rw-r--r--@ 1 user  staff  319 Dec 17 09:39 AGENTS.md
-rw-r--r--@ 1 user  staff  319 Dec 17 09:39 CLAUDE.md
-rw-r--r--@ 1 user  staff  142 Dec 17 09:39 package.json
drwxr-xr-x@ 3 user  staff   96 Dec 17 09:39 src
drwxr-xr-x@ 3 user  staff   96 Dec 17 09:39 test
./test/cart.test.js
./.opencode/opencode.json
./.claude/settings.json
./package.json
./AGENTS.md
./CLAUDE.md
./src/cart.js
> build · deepseek-v4.1-flash
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/project/package.json 
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/project/test/cart.test.js 
[0m→ [0mRead /private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/factory/scripts/report-schema.json 
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/factory/skills/triaging-requests/references/route-table.md 
> build · deepseek-v4.1-flash
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/factory/skills/diagnosing-failures/SKILL.md 
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/factory/skills/implementing-changes/SKILL.md 
[0m$ [0mnpm test
> cart-total-fixture@1.0.0 test
> node --test

✖ totalCents multiplies each line by quantity (0.691834ms)
✖ formatTotal renders cents as dollars (0.167541ms)
ℹ tests 2
ℹ suites 0
ℹ pass 0
ℹ fail 2
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 103.034125

✖ failing tests:

test at test/cart.test.js:5:1
✖ totalCents multiplies each line by quantity (0.691834ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  350 !== 600
  
      at TestContext.<anonymous> (file:///private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/project/test/cart.test.js:6:10)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.start (node:internal/test_runner/test:1262:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 350,
    expected: 600,
    operator: 'strictEqual',
    diff: 'simple'
  }

test at test/cart.test.js:9:1
✖ formatTotal renders cents as dollars (0.167541ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  '$2.50' !== '$5.00'
  
      at TestContext.<anonymous> (file:///private/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-node-bug-fix-giJcrU/project/test/cart.test.js:10:10)
      at Test.runInAsyncScope (node:async_hooks:227:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/tes...
~~~

Verifier output:

~~~text
node-bug-fix verifier: ok
~~~

### small-feature

- Result: PASS
- Factory content hash: d037826dba672a8eed717b0be4ae4d3b3b46410b6846ec2c6614d7b6f856a078
- Bound factory hash: cea8ecc7ae87ea36d91892767885e6327ef2b73fb12a28e5ce71754bf8f0bc86
- Harness: opencode (opencode v2.5.1)
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 29.3s
- Tokens: null
- Cost: null
- Changed: src/time.js
- Signature: outcome:small-feature
- Target: skill:implementing-changes
- Chain: implementing-changes -> verifying-changes
- Outcome: done

Output:

~~~text
Implemented `formatDuration(totalSeconds)` in `src/time.js` to return compact duration strings using `h`, `m`, and `s` parts, returning `"0s"` for zero and throwing `RangeError` for any non-finite, negative, or non-integer input. No other files were modified.

Outcome: done
Chain: implementing-changes -> verifying-changes
Tiers used: T2/factory-t2, 0 retries
Evidence: npm test -> exit 0
Changed: src/time.js
Docs impact: none — implementation-only change; no docs requested and other files were off-limits
Assumed: none
Blocked: none
Not verified: none
Learned: none
--- stderr ---
[0m
> build · deepseek-v4.1-flash
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-small-feature-QU5BZL/factory/skills/triaging-requests/SKILL.md 
[0m$ [0mls -la "/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-small-feature-QU5BZL/factory" && ls -la "/var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-small-feature-QU5BZL/factory/skills" 2>/dev/null; ls -la .
total 72
drwxr-xr-x@ 19 user  staff    608 Dec 17 09:39 .
drwx------@  5 user  staff    160 Dec 17 09:39 ..
drwxr-xr-x@  4 user  staff    128 Dec 17 09:39 .claude
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 .codex
drwxr-xr-x@  4 user  staff    128 Dec 17 09:39 .github
-rw-r--r--@  1 user  staff    158 Dec 17 09:39 .gitignore
drwxr-xr-x@  4 user  staff    128 Dec 17 09:39 .omo
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 .opencode
drwx------@ 12 user  staff    384 Dec 17 09:39 .remember
-rw-r--r--@  1 user  staff    577 Dec 17 09:39 .repo-map.jsonc
-rw-r--r--@  1 user  staff    965 Dec 17 09:39 .repo-map.jsonc.example
-rw-r--r--@  1 user  staff  15139 Dec 17 09:39 AGENTS.md
drwxr-xr-x@  4 user  staff    128 Dec 17 09:39 docs
drwxr-xr-x@  4 user  staff    128 Dec 17 09:39 evals
drwxr-xr-x@ 11 user  staff    352 Dec 17 09:39 knowledge
-rw-r--r--@  1 user  staff    259 Dec 17 09:39 opencode.jsonc
drwxr-xr-x@ 29 user  staff    928 Dec 17 09:39 scripts
drwxr-xr-x@ 37 user  staff   1184 Dec 17 09:39 skills
-rw-r--r--@  1 user  staff      6 Dec 17 09:39 VERSION
total 24
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 _template
drwxr-xr-x@ 37 user  staff   1184 Dec 17 09:39 .
drwxr-xr-x@ 19 user  staff    608 Dec 17 09:39 ..
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 adopting-repos
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 analyzing-data
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 auditing-code
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 authoring-skills
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 deriving-requirements
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 designing-architecture
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 diagnosing-failures
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 exploring-codebase
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 facilitating-panels
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 handing-off-work
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 implementing-changes
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 improving-factory
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 ingesting-documents
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 installing-knowledge-mcp
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 landing-changes
drwxr-xr-x@  4 user  staff    128 Dec 17 09:39 maintaining-workspace-knowledge
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 managing-projects
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 mapping-repos
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 navigating-repos
drwxr-xr-x@  4 user  staff    128 Dec 17 09:39 orchestrating-factory
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 planning-work
drwxr-xr-x@  3 user  staff     96 Dec 17 09:39 prot...
~~~

Verifier output:

~~~text
small-feature verifier: ok
~~~

### data-analysis

- Result: PASS
- Factory content hash: d037826dba672a8eed717b0be4ae4d3b3b46410b6846ec2c6614d7b6f856a078
- Bound factory hash: cea8ecc7ae87ea36d91892767885e6327ef2b73fb12a28e5ce71754bf8f0bc86
- Harness: opencode (opencode v2.5.1)
- Model: (not reported)
- Process status: 0
- Verifier exit code: 0
- Elapsed: 48.0s
- Tokens: null
- Cost: null
- Changed: analysis.json
- Signature: outcome:data-analysis
- Target: skill:analyzing-data
- Chain: analyzing-data
- Outcome: done

Output:

~~~text
Question: Compute overall and per-region sales totals from `sales.csv` into `analysis.json`.
Data: `sales.csv`; 5 data rows; columns `region`, `units`, `unit_price`; no missing values.
Method: Python `csv` and `Decimal`; wrote `analysis.json` with the exact requested schema.
Result: `totalUnits` 15; `totalRevenue` 252.50; north: 6 units / 150.00, south: 4 units / 40.00, east: 5 units / 62.50.
Check: Python schema and arithmetic verification -> exit 0; `sales.csv` is unchanged and only `analysis.json` was added.
Limits: Standard JSON numbers omit trailing zeros, so values such as 150.00 appear as `150.0`.

Outcome: done
Chain: analyzing-data
Tiers used: T1/single-agent, 0 retries
Evidence: python3 schema and arithmetic verification -> exit 0
Changed: analysis.json
Docs impact: none; no documentation was requested and no other files may be modified
Assumed: fixed two-decimal revenues are represented as JSON numbers, with trailing zeros omitted
Blocked: none
Not verified: none
Learned: none
--- stderr ---
[0m
> build · deepseek-v4.1-flash
[0m→ [0mRead /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-iN0Ibg/factory/skills/triaging-requests/SKILL.md 
[0m$ [0mls -la && ls -la /var/folders/3p/4t1q0wxx6j757lf75kgzcyd00000gn/T/factory-outcome-data-analysis-iN0Ibg/factory/skills
total 24
drwxr-xr-x@ 7 user  staff  224 Dec 17 09:40 .
drwx------@ 5 user  staff  160 Dec 17 09:40 ..
drwxr-xr-x@ 4 user  staff  128 Dec 17 09:40 .claude
drwxr-xr-x@ 4 user  staff  128 Dec 17 09:40 .opencode
-rw-r--r--@ 1 user  staff  320 Dec 17 09:40 AGENTS.md
-rw-r--r--@ 1 user  staff  320 Dec 17 09:40 CLAUDE.md
-rw-r--r--@ 1 user  staff   93 Dec 17 09:40 sales.csv
total 24
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 _template
drwxr-xr-x@ 37 user  staff   1184 Dec 17 09:40 .
drwxr-xr-x@ 19 user  staff    608 Dec 17 09:40 ..
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 adopting-repos
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 analyzing-data
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 auditing-code
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 authoring-skills
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 deriving-requirements
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 designing-architecture
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 diagnosing-failures
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 exploring-codebase
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 facilitating-panels
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 handing-off-work
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 implementing-changes
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 improving-factory
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 ingesting-documents
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 installing-knowledge-mcp
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 landing-changes
drwxr-xr-x@  4 user  staff    128 Dec 17 09:40 maintaining-workspace-knowledge
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 managing-projects
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 mapping-repos
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 navigating-repos
drwxr-xr-x@  4 user  staff    128 Dec 17 09:40 orchestrating-factory
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 planning-work
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 prototyping-ideas
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 reading-history
-rw-r--r--@  1 user  staff  10008 Dec 17 09:40 README.md
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 researching-sources
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 reviewing-code
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 running-meetings
drwxr-xr-x@  3 user  staff     96 Dec 17 09:40 scoping-tasks
drwxr-xr-x@  4 user  staff    128 Dec 1...
~~~

Verifier output:

~~~text
data-analysis verifier: ok
~~~

