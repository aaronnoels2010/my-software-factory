---
name: reviewing-code
description: Reviews a diff in fresh context and reports defects with a severity, file and line evidence, and a fix. Use when a diff is ready to merge and needs a second opinion, when an agent asks for review of its own work, or when the user wants code reviewed.
---

# Reviewing code

Review what changed, not what you would have written.

Track this checklist:

```text
- [ ] 1. Whole diff read, then the surrounding function
- [ ] 2. Callers of each changed symbol checked
- [ ] 3. Tests read, not only run
- [ ] 4. Each finding has path:line and a fix
- [ ] 5. Verdict given
```

1. Read the whole diff. Then read the function each hunk sits in.
2. Find the callers of every changed symbol. A changed signature with a missed caller is a bug, not a style note.
3. Ask four questions in this order: wrong behavior, missing case, data loss, security hole. Test coverage comes after them.
4. Check that the tests prove the change. A test that passed before the change proves nothing.
5. Rank each finding: `blocker` stops the merge, `risk` merges with a note, `nit` is the author's call.

You did not write this code and you do not fix it here. Report only.

This skill reviews code. A document under review goes to [verifying-claims](../verifying-claims/SKILL.md): its blocking finding is an unsupported claim, not a wrong branch.

Do not post a comment a linter can make.

An empty review is allowed. State what you checked and what you did not.

## Output

```text
Verdict:    ship | ship with notes | block
Blockers:   <path:line -> defect -> fix>
Risks:
Nits:
Checked:    <what the review covered, and what it did not>
```

## Related

- [implementing-changes](../implementing-changes/SKILL.md) produced the diff under review.
- [verifying-changes](../verifying-changes/SKILL.md) proves behavior before this review runs.
- [verifying-claims](../verifying-claims/SKILL.md) is the same second opinion for prose.
- [auditing-code](../auditing-code/SKILL.md) looks past the diff at the whole repo.
