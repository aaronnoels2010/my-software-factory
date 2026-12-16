---
name: handing-off-work
description: Writes a session handoff with next steps, changed files, open goals and todos, recent context, memory digest and the verification command. Use when a session is ending, when work pauses for another agent or computer, or when the user asks for a handoff or where to pick up next.
---

# Handing off work

A handoff is the last act of a session. It closes the loop on the stores so the
next session starts from facts, not guesses.

Track this checklist:

```text
- [ ] 1. Goals and todos reflect reality (done, blocked or still open)
- [ ] 2. Durable facts saved to memory; stale entries corrected or removed
- [ ] 3. Long output stored in context with a label
- [ ] 4. Verification command known (from knowledge/adoption.md or the exit test)
- [ ] 5. Handoff written with `scripts/handoff.mjs` (secret values redacted)
- [ ] 6. Handoff checked against the working tree and the stores
```

1. Update the goal store first. An objective that is finished is `completed`
   only after its exit test passed; otherwise it stays `active` or moves to
   `blocked` with a note. Update `nextStep` so it names the very next action.
2. Update the todo store. Mark finished work `completed`, blocked work `blocked`
   with a reason, and leave genuinely open work `pending` or `in_progress`.
   Do not leave stale `in_progress` items behind.
3. Save anything the next session would otherwise re-derive: one line per
   decision, preference or lesson via memory `remember`/`update`/`forget`.
   Correct a wrong entry instead of adding a duplicate. Never store secrets.
4. Store long command output, logs or documents with `context run` or
   `context add` and a useful label so the handoff can point at it.
5. Write the handoff with the CLI (or on a machine without the factory CLI,
   use the same sections by hand):

```bash
node <factory>/scripts/handoff.mjs \
  --summary "Finished the parser slice; CLI remains." \
  --next "Add the CLI flag and run the full check suite."
```

Default output is `runs/<YYYYMMDD>-handoff/HANDOFF.md` under the project folder.
Use `--project DIR` for another folder, `--out FILE` for a custom path,
`--verify CMD` to override the command read from `knowledge/adoption.md`,
`--stdout` to print the file, and `--json` for a structured result. Secret
values in the summary, next step and verify command are redacted. The latest
project handoff is injected at session start where priming hooks are supported.
On a harness with the factory MCP server, read goals and todos with
`goal_list`, `todo_list`, `recall` and `context_search` before writing.

6. Open the result and verify every section. The changed-files block must match
   `git status --short`; the open goals and todos must match the stores; the
   verification command must be the exact one listed in
   `knowledge/adoption.md` (`Verify:`). Fix any mismatch and rerun the CLI.

## Rules

- The handoff reports what is true, not what was hoped. If a check did not run,
  say so in the summary and next steps.
- Write for the next agent, not for the user who watched the session. Name
  exact paths, commands and ids.
- A handoff does not replace the reply or the result envelope. The session reply
  still ends with `Outcome` through `Learned`.
- Keep secrets out of the handoff, memory and context. The CLI redacts secret
  values, but reference the secret's location instead of pasting it.
- The handoff is a snapshot; do not copy it into `knowledge/` unless a fact in
  it is durable and belongs in a knowledge page.

## Output

`runs/<YYYYMMDD>-handoff/HANDOFF.md`, with these sections:

```text
# Session handoff
Project: <absolute path>
Generated: <ISO timestamp>

## Summary
<what happened>

## Next steps
<the next concrete action>

## Open goals
- [g-id] (status): objective — next: ...; exit: ... | None open.

## Open todos
- [t-id] (status): title — note: ... | None open.

## Recent context
- [c-id] label (bytes, date) | No context entries.

## Memory digest
<global digest or "No global memory digest yet.">

## Changed files
<git status --short in a text block>

## Verification
<exact command from knowledge/adoption.md or "(no Verify line...)">
```

## Related

- [orchestrating-factory](../orchestrating-factory/SKILL.md) runs the job that leads to the handoff.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) decides which session facts belong in `knowledge/`.
- [adopting-repos](../adopting-repos/SKILL.md) supplies the `Verify:` command read into the handoff.
