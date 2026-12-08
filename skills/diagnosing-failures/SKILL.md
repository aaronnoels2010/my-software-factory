---
name: diagnosing-failures
description: Finds the cause of a failure by reproducing it, shrinking it to a minimal case, testing one hypothesis at a time and proving the cause with a test that fails before the fix and passes after. Use when something is broken, when an error, a stack trace or a failing check has no known cause, or when a fix must be justified rather than guessed.
---

# Diagnosing failures

No fix without a cause at `path:line`.

Track this checklist:

```text
- [ ] 1. Symptom written: command, input, expected, actual
- [ ] 2. Failure reproduced on demand
- [ ] 3. Minimal case found
- [ ] 4. Cause named with evidence
- [ ] 5. Test red before the fix, green after
- [ ] 6. Instrumentation removed
```

1. Capture the symptom exactly: the command, the input, the expected result, the actual result, the versions and the environment. Output: one reproducible report. Do not read code yet.
2. Reproduce it. Run the same command with the same input. If it passes every time, the failure is time, order, data or environment dependent; record which one you suspect before you continue.
3. Shrink the case. Remove inputs, files, flags and steps until the failure needs only what it truly needs. Output: the minimal reproduction. A failure that disappears when you remove one thing names that thing as part of the cause.
4. Stop at the first wrong value, not at the crash. Find the innermost frame that belongs to this project; that is where the wrong value entered. Output: `path:line` and the wrong value.
5. Test one hypothesis at a time. Change one thing, or add one measurement, then rerun the minimal case. Output: a confirmed or rejected hypothesis. A hypothesis needs a prediction before the run.
6. Name the mechanism, not the symptom: which line, which input, which state. Output: a cause sentence a second person can check.
7. Write the failing test first. It must fail for the stated reason, and the message must name that reason. Then fix. Output: test red, then green.
8. Remove every temporary log, flag, sleep and debug edit. Then run the full check from [verifying-changes](../verifying-changes/SKILL.md).

## Rules

- The last change is not always the cause. Check it with `git bisect` or by reverting it alone before you blame it.
- A fix that needs three unrelated edits is a sign of a wrong cause. Return to step 5.
- Check the environment before the code: version, env var, working directory, data, timezone, network.
- A flaky failure is a real failure. Its cause includes the order or the timing that triggers it. Do not close it as "not reproducible" without one recorded attempt.
- A passing test after a fix proves nothing unless the same test failed before it.
- Never fix by widening a catch, adding a retry or silencing a log, unless the cause says the retry is the fix.

## Output

```text
Symptom:      <command, input, expected, actual>
Reproduced:   yes | no, and how often
Minimal case: <the smallest input that fails>
Cause:        <mechanism> at <path:line>
Proof:        <test name> failed before: <message> -> passed after
Fix:          <files changed>
Not explained: <what the cause does not cover> | none
```

## Related

- [exploring-codebase](../exploring-codebase/SKILL.md) finds the code path before a cause is known.
- [reading-history](../reading-history/SKILL.md) finds the change that introduced the failure.
- [implementing-changes](../implementing-changes/SKILL.md) writes the failing test and the fix as one slice.
- [verifying-changes](../verifying-changes/SKILL.md) runs the full check after the fix.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) defines the `bug` job type that consumes this output.
