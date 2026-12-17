---
name: triaging-requests
description: Classifies an incoming request that has no plan and no named skill, selects the skill chain, the model tier, the expected outcome and the mode, and starts on a recorded assumption instead of asking a question. Use when a request arrives with no plan, when its owner is absent, or when no one can answer a clarification.
---

# Triaging requests

Every request leaves with a chain, a tier, an exit test and a mode. The route
table is the memory: the same kind of request gets the same approach.

Track this checklist:

```text
- [ ] 1. Memory recalled; deliverable named: an answer, an artefact or an act
- [ ] 2. Open goals and todos listed; goal and new todos added for multi-step work
- [ ] 3. Route table read; chain, tier and outcome taken from its row
- [ ] 4. Unknowns split into assume and block
- [ ] 5. Mode chosen: assisted or unattended
- [ ] 6. Work started, or answer returned with evidence
- [ ] 7. Durable facts remembered or corrected, large output stored, goal and todos updated or closed
```

1. Read the request once. Recall durable memory first: the `recall` MCP tool, `~/.factory/memory/digest.md`, or `node scripts/memory.mjs recall`. List open goals and todos for the project folder with `goal_list` and `todo_list`, or `node scripts/goal.mjs list` and `node scripts/todo.mjs list`. Write one line: who gets what, and whether that is an answer, an artefact or an act. If you cannot name a deliverable, route to [scoping-tasks](../scoping-tasks/SKILL.md).
2. Open and read [the route table](references/route-table.md) before answering. Match the request against its rows: the person's words first, then the artefact. Take the row's chain, tier and outcome. A question still takes its row's skill chain. When no row fits, compose the chain from the single-job skills in the order the deliverable needs, and record `Route: composed` with the reason. Do not stretch the nearest row over a job it does not cover.
3. Split every unknown into two lists. Assume: naming, file placement, format inside a named standard, approach inside the plan. Block: scope growth, a protected path, a secret, money, an outward act above the level, a requirement with no owner.
4. Read from the cheapest source that can carry the evidence: recalled memory, a `knowledge/` page, `MAP.md` or an index, a symbol search, one targeted file read, then an external source. For long command output, use `context_add` or `node scripts/context.mjs run -- <command>` (stores the full output and prints a bounded summary), or `add`, then search or show only the needed lines.
5. Choose the mode. Assisted is the default. Unattended only when the request says run to the end, overnight or unattended.
6. A question: return the answer with its evidence, and stop. A job: hand the output below to the first skill of the chain, or to [orchestrating-factory](../orchestrating-factory/SKILL.md) when the chain has two or more slices or the mode is unattended.

## Rules

- A request that names a skill goes to that skill, even when the table disagrees.
- The final result envelope's `Chain` is the route row's chain. Do not report `triaging-requests` alone when a row names a skill; a leading `triaging-requests` is optional and is stripped when scoring.
- A row is a default. The check decides escalation; [planning-work](../planning-work/SKILL.md) decides the number of slices.
- Do not start a chain longer than the deliverable needs. A question needs no plan. A one-file change needs no plan and no review subagent.
- Use subagents by the rules in [orchestrating-factory](../orchestrating-factory/SKILL.md#subagents), not by the size of the harness.
- Never give two writers one file tree.
- An unattended run does not ask a question. Write the assumption and continue. A block item ends the run as `blocked` with the resume point.
- Use recalled memory to settle a known preference or fact before you assume it. A remembered fact is not a current instruction: confirm before an action that changes state.
- After the request, `remember` each durable preference, decision or correction with its source; correct with `update`, remove with `forget`, and sync machines with `memory.mjs export`/`import`. Do not store secrets or temporary state.
- Keep large tool output out of the context window. Store it with `context_add` or `context.mjs run -- <command>`, read a bounded result, and prune old entries with `context.mjs prune --older-than 30d` or `--max-bytes 10mb`.
- For a deliverable with an exit test, record or update one goal (`goal_add` or `goal_update`, or `goal.mjs add`, `update`, `block`, `done`) with its objective, exit test and next step. Keep it current and complete it only after the exit test passes.
- For work with two or more steps, add a todo per step (`todo_add` or `todo.mjs add`) and move it with `todo_update` or `todo.mjs start`, `done` and `block`. List open goals and todos at the start and leave none `pending` or `in_progress` in the final reply.
- A missing capability goes into `knowledge/gaps.md` as one line. When it stops the deliverable, write a candidate skill at `runs/<id>/skills/<name>/`, use it, and let [authoring-skills](../authoring-skills/SKILL.md) promote it after it is proven.
- A composed route used twice is candidate evidence for a route-table row; a
  row that fails its check twice is candidate evidence to fix the row. Open an
  isolated candidate through [improving-factory](../improving-factory/SKILL.md)
  and its gates; do not edit the canonical route table directly without the
  separate authorized application step.

## Output

```text
Goal:       <who gets which outcome, in one sentence>
Kind:       answer | artefact | act
Chain:      <skill> -> <skill>
Route:      table | composed (<why no row fit>)
Tier:       T1 | T2 | T3
Outcome:    <the shape from the row, for example "diff + green test">
Exit test:  <command, page or observation>
Mode:       assisted | unattended
Level:      L0 | L1 | L2
Assumed:    <decision | reversible: yes|no> | none
Blocked:    <item | what would unblock> | none
```

That block starts a job. Every reply ends with the result envelope in
`scripts/report-schema.json`. A question ends `Outcome: answered` with the file
and line in Evidence and the route row's chain in `Chain`.

## Related

- [scoping-tasks](../scoping-tasks/SKILL.md) runs when the deliverable cannot be named.
- [planning-work](../planning-work/SKILL.md) splits a job with two or more writer slices.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) runs multi-slice and unattended jobs, and owns the tier and subagent rules.
- [exploring-codebase](../exploring-codebase/SKILL.md) answers the question case at the cheapest tier.
- [authoring-skills](../authoring-skills/SKILL.md) turns a proven gap into a skill.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) supplies the pages step 4 reads first.
