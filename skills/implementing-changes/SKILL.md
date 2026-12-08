---
name: implementing-changes
description: Implements one planned slice with a test first, the smallest diff that fits the repository, and a named check that proves it. Use when a slice is ready and needs code, when a bug has a reproduced cause, or when a planned change must follow an existing pattern.
---

# Implementing changes

One slice, one file tree, one reason for the diff.

Track this checklist:

```text
- [ ] 1. Slice and its check are named
- [ ] 2. Failing test or reproduction exists
- [ ] 3. Change makes it pass
- [ ] 4. Neighbouring code follows the same pattern
- [ ] 5. No caller is left broken
```

1. Name the slice and the check that will prove it. If the check cannot be named, stop and send the slice back to planning.
2. Write the failing test first, or reproduce the defect until you can point at the cause. A fix you cannot tie to a cause is a guess.
3. Read the code the change touches end to end: the callers, the data that reaches it, and what relies on its current behavior. Then pick the smallest change that fits. Reuse what the repository already has before you add a helper.
4. Add no option, abstraction or fallback the slice does not need.
5. Grep every caller of a changed function. Fix the cause once, where all callers route through it.
6. Hand off to verification with the command and its output.

Never suppress a failing test, type error or lint warning to make a change look finished. Never delete or weaken a test to get green.

A pre-existing failing test is not yours to fix unless the slice needs it. Report it.

## Output

```text
Slice:
Cause:     <what produced the behavior, path:line>
Change:    <files touched, one line each, and why>
Test:      <command -> red before, green after>
Callers:   <checked, or "none">
Left over: <debt taken on deliberately, or "none">
```

## Related

- [planning-work](../planning-work/SKILL.md) defines the slice this skill runs.
- [verifying-changes](../verifying-changes/SKILL.md) runs the check and reports evidence.
- [reviewing-code](../reviewing-code/SKILL.md) reads the diff this skill produces.
