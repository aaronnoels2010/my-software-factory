---
name: writing-communication
description: Writes or rewrites non-code text such as emails, status updates, announcements, proposals and summaries. Use when a request asks to write a message, summarize, rewrite, reply to a thread, or draft a proposal or update for people.
---

# Writing communication

Track this checklist:

```text
- [ ] 1. Audience, purpose and medium named
- [ ] 2. Every fact checked against a source
- [ ] 3. One message per paragraph, short sentences, active voice
- [ ] 4. Draft read and cut by at least a third
- [ ] 5. Open decision or missing fact listed
```

1. Name the reader, what they must do after reading, and the medium (email, chat, memo, announcement).
2. Check every number, date, name and claim against the source. Do not invent a detail to fill a gap; leave it in `Open:`.
3. Write one idea per paragraph. Use short sentences, active voice and common words. Put the ask or outcome in the first sentence.
4. Read the draft once and cut it. Remove filler, repeated points and any sentence that does not change what the reader does.
5. For an external claim, check it with [verifying-claims](../verifying-claims/SKILL.md) before you call it final.

Match the tone the reader uses. Keep technical terms, names and paths exact. Keep user-visible product strings in the project's i18n locale files, not in the draft.

## Output

```text
Audience:
Purpose:
Draft:
  <message text>
Changed:   <what differs from the source, or "new">
Open:      <decision or missing fact, or none>
```

Every reply also ends with the result envelope in `scripts/report-schema.json`.

## Related

- [writing-docs](../writing-docs/SKILL.md) writes long-form technical documents against a named standard.
- [verifying-claims](../verifying-claims/SKILL.md) proves prose against its sources.
- [running-meetings](../running-meetings/SKILL.md) produces the decisions and actions this skill summarizes.
