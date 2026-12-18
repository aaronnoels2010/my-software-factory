---
name: simplifying-code
description: Makes one simplify pass over the uncommitted code changes before a commit and fixes repeated code, needless parts and wasted work without changing behavior. Use when the simplify nudge stops a git commit, when the finish gate names commits that had no simplify pass, or when code changes are ready to commit and had no simplify pass yet.
---

# Simplifying code

A short cleanup between "it works" and "it is in history". This is not a
review: the four review lenses belong to
[reviewing-code](../reviewing-code/SKILL.md). This pass fixes and starts no
subagent.

Track this checklist:

```text
- [ ] 1. Changed code files listed; documents and tests left out
- [ ] 2. Each hunk read with its function and the helpers near it
- [ ] 3. Findings fixed, behavior the same
- [ ] 4. Verify command green when a fix changed code
- [ ] 5. Same commit command run again
```

1. List the changes: `git diff HEAD` and the untracked files. Leave out documents and tests. When there is no code change, go to step 5.
2. Read each hunk with the function around it, then the helpers in the same folder and the shared modules. Look for the three kinds of defect in the table below.
3. Fix each finding in the changed code and its direct helpers. Keep the behavior and the public interface the same. Skip a finding that needs a larger change and write it under `Skipped`.
4. When a fix changed code, run the verify command from `knowledge/adoption.md`, or the test command of the repository. A failure means a fix changed behavior: undo that fix.
5. Stage what belongs in the commit and run the same commit command again. The simplify nudge stops a commit again only on a new `HEAD` or new code files.

| Kind | Look for |
| --- | --- |
| reuse | new code that repeats an existing helper or utility; inline path, string or environment handling that a shared function already does |
| quality | copy-paste with a small change; state that repeats other state or can be derived; a new parameter where a general form fits; an option, fallback or abstraction that nothing needs; deep nesting that an early return or a lookup table removes; a comment that repeats the code or tells the story of the change |
| efficiency | work done twice; a read, query or request inside a loop; independent steps run one after the other; new blocking work at startup or on a hot path; an existence check before an operation that can report the error itself; unbounded growth or a missing cleanup |

- When the finish gate names commits of this turn (OpenCode, which has no hook before the commit), read `git show <commits>` in step 1 instead of the uncommitted changes, and in step 5 commit the fixes as a follow-up commit. Do not rewrite the commits.
- Do not change documents or tests in this pass, except a test that calls a name you renamed.
- Do not run a git command that changes history or the working tree other than `git add` and the commit itself.
- `FACTORY_SIMPLIFY_NUDGE=off` switches the nudge off for one session or one repository.

## Output

```text
Simplify:  <files read>
Fixed:     <path:line -> what changed (reuse|quality|efficiency)> | none
Skipped:   <finding -> why> | none
Verify:    <command -> exit code> | not run: no fix changed code
```

Every reply also ends with the result envelope in `scripts/report-schema.json`.

## Related

- [implementing-changes](../implementing-changes/SKILL.md) produced the changes this pass cleans up.
- [verifying-changes](../verifying-changes/SKILL.md) proves behavior before and after this pass.
- [reviewing-code](../reviewing-code/SKILL.md) is the full four-lens review; its simplify lens reports and does not fix.
