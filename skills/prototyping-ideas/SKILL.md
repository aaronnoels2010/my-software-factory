---
name: prototyping-ideas
description: Tests an uncertain idea with a bounded visual, interactive or technical prototype that carries a brand or generated theme. Use when a question needs an experiment before the team commits to implementation.
---

# Prototyping ideas

1. State the question, hypothesis, audience and observable exit test. Select a visual mockup, clickable flow or technical spike that can answer it.
2. Set the scope, time limit and output location. Reuse the repository's prototype conventions and protect real data, credentials and production systems.
3. Establish the theme before you build. Read the repository for a brand file, design tokens, a style guide or an earlier prototype.
   - If a brand exists, reuse its colour, type, spacing and tone, and cite where each value came from. Explore the organisation's public material when the repository has none.
   - If no brand exists, generate a small theme from the audience, the domain and the tone the result needs. Record why you chose it.
   - Keep one token block of about eight values and reuse it on every screen. Do not invent a second palette for the second screen.
4. Build only the paths the test needs, but build them finished: real content instead of lorem ipsum, one type scale, a consistent spacing rhythm, and every state the user meets (default, hover, focus, selected, disabled, empty, error). Check text contrast against WCAG 2.2 AA and use a darker brand variant where the brand colour fails.
5. Label simulated data, missing behavior and production limitations in the artifact or its handoff.
6. Exercise the prototype through its real surface. Run it, look at the rendered result and not only the source, and check the console, a narrow width and the keyboard path. Record the test, observations, failures and limitations; do not present a mock as working integration.
7. Report what the result supports and what remains unknown. Recommend discard, extend or rebuild; let the decision owner choose before production use.

Appearance is part of the test when the result must persuade someone. A wireframe answers the question and still fails the audience.

Record durable findings in the existing knowledge system, including the theme and its source so a later prototype starts from it. Use the Google design doc skeleton in [document templates](../writing-docs/references/templates.md) when a design note is needed.

## Related

- [facilitating-panels](../facilitating-panels/SKILL.md) challenges the hypothesis and result.
- [designing-architecture](../designing-architecture/SKILL.md) uses findings to evaluate design choices.
- [verifying-changes](../verifying-changes/SKILL.md) checks runnable changes.
