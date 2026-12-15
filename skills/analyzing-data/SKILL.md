---
name: analyzing-data
description: Turns a dataset, table, log or metrics export into a verified answer, summary or chart. Use when a request asks to analyze data, summarize a CSV or spreadsheet, compare numbers, find a trend, distribution or outlier, or check a metric.
---

# Analyzing data

Track this checklist:

```text
- [ ] 1. Question and metric named
- [ ] 2. Data inspected: rows, columns, types, missing values
- [ ] 3. Computation run in code or a query, not by eye
- [ ] 4. Result checked against a total or raw rows
- [ ] 5. Limits and assumptions stated
```

1. Write the question and the exact metric. If the request asks for "insights", name the decision the number supports.
2. Inspect the data before computing. Record the file, row count, column names, types and missing values.
3. Do the computation in code or a query. Keep the command or query in the answer so another person can repeat it.
4. Check the result. Reconcile against a known total, recount a sample, or compare two methods. If the check disagrees, fix the cause before reporting.
5. Keep large outputs out of the context window. Store them with `context_add` or `node scripts/context.mjs add` and report the summary.

Never claim a number you did not compute. Never fill a missing value silently. State the limit when the sample is small, biased or incomplete. Write "not known" when the data cannot answer the question.

## Output

```text
Question:
Data:      <file, rows, columns>
Method:    <command or query>
Result:    <numbers with units>
Check:     <reconciliation or spot check> -> pass|fail
Limits:    <missing data, assumptions, or none>
```

Every reply also ends with the result envelope in `scripts/report-schema.json`.

## Related

- [writing-communication](../writing-communication/SKILL.md) turns the result into prose for a reader.
- [verifying-claims](../verifying-claims/SKILL.md) checks claims that cite the data.
