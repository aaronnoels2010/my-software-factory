---
name: authoring-skills
description: Turns a problem that keeps returning into one new skill that handles that class of problem, with a test that proves it. Use when the same failure or manual procedure has happened more than once, or when someone asks for a skill for a specific kind of problem.
---

# Authoring skills

A skill is a procedure for a class of problem. One occurrence is not a class.

Track this checklist:

```text
- [ ] 1. TWO CASES named, with what they had in common
- [ ] 2. EXISTING SKILLS checked; extend one before you add one
- [ ] 3. TRIGGER written as the words a request would contain
- [ ] 4. PROCEDURE taken from the cases, each step with the failure it prevents
- [ ] 5. SKILL written from the template, contract satisfied
- [ ] 6. COLD RUN reaches the accepted result without extra hints
- [ ] 7. check-skills.mjs passes, links made, index row added
```

1. Name two real occurrences and the sentence they share: the same failure twice, or the same manual sequence done twice. If you cannot, fix the case in front of you and do not write a skill.
2. Read the library index in `AGENTS.md` and the description of every skill near the problem. Extend the skill whose trigger already covers it. Two skills that answer the same request merge into one.
3. Decide where it belongs. A problem that exists in one repository, one file format or one team belongs in that repository's instructions, not in this library.
4. Write the trigger as the request a user would type, plus the situation that makes it apply. It goes in `description` after "Use when"; it is the router, so make it select this skill and no other.
5. Derive the steps from the two cases, not from imagination. Each step names its input, its output, and the failure it prevents or the decision it settles. Delete every step that has neither: knowledge the model already has, tool usage one harness does not share, or context that only repeats the step above.
6. Put the check last. It is the observation that shows the work is correct, in the form a second person can run: a command, a page, an assertion.
7. Satisfy the contract in [skills/README.md](../README.md): frontmatter, description form, body limit, References, standards. Copy the shape from `skills/_template/SKILL.md`. Do not restate the contract inside the new skill.
8. Prove it cold. Give a fresh agent the original problem and the new skill path, and nothing else. Compare what it produces with the accepted result of case one.
   - A step it skipped is not stated as required. Rewrite it as an instruction.
   - A step it invented is knowledge missing from the skill. Add it, or the skill is not finished.
   - If no fresh context is available, mark the skill unproven in the run record. Do not claim it works.
9. Delete what it replaced. A superseded skill, a duplicated checklist, or an old index row goes in the same change.

Never let a skill grow documentation: a tutorial, a rationale, or a copy of a tool manual does not belong in it. Keep the reason for a rule only where the rule looks wrong without it.

## Output

```text
Skill:      skills/<name>/SKILL.md
Trigger:    <the request shape it answers>
Cases:      <two occurrences and what they shared>
Check:      <the pass condition>
Cold run:   <agent -> result> | not run, unproven
Merged:     <skill whose trigger moved here, or none>
```

## Related

- [scoping-tasks](../scoping-tasks/SKILL.md) bounds a problem before it becomes a skill.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) keeps the cases and the run record.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) runs the new skill inside the loop once it exists.
