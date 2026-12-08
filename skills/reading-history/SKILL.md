---
name: reading-history
description: Explains why code is the way it is from decision records, git blame, the commits that introduced the behaviour and the changes that altered it, and reports the evidence separately from the inference. Use when a question asks why something was done, when a change looks wrong but may be deliberate, or before you reverse a decision someone already made.
---

# Reading history

A line has an author. It rarely has a reason in it.

Track this checklist:

```text
- [ ] 1. One symbol, file or behaviour named; current commit known
- [ ] 2. Decision records read first
- [ ] 3. Introducing commit found, not the last one that touched the line
- [ ] 4. Reason taken from the diff, message, issue or record
- [ ] 5. Whether the reason still holds stated
```

1. Name the subject as one symbol, file or behaviour, and note the current commit. Output: the question. "Why is this file like this" is too wide; "why does `retry` cap at 3 here" is answerable.
2. Read the decision records first: `knowledge/decisions/`, `docs/adr/` and any `CONTEXT.md`. Output: the matching decision, or none. A recorded decision ends the search at step 6.
3. Find the candidates at the line: `git blame -w -C -L <start>,<end> -- <path>`. Then widen to the function with `git log -L :<function>:<path>`. Output: candidate commits, oldest first.
4. Find the change that introduced the behaviour, not the last one that touched the line. Ignore rename, move and format commits with `git log --follow -- <path>`. Output: the introducing commit.
5. Read that commit in full: message, diff and the issue or pull request it links. Separate the claim in the message from the fact in the diff. Output: the reason, or the gap where no reason is recorded.
6. Check whether the reason still holds. Name the constraint it answered and whether that constraint still exists. Output: still valid, or obsolete with the evidence.
7. Answer with the introducing commit, the later changes that altered the behaviour, and the current status of the reason. If no source records a reason, write "not recorded" and name what would settle it: an owner, an issue or a prototype.

## Rules

- Blame names the author of a line, not the cause. Never report a person as the reason.
- A commit message is a claim. The diff is the fact. Report both, and keep them apart.
- A rename, a move or a formatter is not the origin. Use `-w` and `-C`, and follow the file.
- Do not read twenty commits when one decision record answers the question.
- If the reason is obsolete, that is a finding, not permission to change the code. Route to [designing-architecture](../designing-architecture/SKILL.md) when the change is structural.
- An unrecorded reason is a gap in the repository, not a licence to guess. Say what is missing.

## Output

```text
Question:
Current at:    <commit>
Introduced by: <sha> <date> <subject>
Later changes: <sha> <what it altered> | none
Reason:        <as recorded> | not recorded
Source:        <diff line, message, issue, decision record>
Still valid:   yes | no, because <evidence> | unknown
```

## Related

- [exploring-codebase](../exploring-codebase/SKILL.md) finds where the behaviour lives before its history matters.
- [researching-sources](../researching-sources/SKILL.md) answers questions about an outside library rather than this history.
- [designing-architecture](../designing-architecture/SKILL.md) records the new decision when the old reason is obsolete.
- [writing-docs](../writing-docs/SKILL.md) writes the decision record this skill reads.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) keeps the page once the reason is found twice.
- [diagnosing-failures](../diagnosing-failures/SKILL.md) uses the same history when a regression is suspected.
