---
name: managing-projects
description: Tracks non-code work through goals, milestones, next actions, risks and blockers, and reports status. Use when a request asks for a project plan, status report, roadmap, backlog, risk list or next steps for general work.
---

# Managing projects

Track this checklist:

```text
- [ ] 1. Goal and definition of done written
- [ ] 2. Milestones with due dates and status
- [ ] 3. Every open item has one next action, one owner and a date
- [ ] 4. Risks and blockers listed with owner and mitigation
- [ ] 5. Status matches the evidence gathered
```

1. Write the goal and the definition of done in one sentence each. If either is missing, route to [scoping-tasks](../scoping-tasks/SKILL.md).
2. Split the work into milestones or work items. Give each a status: `done`, `in progress`, `blocked` or `not started`, with evidence for `done`.
3. Write one next action for each open item. Name the owner, one verb and a due date. An item with no next action is a risk or an open question, not a task.
4. List risks with a mitigation and an owner. Put a blocked item in `Blocked:` with the item that unblocks it.
5. For a status report, compare the plan against evidence: a link, a file, a test result or a decision record. Do not report progress you cannot point at.
6. Record decisions with date, reason and owner so the next person does not reopen them.

Do not invent a due date or an owner. Leave it in `Open:` and name who must decide.

## Output

```text
Project:
Goal:
Status:     done | in progress | blocked | not started
Milestones: <name> | <due> | <status> | <evidence>
Next:       <owner> | <action> | <due>
Risks:      <risk> | <mitigation> | <owner>
Blocked:    <item | what unblocks> | none
```

Every reply also ends with the result envelope in `scripts/report-schema.json`.

## Related

- [scoping-tasks](../scoping-tasks/SKILL.md) defines the goal and done test when they are missing.
- [planning-work](../planning-work/SKILL.md) splits implementation work into slices.
- [running-meetings](../running-meetings/SKILL.md) produces the decisions and actions this skill tracks.
