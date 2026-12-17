---
name: improving-factory
description: Turns repeated, measured failures into reviewed improvement candidates in an isolated worktree without changing the canonical factory. Use when the same route or check fails repeatedly, or when a proposed skill, routing or threshold change needs outcome evidence before adoption.
---

# Improving the factory

The default output is a candidate and a report, not a change to the installed
factory. The canonical tree is read-only until a separate, explicitly
authorized apply step.

```text
- [ ] 1. Repeated failure and capability identified
- [ ] 2. Dry-run worktree isolated from the canonical tree
- [ ] 3. Baseline and candidate run the same outcome suite
- [ ] 4. Outcome, regression and static gates pass; manual review records score delta, cost and network allowance
- [ ] 5. Independent review and rollback evidence recorded
- [ ] 6. Apply, adoption and rollback remain separate decisions
```

## 1. Qualify the evidence

Use an outcome suite or another reproducible verifier. Record the route ID,
failure window, minimum sample count, case IDs and source run artifacts. Two
uses of a composed chain or two failures of one route are the default learning
signal; a capability may require a larger window.

Do not infer a failure from elapsed time alone. A stuck turn is a harness or
progress failure; a poor result with normal latency is a model or prompt
failure; a missing capability is a factory change. Record the classification.

## 2. Isolate the candidate

Run `scripts/improve-factory.mjs` in dry-run mode first. Give it the source
commit, project directory, outcome evidence and verifier. The candidate gets a
separate worktree and candidate ID. Treat input runs and model output as
untrusted. The script binds each eval harness to a copy of the candidate with no
expected-answer files; it does not sandbox network or command execution, so the
operator must enforce the allowlist and deny unapproved network use manually.

Record the canonical tree status before and after generation. A candidate that
writes outside its worktree is rejected even when its score improves.

## 3. Compare outcomes

Run the same suite and case IDs against the canonical baseline and candidate.
The engine checks the previously failing case, untouched routing/outcome
holdouts, the complete routing suite, static checks and a cold fresh-agent run.
The candidate must reach the case's minimum score and improvement delta and
stay within its cost ceiling; these numeric delta and cost criteria are manual
review evidence because the engine does not currently measure tokens or cost.
A structural suite failure is a failed candidate, not a missing baseline to
ignore.

Import measured results with `node scripts/evidence.mjs import <results.jsonl>`,
then inspect `rollup --json` and `advice --json`. Rollups group route, harness
and model; unknown tokens and cost stay `null` and are never treated as zero.
`advice` ranks eligible routes by known cost, latency and lexical fallback and
never changes config. Once a passing result exists, inspect a cited pack with
`node scripts/context-index.mjs pack --query "<skill or verifier>" --budget
4000` or `impact <path>`; the index is a rebuildable cache, not a replacement
for code evidence.

Use an anti-regression suite with previously passing cases. A win that breaks
an untouched case is a rollback result. Keep model, prompt, tool and factory
versions with the measurements so an unrelated change cannot explain the win.

## 4. Review and decide

A reviewer using a different model than the writer inspects the diff, outcome
delta, cost and rollback path. Follow
[the improvement gates](../orchestrating-factory/references/improvement-gates.md).
The lifecycle is:

```text
candidate -> verified -> approved -> applied -> adopted
                    -> rejected       applied -> rolled_back
```

Verification is not approval, and approval is not installation or promotion.
Apply requires explicit authorization, the expected target revision and a
recheck. Adoption requires stable repeated outcomes and an owner decision; a
single passing experiment is not adoption. Every stage records the evidence
and rollback command or revision.

## 5. Stop safely

Stop on a canonical-tree change, unapproved network or command, protected
path, secret, failed regression, missing baseline, schema error or third
failed verifier; network and command allowlisting require operator enforcement.
Leave the candidate for inspection and report `blocked` or `candidate`; never
claim the factory improved from a proposal alone.

## Related

- [orchestrating-factory](../orchestrating-factory/SKILL.md) supplies tiers, isolation and review.
- [triaging-requests](../triaging-requests/SKILL.md) identifies the route and expected outcome.
- [verifying-changes](../verifying-changes/SKILL.md) supplies the executable exit test.
- [reviewing-code](../reviewing-code/SKILL.md) supplies the independent verdict.
- [authoring-skills](../authoring-skills/SKILL.md) covers the content of a skill candidate.
- [landing-changes](../landing-changes/SKILL.md) covers an explicitly authorized apply or rollback.
