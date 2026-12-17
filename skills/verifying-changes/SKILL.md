---
name: verifying-changes
description: Runs the exit test, tests, type check, build and real entry point after a code change, then reports pass, fail and not-run. Use when code changed and you must produce evidence it still works, when the project has a test or build to run, or when the user asks whether a change works.
---

# Verifying changes

Track this checklist and check off each item as it passes:

```text
- [ ] 1. Exit test from the scope is known
- [ ] 2. Narrow check on the changed code passes
- [ ] 3. Test suite passes
- [ ] 4. Type check and build pass
- [ ] 5. Real entry point exercised
- [ ] 6. Harness conformance smoke passes, when the project ships one
```

1. Take the exit test from the scope. If there is none, write the check you will use and say it first.
2. Run the narrowest check: diagnostics on the changed file, or the one test that covers the behavior.
3. Run the test suite, type check and build. Start long runs in the background and continue with other work.
4. Exercise the real entry point when the user can see the change. Look at the rendered result when the change is visual.
5. Fill the output block. Do not smooth over a failure. When measured eval
   results exist, capture them with `node scripts/evidence.mjs import
   <results.jsonl>` and report the rollup or advice evidence without treating
   unknown cost or tokens as zero.
6. When the project ships a harness conformance smoke, run it for the changed
   harness (the factory uses `node scripts/harness-smoke.mjs --harness <name>`)
   and cite `runs/<date>-harness-smoke/REPORT.md`.

Never hide a failing test, type error or lint warning. Never weaken or delete a test to get a pass. A check that passed before the change does not prove it still passes. Write "not verified" instead of guessing. A harness contract has no compiler: the live harness smoke is its real entry point.

## Output

```text
Change:
Checks:    <command> -> pass|fail
Entry:     <manual or rendered check> -> result
Broken:    <what broke, or "nothing">
Not run:   <reason, or "nothing">
```

## Related

- [verifying-claims](../verifying-claims/SKILL.md) is the same gate when the artifact is prose and no check can run.
- [implementing-changes](../implementing-changes/SKILL.md) produces the change this skill checks.
- [scoping-tasks](../scoping-tasks/SKILL.md) defines the exit test this skill runs.
