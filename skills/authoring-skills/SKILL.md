---
name: authoring-skills
description: Turns a problem that keeps returning, or a capability a run proved it lacked, into one skill that handles that class of problem, with a check that proves it. Use when the same failure or manual procedure has happened more than once, when a run hit a capability no skill covers and proved the procedure, or when someone asks for a skill for a specific kind of problem.
---

# Authoring skills

A skill is a procedure for a class of problem. Repetition is one proof of a
class. A proven gap is the other.

Track this checklist:

```text
- [ ] 1. CASE named: repeated twice, or a gap with a proven procedure
- [ ] 2. EXISTING SKILLS checked; extend one before you add one
- [ ] 3. LEVEL decided, and the class named in one clause
- [ ] 4. TRIGGER written as the words a request would contain
- [ ] 5. PROCEDURE taken from the case, each step with the failure it prevents
- [ ] 6. CHECK named last, and a second person can run it
- [ ] 7. CONTRACT satisfied from the template
- [ ] 8. CANDIDATE promoted only after a cold run passes
- [ ] 9. REPLACED skill, checklist or index row deleted in the same change
- [ ] 10. GAP row closed as `skill written` or `rejected`
```

1. Name the case the procedure comes from. It is one of two things:
   - the same failure or the same manual sequence, seen twice, or
   - one record in `knowledge/gaps.md` whose run did the work anyway and whose check passed.
   Record the run id, the files and the check. With neither, solve the case in front of you and do not write a skill.
2. Read the library index in `AGENTS.md` and the description of every skill near the problem. Extend the skill whose trigger already covers it. Two skills that answer the same request merge into one.
3. Decide where it belongs, and name the class in one clause. A problem that exists in one repository, one file format or one team belongs in that repository's instructions, not in this library. The class reads like "any Node repo with a test command and no CI". If the class is "this repository", it is not a library skill.
4. Write the trigger as the request a user would type, plus the situation that makes it apply. It goes in `description` after "Use when"; it is the router, so make it select this skill and no other.
5. Derive the steps from the case, not from imagination. Each step names its input, its output, and the failure it prevents or the decision it settles. Delete every step that has neither: knowledge the model already has, tool usage one harness does not share, or context that only repeats the step above.
6. Put the check last. It is the observation that shows the work is correct, in the form a second person can run: a command, a page, an assertion.
7. Satisfy the contract in [skills/README.md](../README.md): frontmatter, description form, body limit, References, standards. Copy the shape from `skills/_template/SKILL.md`. Do not restate the contract inside the new skill.
8. Prove it cold. Give a fresh agent the original problem and the new skill path, and nothing else. Compare what it produces with the accepted result of case one.
   - A step it skipped is not stated as required. Rewrite it as an instruction.
   - A step it invented is knowledge missing from the skill. Add it, or the skill is not finished.
   - If no fresh context is available, mark the skill unproven in the run record. Do not claim it works.
9. Delete what it replaced. A superseded skill, a duplicated checklist, or an old index row goes in the same change.
10. Close the gap. Write `skill written: skills/<name>` and the run id in its `knowledge/gaps.md` row. When the gap is not a class-level capability, write `rejected` and the reason in that same row, so no later run decides it again. A failed attempt is not a rejection: the row stays `open` and names the attempt in its evidence.

A skill born from a gap is paid for by the run that needed it. That run writes it; a later session does not.

A gap that blocks the work is written first, as a candidate at `runs/<id>/skills/<name>/SKILL.md`. The run uses it, proves it, then promotes it into `skills/`. A candidate is never linked and never indexed. A candidate names its check before first use, and it holds no step the run did not run.

A skill that fails its own check in two real runs is wrong. Delete it, reopen its gap, and put both run ids in that row's evidence. A skill keeps no exception to stay.

Never let a skill grow documentation: a tutorial, a rationale, or a copy of a tool manual does not belong in it. Keep the reason for a rule only where the rule looks wrong without it.

## Output

```text
Skill:      skills/<name>/SKILL.md
Trigger:    <the request shape it answers>
Level:      repo instruction | library skill
Class:      <the class in one clause>
Cases:      <repeated twice, or gap G-<n> with a proven procedure>
Check:      <the pass condition>
Cold run:   <agent -> result> | not run, unproven
Gap:        G-<n> closed as skill written | rejected | none
Merged:     <skill whose trigger moved here, or none>
```

## Related

- [scoping-tasks](../scoping-tasks/SKILL.md) bounds a problem before it becomes a skill.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) keeps the cases and the run record.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) runs the new skill inside the loop once it exists.
