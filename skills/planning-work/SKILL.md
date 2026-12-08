---
name: planning-work
description: Splits a scoped request into slices with dependency edges, a role and a check per slice, and one writer per file tree. Use when a job has two or more parts and needs an order, or when several slices must be split so no two agents touch one file tree.
---

# Planning work

Turn a scope into slices that one agent can run alone.

Track this checklist:

```text
- [ ] 1. Goal and exit test copied from the scope
- [ ] 2. Module seams read from knowledge/MAP.md
- [ ] 3. Slices named, each with a check
- [ ] 4. Dependency edges drawn
- [ ] 5. One writer per file tree
- [ ] 6. Plan fits one page
```

1. Copy the goal and the exit test from the scope. A plan without an exit test is not a plan.
2. Read `knowledge/MAP.md`. Cut the work along module seams, so each slice owns one module's files and matches the ownership the map already records. A slice that cuts across two modules is usually two slices.
3. Cut the work into slices. One slice is one agent, one file tree, one purpose and its own check. If two slices need the same file, merge them or run them in order.
4. Draw the edges. Slices with no edge run at once. Do not chain work you can parallelize.
5. Give each slice a role: writer edits files, reader explores, reviews or audits. A reader never edits.
6. Write the plan to one page. If it needs more, cut it.

One writer per file tree. Two writers on one tree lose data.

A slice names its check before work starts. If you cannot name the check, the slice is too vague to schedule.

## Output

```text
Goal:
Slices:
  1. <name> | writer|reader | files | check | after: <slice>
Order:
Parallel groups: <group 1>, <group 2>
Merge order: <slice order for landing-changes>
Branches: <slice -> branch, or "one landing branch">
```

## Related

- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) supplies the module seams this plan cuts along.
- [scoping-tasks](../scoping-tasks/SKILL.md) writes the scope this plan consumes.
- [implementing-changes](../implementing-changes/SKILL.md) runs one writer slice.
- [landing-changes](../landing-changes/SKILL.md) merges the slices in the order this plan writes.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) runs the plan and owns the gates.
