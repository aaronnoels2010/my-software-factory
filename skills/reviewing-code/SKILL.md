---
name: reviewing-code
description: Reviews a diff through four parallel T1 lenses (simplify, performance, security, quality), confirms their findings and gives one verdict with file and line evidence. Use when a diff is ready to merge and needs a second opinion, when an agent asks for review of its own work, or when the user wants code, a diff or a pull request reviewed.
---

# Reviewing code

Review what changed, not what you would have written. One reader finds one kind
of defect well and misses the others, so each lens gets its own reviewer.

Track this checklist:

```text
- [ ] 1. Diff range fixed and whole diff read
- [ ] 2. Four lens reviewers started in one step, on T1
- [ ] 3. Four results in, or the missing lens named
- [ ] 4. Every blocker and risk opened and confirmed in the code
- [ ] 5. Duplicates merged, findings ranked, verdict given
```

1. Fix the range: the uncommitted diff, a branch against its base, or a pull request. Read the whole diff yourself. You are the lead: you confirm, and the lenses search.
2. Start four reviewers in the same step, one per lens, each on the T1 agent (`factory-t1`). Do this for a small diff too. Give each one the brief below and nothing from another lens; a shared conclusion hides a miss.
3. Wait for all four. Start a lens that failed or returned no usable answer once more. After a second failure, write it as not covered; do not give `ship` with a lens missing.
4. Open the `path:line` of every blocker and risk. A lens report is a lead, not evidence. Keep a finding only when the code supports it.
5. Merge a defect that two lenses found into one finding. Rank it: `blocker` stops the merge, `risk` merges with a note, `nit` is the author's call. One confirmed blocker makes the verdict `block`.

## Lenses

| Lens | Looks for |
| --- | --- |
| simplify | code that repeats an existing helper, dead code, an option or abstraction nothing needs, deep nesting, a shorter form with the same behavior |
| performance | a query, read or request inside a loop, the same work done twice, new work at startup or per request, unbounded growth, a handle or temp file not released |
| security | each input followed to its sink: injection, path escape, missing authentication or authorization, secrets, personal data in logs, unsafe parsing, a new dependency |
| quality | wrong behavior, missing case, data loss, a caller that a changed signature broke, error handling that hides a failure, a test that does not prove the change |

## Brief for each lens

```text
Lens:     <name>. Looks for: <its row from the table>
Repo:     <path>      Diff: <the exact command that prints it, or the diff text when the
          reviewer cannot run commands>
Do:       read the whole diff, then the function around each hunk, then the
          callers and helpers your lens needs. Read only: edit no file.
Return:   at most 8 findings, worst first, each as
          blocker|risk|nit | path:line | defect | how it fails | fix
          then one line: what you checked and what you did not.
Empty:    "no finding" is a valid answer. Do not pad. Leave the other lenses'
          topics out, and anything a linter reports.
```

## Rules

- You do not fix code here. Report only.
- The lenses are always T1. The lead takes the tier of the route row. Only the session that can start subagents can be the lead.
- A lens runs on a different model than the writer. When the harness maps both tiers to one model, say so under `Checked`.
- Where `factory-t1` is not installed, start a general agent per lens and set its model to the T1 ID of this harness in `<factory>/scripts/tiers.json`. Never let a lens inherit the lead's model.
- Name a reviewer by its agent, `factory-t1` or the fallback. Write a model name only from the agent file or the harness output; a guessed model is a false claim.
- A lead that wrote the code drops a finding only with the line that disproves it, and lists it under `Dropped`.
- A simplify finding is a `risk` or a `nit`, never a `blocker`.
- A harness with no subagent tool runs the four lenses one after the other, each as its own pass over the diff, and marks the review `self-review`.
- A document under review goes to [verifying-claims](../verifying-claims/SKILL.md): its blocking finding is an unsupported claim, not a wrong branch.

## Output

```text
Verdict:    ship | ship with notes | block
Lenses:     simplify <n> | performance <n> | security <n> | quality <n>  (or: not covered -> reason)
Blockers:   <path:line -> defect -> fix (lens)>
Risks:
Nits:
Dropped:    <finding -> the line that disproves it> | none
Checked:    <what the review covered, what it did not, reviewer agent>
```

## Related

- [implementing-changes](../implementing-changes/SKILL.md) produced the diff under review.
- [verifying-changes](../verifying-changes/SKILL.md) proves behavior before this review runs.
- [verifying-claims](../verifying-claims/SKILL.md) is the same second opinion for prose.
- [auditing-code](../auditing-code/SKILL.md) looks past the diff at the whole repo.
