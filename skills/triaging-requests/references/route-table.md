# Route table

One row per job. Match the person's words first, then the artefact.

The table is the default for a request it already knows. It is not a closed list.
When no row fits, compose the chain from the single-job skills and record
`Route: composed`. A composed route used twice becomes a row.

| The request sounds like | Chain | Tier |
| --- | --- | --- |
| this has no plan or owner, route it | [triaging-requests](../../triaging-requests/SKILL.md) | T1 |
| where is X, how does X work, who calls X | [exploring-codebase](../../exploring-codebase/SKILL.md) | T1 |
| why is it like this, was this deliberate, when did this change | [reading-history](../../reading-history/SKILL.md) | T1 |
| does library X do Y, how do I call Y, what changed in version N | [researching-sources](../../researching-sources/SKILL.md) | T1 |
| it is broken, why does it fail, fix this error | [diagnosing-failures](../../diagnosing-failures/SKILL.md) | T2 |
| does this still work, run the checks | [verifying-changes](../../verifying-changes/SKILL.md) | T1 |
| does this screen work, check the page | [verifying-ui](../../verifying-ui/SKILL.md) | T2 |
| add X, build X, implement X | [scoping-tasks](../../scoping-tasks/SKILL.md) -> [planning-work](../../planning-work/SKILL.md) -> [implementing-changes](../../implementing-changes/SKILL.md) -> [verifying-changes](../../verifying-changes/SKILL.md) -> [reviewing-code](../../reviewing-code/SKILL.md) | T2 |
| write tests for X, raise the coverage | [scoping-tasks](../../scoping-tasks/SKILL.md) -> [implementing-changes](../../implementing-changes/SKILL.md) -> [verifying-changes](../../verifying-changes/SKILL.md) | T1 |
| clean this up, refactor, remove duplication | [scoping-tasks](../../scoping-tasks/SKILL.md) -> [planning-work](../../planning-work/SKILL.md) -> [implementing-changes](../../implementing-changes/SKILL.md) -> [verifying-changes](../../verifying-changes/SKILL.md) | T2 |
| review this, check this diff, check this PR | [reviewing-code](../../reviewing-code/SKILL.md) | T2 |
| is this secure, audit the repo, what is the risk | [auditing-code](../../auditing-code/SKILL.md) | T3 |
| write the README, write docs, derive the changelog | [writing-docs](../../writing-docs/SKILL.md) -> [verifying-claims](../../verifying-claims/SKILL.md) | T2 |
| read this PDF, Word or Excel and use it | [ingesting-documents](../../ingesting-documents/SKILL.md) -> [deriving-requirements](../../deriving-requirements/SKILL.md) | T2 |
| turn this into requirements, write the spec | [deriving-requirements](../../deriving-requirements/SKILL.md) | T2 |
| design this, which architecture, what are the trade-offs | [designing-architecture](../../designing-architecture/SKILL.md) | T3 |
| challenge this idea, get other perspectives | [facilitating-panels](../../facilitating-panels/SKILL.md) | T3 |
| try this idea, prototype it, mock it up | [prototyping-ideas](../../prototyping-ideas/SKILL.md) | T2 |
| onboard this repo, we meet a new repo | [adopting-repos](../../adopting-repos/SKILL.md) | T1 |
| split this work, run it in parallel | [planning-work](../../planning-work/SKILL.md) | T2 |
| run this to the end, unattended, overnight | [orchestrating-factory](../../orchestrating-factory/SKILL.md) | T2 |
| merge the slices, open the PR, revert this | [landing-changes](../../landing-changes/SKILL.md) | T2 |
| remember this repo, keep this knowledge | [maintaining-workspace-knowledge](../../maintaining-workspace-knowledge/SKILL.md) | T1 |
| make a skill for this, this keeps happening | [authoring-skills](../../authoring-skills/SKILL.md) | T2 |

## Tiers

| Tier | Use for | Typical effort |
| --- | --- | --- |
| T1 cheap | read, search, record, verify a named check, one file | low |
| T2 standard | implement, review, diagnose, write a document | medium |
| T3 deep | design, audit, panel, a decision with trade-offs | high |

The harness maps a tier to a model. Record that mapping as a `Tiers:` line in
`knowledge/adoption.md`, never in a skill, because model names change faster
than this table.

## Cost rules

1. Start at the lowest tier that can pass the check. Escalate one tier after a failed check. Two escalations are the maximum.
2. A third failure ends the slice as `blocked`. Report it; do not retry a fourth time.
3. A slice with no named check is not schedulable. Send it to [scoping-tasks](../../scoping-tasks/SKILL.md).
4. A question costs no plan and no review. Route it to one reader skill and stop.
