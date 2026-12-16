# Harness smoke report

Generated: 2026-12-15T14:03:07.299Z
Factory root: `/Users/aaron.noels/DEV/an-software-factory`

Prompt: Calculate the mean and median of 4, 8, 15, 16, 23, 42. Show the arithmetic and the result.

Expected: Chain `analyzing-data`; Outcome `answered`

## Summary

| Check | Result | Detail |
| --- | --- | --- |
| Session priming | PASS | digest, goal and todo context |
| MCP server | PASS | 17 tools, status call ok |
| claude (2.1.347 (Claude Code)) | PASS | answered; analyzing-data; 19s |
| opencode (opencode v2.5.1) | PASS | answered; analyzing-data; 15s |
| copilot (GitHub Copilot CLI 1.0.127.) | PASS | answered; analyzing-data; 47s |

Overall: PASS

## claude

- Result: PASS
- Exit: 0
- Time: 18.5s
- Chain: analyzing-data
- Outcome: answered

Output:

~~~text
**The mean is 18. The median is 15.5.**

**Mean**

1. Add the values: 4 + 8 + 15 + 16 + 23 + 42 = 108.
2. Count the values: 6.
3. Divide the sum by the count: 108 ÷ 6 = **18**.

**Median**

1. Put the values in order: 4, 8, 15, 16, 23, 42. They are already in order.
2. The count is even, so use the two middle values: 15 and 16.
3. Calculate their average: (15 + 16) ÷ 2 = 31 ÷ 2 = **15.5**.

**Check:** The Python `statistics` module gave the same results.

```text
Outcome:       answered
Chain:         analyzing-data
Tiers used:    T1/main session, 0 retries
Evidence:      python3 -I statistics.mean and statistics.median -> exit 0 (sum 108, count 6, mean 18, median 15.5)
Changed:       none
Docs impact:   none, because no file changed
Assumed:       none
Blocked:       none
Not verified:  none
Learned:       none
```
~~~

## opencode

- Result: PASS
- Exit: 0
- Time: 15.4s
- Chain: analyzing-data
- Outcome: answered

Output:

~~~text
Mean = 18, median = 15.5 — showing the arithmetic and checking the factory result format.
Computed sum 108 (mean 18) and median 15.5 in code. Now validating the required result envelope before answering.
**Question:** Calculate the mean and median of 4, 8, 15, 16, 23, 42.

**Data:** 6 values: [4, 8, 15, 16, 23, 42], no missing values

**Mean arithmetic:**
```
Sum = 4 + 8 + 15 + 16 + 23 + 42 = 108
Mean = 108 / 6 = 18
```

**Median arithmetic:**
```
Sorted data = 4, 8, 15, 16, 23, 42  (already sorted)
n = 6 (even), so median is the average of the 3rd and 4th values
Median = (15 + 16) / 2 = 31 / 2 = 15.5
```

**Result:**
- Mean = **18**
- Median = **15.5**

**Method:** `python3 -c` computation on [4,8,15,16,23,42]
**Check:** sum=108, mean=108/6=18.0, median=(15+16)/2=15.5 -> pass
**Limits:** none

Outcome: answered
Chain: analyzing-data
Tiers used: T1/factory-t1, 0 retries
Evidence: python3 computation sum=108 mean=18.0 median=15.5 -> exit 0
Changed: none
Docs impact: none, answer only
Assumed: none
Blocked: none
Not verified: none
Learned: none
--- stderr ---
[0m
> build · muse-ember-1.1-free
[0m→ [0mSkill "triaging-requests" 
> build · muse-ember-1.1-free
[0m→ [0mRead /Users/aaron.noels/.factory/scripts/report-schema.json 
[0m→ [0mRead /Users/aaron.noels/.config/opencode/skills/triaging-requests/references/route-table.md 
> build · muse-ember-1.1-free
[0m→ [0mSkill "analyzing-data" 
> build · muse-ember-1.1-free
[0m$ [0mpython3 -c "
data=[4,8,15,16,23,42]
s=sum(data)
mean=s/len(data)
sorted_data=sorted(data)
n=len(sorted_data)
median=(sorted_data[n//2-1]+sorted_data[n//2])/2 if n%2==0 else sorted_data[n//2]
print(f'sum={s}')
print(f'n={n}')
print(f'mean={s}/{n}={mean}')
print(f'sorted={sorted_data}')
print(f'middle_two={sorted_data[2]},{sorted_data[3]}')
print(f'median=({sorted_data[2]}+{sorted_data[3]})/2={median}')
"

sum=108
n=6
mean=108/6=18.0
sorted=[4, 8, 15, 16, 23, 42]
middle_two=15,16
median=(15+16)/2=15.5
> build · muse-ember-1.1-free
[0m→ [0mRead /Users/aaron.noels/.factory/scripts/check-report.mjs 
> build · muse-ember-1.1-free
[0m$ [0mpython3 -c "
data=[4,8,15,16,23,42]
assert sum(data)==108
assert sum(data)/len(data)==18.0
assert (sorted(data)[2]+sorted(data)[3])/2==15.5
print('check: sum=108, mean=18, median=15.5 -> pass')
" && printf '%s\n' 'Outcome: answered' 'Chain: analyzing-data' 'Tiers used: T1/factory-t1, 0 retries' 'Evidence: python3 computation sum=108 mean=18.0 median=15.5 -> exit 0' 'Changed: none' 'Docs impact: none, answer only' 'Assumed: none' 'Blocked: none' 'Not verified: none' 'Learned: none' | node /Users/aaron.noels/.factory/scripts/check-report.mjs
check: sum=108, mean=18, median=15.5 -> pass
check-report: ok - stdin
> build · muse-ember-1.1-free
~~~

## copilot

- Result: PASS
- Exit: 0
- Time: 47.3s
- Chain: analyzing-data
- Outcome: answered

Output:

~~~text
● skill(triaging-requests)

 MD Read ~/.copilot/skills/triaging-requests/references/route-table.md 60 lines read

 $ Shell Recall durable memory 1 line…
   node /Users/aaron.noels/.factory/scripts/memory.mjs recall

 $ Shell Check goals and todos 15 lines…
   node /Users/aaron.noels/.factory/scripts/status.mjs

 ● skill(analyzing-data)

I’m calculating the metrics and preserving the repeatable arithmetic.

 $ Shell Compute mean and median and inspect report checker 13 lines…
   python3 - <<'PY'
   values = [4, 8, 15, 16, 23, 42]
   print('sum=', sum(values))
   print('count=', len(values))
   print('mean=', sum(values)/len(values))
   ordered = sorted(values)
   print('ordered=', ordered)
   print('middle=', ordered[2], ordered[3])
   print('median=', (ordered[2]+ordered[3])/2)
   PY
   node /Users/aaron.noels/.factory/scripts/check-report.mjs --help

 {} Read ~/.factory/scripts/report-schema.json 71 lines read

 JS Read ~/.factory/scripts/check-report.mjs L1:220 (126 lines read)

 $ Shell Validate the result envelope 1 line…
   printf '%s\n' 'Outcome: answered' 'Chain: analyzing-data' 'Tiers used: T1/factory-t1, 0 retries'
   'Evidence: python3 inline calculation -> sum 108, median 15.5 -> exit 0' 'Changed: none' 'Docs
   impact: none' 'Assumed: none' 'Blocked: none' 'Not verified: none' 'Learned: none' | node
   /Users/aaron.noels/.factory/scripts/check-report.mjs

Mean = `(4 + 8 + 15 + 16 + 23 + 42) / 6 = 108 / 6 = 18`

Median = `(15 + 16) / 2 = 31 / 2 = 15.5`

**Question:** Calculate mean and median.  
**Data:** Six integers: 4, 8, 15, 16, 23, 42.  
**Method:** Sum/count for mean; average the middle values for median.  
**Result:** Mean = 18; median = 15.5.  
**Check:** Sum is 108; ordered middle values are 15 and 16. -> pass  
**Limits:** None.

Outcome: answered  
Chain: analyzing-data  
Tiers used: T1/factory-t1, 0 retries  
Evidence: python3 inline calculation -> sum 108, median 15.5 -> exit 0  
Changed: none  
Docs impact: none  
Assumed: none  
Blocked: none  
Not verified: none  
Learned: none
--- stderr ---
Changes    +0 -0
AI Credits 0.55 (46s)
Tokens     ↑ 187.4k (153.1k cached) • ↓ 1.2k (399 reasoning)
Resume     copilot --resume=d022ba92-e583-405f-a193-0c88cf7c3984
~~~

