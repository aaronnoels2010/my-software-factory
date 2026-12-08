---
name: triaging-requests
description: Classifies an incoming request that has no plan and no named skill, selects the skill chain, the model tier and the budget, and starts the run on a recorded assumption instead of asking a question. Use when a request arrives with no plan, when its owner is absent, or when no one can answer a clarification.
---

# Triaging requests

Every request leaves with a chain, a tier and a stop condition.

Track this checklist:

```text
- [ ] 1. Deliverable named: an answer, an artefact or an act
- [ ] 2. Chain chosen from the route table
- [ ] 3. Unknowns split into assume and block
- [ ] 4. Tier and budget set
- [ ] 5. Brief written, or answer returned with evidence
```

1. Read the request once. Write one line: who gets what, and whether that is an answer, an artefact or an act. Output: the deliverable line. If you cannot name a deliverable, the request is about scope, so route to [scoping-tasks](../scoping-tasks/SKILL.md).
2. Match the request against the table in [the route table](references/route-table.md). Match the words the person used first, then the artefact. Take the row when one row fits. Output: one chain, in order, and how you got it.
   - No row fits: compose the chain from the single-job skills, in the order the deliverable needs. Do not stretch the nearest row over a job it does not cover.
   - The table cannot be read: route by the deliverable. An answer goes to a reader skill, an artefact to a writer chain, an act to the orchestrated loop.
   - Either way, record `Route: composed` and the reason. A composed route is a finding, not a failure.
3. Split every unknown into two lists. Assume list: naming, file placement, format inside a named standard, approach inside an approved plan. Block list: scope growth, a protected path, a secret or credential, money, an outward act above the level, a requirement with no owner. Output: both lists, written.
4. Read from the cheapest source that can carry the evidence. Order: a `knowledge/` page, `MAP.md` or an index, a symbol search, one targeted file read, then an external source. Output: the source you used and the reason every cheaper source failed. Never open a file to answer a question that a page already answers; the page is the source, not a reason to skip the code the work will edit.
5. Set the tier and the stop condition from the route table. Stop condition: a gate is retried twice, a third failure ends the slice, and any block item ends the run. Output: tier, effort, budget and stop condition.
6. Write `BRIEF.md` with every field from [the run record](../orchestrating-factory/references/run-record.md), then fill the tier and the budget from this output. For a question, return the answer with its evidence and open no run.

## Rules

- A row is a default, not a rule. It seeds the chain and the tier. The check decides the escalation, and [planning-work](../planning-work/SKILL.md) decides how many slices.
- A request that names a skill goes to that skill, even when the table disagrees.
- An unattended run does not ask a question. Write the assumption and continue. A block item is the only reason to stop, and it ends the run as `blocked` with the resume point.
- Do not start a chain longer than the deliverable needs. A question needs no plan.
- A job with two or more writer slices gets a plan from [planning-work](../planning-work/SKILL.md). Steps that run in one order in one tree need no plan.
- Never give two writers one file tree.
- Record the tier and the budget in the brief. A run with no budget is a run that cannot be called expensive.
- Compose from the skills that exist. Write every gap in `knowledge/gaps.md` before anything else.
- A gap that only lowers quality: record it and continue.
- A gap that stops the deliverable: write a candidate skill at `runs/<id>/skills/<name>/`, use it, and let the run prove it. The run that invents a skill also proves it; [authoring-skills](../authoring-skills/SKILL.md) admits it to the library only after the cold run passes.
- When no candidate can pass, end the run as `blocked` with the gap id and the missing capability.
- `Type` names the evidence shape, not the domain. A job with no obvious type takes the type whose evidence it can produce, and records the choice. A new evidence shape is a change to the run record and its checker, not to this table.
- A route used twice becomes a row, and [authoring-skills](../authoring-skills/SKILL.md) owns that change. A row that fails its own check twice is a wrong row: fix the row, not the request.

## Output

```text
Goal:          <who gets which outcome, in one sentence>
Kind:          answer | artefact | act
Deliverable:   <file, page, report or repo change>
Type:          feature | bug | docs | changelog | audit | refactor
Exit test:     <command, page or observation>
Level:         L0 | L1 | L2
Delegation:    none | readers | readers+writers
Chain:         <skill> -> <skill>
Route:         table | composed (<why no row fit>)
Tier:          T1 cheap | T2 standard | T3 deep
Effort:        low | medium | high
Budget:        <tool calls or minutes>
Assumed:       <decision | reversible: yes|no>
Blocked:       <item | what would unblock> | none
Stop:          gate retried twice, then blocked; any block item ends the run
Next:          <skill path> | answer
```

## Related

- [scoping-tasks](../scoping-tasks/SKILL.md) runs when the deliverable cannot be named.
- [planning-work](../planning-work/SKILL.md) takes over when the chain has three or more steps.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) runs the brief this skill writes.
- [exploring-codebase](../exploring-codebase/SKILL.md) answers the question case at the cheapest tier.
- [authoring-skills](../authoring-skills/SKILL.md) turns a proven gap into a skill and closes it.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) supplies the pages step 4 reads first.
