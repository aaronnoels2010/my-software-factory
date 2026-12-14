---
name: landing-changes
description: Integrates finished parallel slices into one reviewed change by ordering the branches, running the combined check, resolving conflicts by file owner, writing the commits, and opening the pull request when the level allows, or reverting a bad slice. Use when several agents changed different file trees and the work must become one branch, when slices are done but unordered, or when a merge conflict or a bad slice must be undone.
---

# Landing changes

Parallel work is not finished until it is one branch with one green check.

Track this checklist:

```text
- [ ] 1. Every slice has evidence and a changed-path list
- [ ] 2. Merge order follows dependencies, not finish time
- [ ] 3. One landing branch; one slice at a time
- [ ] 4. Combined check green on the whole branch
- [ ] 5. Conflicts resolved by the file owner
- [ ] 6. Commits and pull request written
- [ ] 7. Revert commit named
```

1. Collect the slices from `RUN.md`, or from the orchestrator's Report block in assisted mode. Keep a slice only when its row is `done` with evidence. Output: the landable list and the rejected list with reasons.
2. Order the list by dependency: schema before code, interface before callers, code before docs that describe it. Output: the merge order.
3. Create one landing branch from the base commit. Apply one slice at a time, and run that slice's own check after each one. Output: a branch and a check result per step.
4. Resolve a conflict by ownership. The slice that owns the file redoes its change on top of the other slice; a wholesale `ours` or `theirs` pick is not a resolution. If two slices own the file, the plan was wrong: stop and serialize them.
5. Run the combined check once, on the whole branch, at the end. Output: one command and one result.
6. Write one commit per slice. Subject in Conventional Commits 1.0.0; body names the check that proves the slice. Squash the commits only when the slices together are one behavior.
7. Write the pull request body from the Report block: outcome, chain, tiers used, evidence, assumptions, not verified. Push and open the pull request only at L2. At L1 stop at the local commit and the written description.
8. Name the revert before you need it: the command that restores the last good state. Revert the slice commits in reverse order. When the landing used a merge commit, revert that merge commit instead. Never rewrite a shared branch.

## Rules

- A red combined check blocks landing. A slice that passed alone and fails together is not landed.
- Do not force-push a shared branch. Do not rewrite history after another person has read it.
- The reviewer never authors the landing commit.
- Do not add an unrelated fix during landing. That is a new slice with its own check.
- In unattended mode, a landed slice updates its row in `RUN.md` with the commit id, in the same change.
- Outward acts are L2: push, merge, publish and release need the level named in the request. Say so before you do any of them.

## Output

```text
Base:            <branch or commit>
Landing branch:  <name>
Order:           1. <slice> -> 2. <slice>
Combined check:  <command> -> <result>
Conflicts:       <file | owner | how resolved> | none
Commits:         <sha> <subject>
Pull request:    <url> | written, not opened | none
Revert:          <command or commit>
Landed as:       done | partial (<slices>) | blocked (<reason>)
```

## Related

- [planning-work](../planning-work/SKILL.md) supplies the slices, the check per slice and the ownership.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) owns the gates and the run record this skill reads.
- [verifying-changes](../verifying-changes/SKILL.md) supplies the per-slice check that runs again at step 5.
- [reviewing-code](../reviewing-code/SKILL.md) reviews the combined diff, not the slices one by one.
- [writing-docs](../writing-docs/SKILL.md) derives the changelog entry from the landed commits.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) records the landing in the run journal.
