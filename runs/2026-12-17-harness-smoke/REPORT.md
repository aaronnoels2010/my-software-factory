# Harness smoke report

Generated: 2026-12-17T07:35:21.128Z
Factory root: `~/DEV/an-software-factory`

Prompt: Calculate the mean and median of 4, 8, 15, 16, 23, 42. Show the arithmetic and the result.

Expected: Chain `analyzing-data`; Outcome `answered`

## Summary

| Check | Result | Detail |
| --- | --- | --- |
| Session priming | PASS | digest, goal and todo context |
| MCP server | PASS | 17 tools, status call ok |
| opencode (opencode v2.5.1) | PASS | answered; analyzing-data; 47s |

Overall: PASS

## opencode

- Result: PASS
- Exit: 0
- Time: 46.9s
- Chain: analyzing-data
- Outcome: answered

Output:

~~~text
**Data:** 4, 8, 15, 16, 23, 42  
**Count:** 6 values

**Mean**
- Sum: 4 + 8 + 15 + 16 + 23 + 42 = **108**
- Mean: 108 ÷ 6 = **18**

**Median**
- Ordered data: 4, 8, 15, 16, 23, 42
- Middle two values: 15 and 16
- Median: (15 + 16) ÷ 2 = **15.5**

**Result:** Mean = **18**, Median = **15.5**

Verified with `python3` using `statistics.mean` and `statistics.median`; check passed.

Outcome: answered
Chain: analyzing-data
Tiers used: T1, 0 retries
Evidence: inline data 4, 8, 15, 16, 23, 42; python3 statistics check -> exit 0
Changed: none
Docs impact: none
Assumed: none
Blocked: none
Not verified: none
Learned: none
--- stderr ---
[0m
> build · deepseek-v4.1-flash
[0m→ [0mSkill "triaging-requests" 
> build · deepseek-v4.1-flash
[0m→ [0mRead ~/.factory/scripts/report-schema.json 
[0m→ [0mRead ~/.config/opencode/skills/triaging-requests/references/route-table.md 
[0m$ [0mnode ~/.factory/scripts/memory.mjs recall; node ~/.factory/scripts/goal.mjs list; node ~/.factory/scripts/todo.mjs list
No memory matched.
No goals.
No todos.
> build · deepseek-v4.1-flash
[0m→ [0mSkill "analyzing-data" 
> build · deepseek-v4.1-flash
[0m$ [0mpython3 - <<'PY'
import statistics
xs = [4, 8, 15, 16, 23, 42]
s = sum(xs)
n = len(xs)
mean = s / n
ys = sorted(xs)
median = (ys[n//2 - 1] + ys[n//2]) / 2
assert s == 108
assert mean == 18.0
assert median == 15.5
assert statistics.mean(xs) == mean
assert statistics.median(xs) == median
print(f"sorted={ys}")
print(f"sum={s}, n={n}, mean={mean}")
print(f"middle={ys[n//2 - 1]}, {ys[n//2]}, median={median}")
print("check=pass")
PY
sorted=[4, 8, 15, 16, 23, 42]
sum=108, n=6, mean=18.0
middle=15, 16, median=15.5
check=pass
> build · deepseek-v4.1-flash
[0m→ [0mRead ~/.factory/scripts/check-report.mjs 
> build · deepseek-v4.1-flash
[0m$ [0mnode ~/.factory/scripts/check-report.mjs <<'EOF'
Outcome: answered
Chain: analyzing-data
Tiers used: T1, 0 retries
Evidence: inline data 4, 8, 15, 16, 23, 42; python3 statistics check -> exit 0
Changed: none
Docs impact: none
Assumed: none
Blocked: none
Not verified: none
Learned: none
EOF
check-report: ok - stdin
> build · deepseek-v4.1-flash
~~~

