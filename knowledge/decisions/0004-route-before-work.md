# 0004. Route every request through one table before work starts

- Status: accepted
- Date: 2026-12-08
- Deciders: library owner

## Context and Problem Statement

The library had one skill per job but no skill for the job of choosing. A request arrived, and the agent picked a chain from the 18 loaded descriptions, with no stated model tier, budget or stop condition. In an unattended run that choice is never corrected by a person, so a wrong pick costs a whole run. The same job also appeared under several names in one harness, so the pick was not repeatable.

## Considered Options

1. Keep routing implicit in each skill description.
2. Add one routing skill with a single table, and route every request through it.
3. Add a router per harness, outside the library.

## Decision Outcome

Chosen option: "2", because the choice of chain is one job, it must be identical in every harness, and a table is cheaper to review than 24 descriptions.

### Consequences

- Good: the chain, the tier and the stop condition are recorded in the brief, so a run can be compared with another one.
- Good: a missing row is a visible gap, and a duplicated trigger is a conflict in one file.
- Bad: every new skill needs one table row, and nothing checks that yet beyond the index check.
- Bad: the tier mapping stays per harness, because model names change faster than the table.
