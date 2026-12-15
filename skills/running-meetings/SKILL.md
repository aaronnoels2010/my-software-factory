---
name: running-meetings
description: Prepares an agenda and records decisions, action items and follow-up for a meeting. Use when a request asks for a meeting agenda, meeting notes, a decision log, action items or a follow-up from a meeting transcript.
---

# Running meetings

Track this checklist:

```text
- [ ] 1. Goal and the decision the meeting must reach named
- [ ] 2. Agenda items with an owner and time box
- [ ] 3. Decisions recorded with owner and date
- [ ] 4. Every action has an owner and a due date
- [ ] 5. Notes and follow-up sent or saved
```

1. Name the goal and the decision or outcome the meeting must produce. If no decision or input is needed, suggest a written update instead.
2. Build the agenda from the goal. Give each item an owner and a time box. Send the needed input with the agenda.
3. During or after the meeting, record decisions separately from discussion. One line per decision, with the owner and date.
4. Turn every commitment into an action with one owner, one verb and a due date. An action without an owner or date is an open question.
5. Save the notes where the team reads them and state where. The notes are the record; do not leave them only in a transcript.

Do not attribute a decision to a person who did not agree. Mark a disputed item in `Open:`.

## Output

```text
Meeting:
Goal:
Attendees:
Agenda:    1. <topic> | <owner> | <minutes>
Decisions: <decision> | <owner> | <date>
Actions:   <owner> | <action> | <due date>
Open:      <question> | <owner> | none
Notes:     <path or link>
```

Every reply also ends with the result envelope in `scripts/report-schema.json`.

## Related

- [writing-communication](../writing-communication/SKILL.md) turns the notes into an update or email.
- [managing-projects](../managing-projects/SKILL.md) tracks the actions and milestones after the meeting.
