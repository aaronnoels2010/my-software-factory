---
name: verifying-ui
description: Proves a screen, route, component or style change works by loading the real page, reading the console and the failed requests, capturing before and after screenshots at one viewport, and running the stated interaction. Use when a slice changes a page, a route, a component or a style, or when the exit test names a page instead of a command.
---

# Verifying a UI change

A screenshot proves pixels. Only an interaction proves behaviour.

Track this checklist:

```text
- [ ] 1. Exit test names a URL, a state and an observation
- [ ] 2. App started by the documented command
- [ ] 3. Console and network clean at the named state
- [ ] 4. Screenshots before and after, same viewport
- [ ] 5. Interaction run; effect read from the DOM
- [ ] 6. Evidence paths recorded with the slice
```

1. Copy the exit test from the scope. It names a URL, a state and an observation. If it names none, the slice is not testable: send it back to [scoping-tasks](../scoping-tasks/SKILL.md). Output: the exit test, in one line.
2. Start the app with the command the repository documents. Do not invent a start command or a port. Output: the command and the URL.
3. Load the route at the stated viewport and wait for the named state, not for a fixed delay. Output: the state you observed.
4. Read the console and the failed network requests. An uncaught error, a failed request or a hydration warning fails the check even when the page looks correct. Output: the error list, or clean.
5. Capture the page before the change and after it, at the same viewport and the same state. Output: two image paths with viewport, route and state in the name.
6. Run the interaction the change exists for. Read its effect from the DOM, the next screen or the stored value, not from the screenshot. Output: the effect and where you read it.
7. Return the Output block with the slice id. The orchestrator adds it to its report, or to `RUN.md` in unattended mode; that file has one writer. Then run the command checks with [verifying-changes](../verifying-changes/SKILL.md); a page check does not replace the suite.

## Rules

- A screenshot is evidence of pixels, not of behaviour. Never accept "it looks right".
- Test on test data only. Never on a production account or real personal data.
- A UI slice with no browser available is `blocked`, not `done`. Say what would unblock it.
- When the slice fetches data, the empty state and the error state are part of the check, not extras.
- Wait for the settled state. An animation or a skeleton screen is not the final state.
- An interactive control needs a name, a role and a visible focus. If the repository states keyboard support, reach the control with the keyboard and record it.
- Never compare a screenshot from one viewport or one zoom level with another.

## Output

```text
Exit test:     <url, state, observation>
Started:       <command> -> <url>
Viewport:      <width>x<height>
Console:       <errors> | clean
Network:       <failed requests> | clean
Screenshots:   <before> -> <after>
Interaction:   <action> -> <effect read from>
Accessible:    <name, role, focus> | not applicable
Verdict:       pass | fail | blocked (<reason>)
```

## Related

- [verifying-changes](../verifying-changes/SKILL.md) runs the command checks this skill does not replace.
- [implementing-changes](../implementing-changes/SKILL.md) writes the change and its test.
- [reviewing-code](../reviewing-code/SKILL.md) reviews the diff; this skill supplies the page evidence it needs.
- [prototyping-ideas](../prototyping-ideas/SKILL.md) uses the same screenshots to answer a design question.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) accepts this output as evidence for a UI slice.
