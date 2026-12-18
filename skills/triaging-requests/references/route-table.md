# Route table

One row per kind of request. Match the person's words first, then the artefact.
The row fixes the chain, the tier and the outcome, so the same kind of request
gets the same approach every time. It is not a closed list: when no row fits,
compose a chain and record `Route: composed`. A composed route used twice
becomes a row.

| The request sounds like | Chain | Tier | Outcome |
| --- | --- | --- | --- |
| any new request, no plan yet, where do I start | [triaging-requests](../../triaging-requests/SKILL.md) | T1 | classified chain, tier and outcome |
| map this repo, repo map missing or stale | [mapping-repos](../../mapping-repos/SKILL.md) | T1 | repo map with verified Basis hashes |
| where is code in the repo map, query the map | [navigating-repos](../../navigating-repos/SKILL.md) | T1 | answer with `path:line` from the map |
| install the knowledge server, MCP tools missing | [installing-knowledge-mcp](../../installing-knowledge-mcp/SKILL.md) | T1 | server configured and `doctor` ok |
| analyze this data, summarize this CSV, chart these numbers, calculate a mean or median | [analyzing-data](../../analyzing-data/SKILL.md) | T1 | answer with computed result and check |
| write an email, status update, announcement, rewrite this text | [writing-communication](../../writing-communication/SKILL.md) | T1 | draft with audience, purpose and open items |
| prepare a meeting, meeting notes, agenda, action items | [running-meetings](../../running-meetings/SKILL.md) | T1 | agenda or notes with owners and dates |
| project status, roadmap, non-code plan, risks and next actions | [managing-projects](../../managing-projects/SKILL.md) | T2 | status with milestones, actions and risks |
| where is X, how does X work, who calls X | [exploring-codebase](../../exploring-codebase/SKILL.md) | T1 | answer with `path:line` evidence |
| why is it like this, was this deliberate | [reading-history](../../reading-history/SKILL.md) | T1 | answer citing commits or decisions |
| does library X do Y, what changed in version N | [researching-sources](../../researching-sources/SKILL.md) | T1 | answer with versioned citation |
| it is broken, why does it fail, fix this error | [diagnosing-failures](../../diagnosing-failures/SKILL.md) -> [implementing-changes](../../implementing-changes/SKILL.md) | T2 | cause at `path:line`, test red then green |
| does this still work, run the checks | [verifying-changes](../../verifying-changes/SKILL.md) | T1 | pass / fail / not-run list |
| does this screen work, check the page | [verifying-ui](../../verifying-ui/SKILL.md) | T2 | screenshots, console and request findings |
| add X, build X, implement X (one file tree) | [implementing-changes](../../implementing-changes/SKILL.md) -> [verifying-changes](../../verifying-changes/SKILL.md) | T2 | diff + green check |
| add X, build X (several file trees) | [scoping-tasks](../../scoping-tasks/SKILL.md) -> [planning-work](../../planning-work/SKILL.md) -> [orchestrating-factory](../../orchestrating-factory/SKILL.md) -> [reviewing-code](../../reviewing-code/SKILL.md) | T2 | diff + green check + review verdict |
| write tests for X, raise the coverage | [implementing-changes](../../implementing-changes/SKILL.md) -> [verifying-changes](../../verifying-changes/SKILL.md) | T1 | new tests + green suite |
| clean this up, refactor, remove duplication | [scoping-tasks](../../scoping-tasks/SKILL.md) -> [implementing-changes](../../implementing-changes/SKILL.md) -> [verifying-changes](../../verifying-changes/SKILL.md) | T2 | diff, behavior unchanged, suite green |
| simplify before commit, the simplify nudge stopped a commit | [simplifying-code](../../simplifying-code/SKILL.md) -> [verifying-changes](../../verifying-changes/SKILL.md) | T2 | fixes with `path:line`, behavior unchanged, verify green, commit run again |
| review this, check this diff, check this PR | [reviewing-code](../../reviewing-code/SKILL.md) | T2 lead; T1 x4 lenses | verdict + findings per lens with severity and `path:line` |
| is this secure, audit the repo, what is the risk | [auditing-code](../../auditing-code/SKILL.md) | T3 | ranked findings with evidence |
| write the README, write docs, derive the changelog | [writing-docs](../../writing-docs/SKILL.md) -> [verifying-claims](../../verifying-claims/SKILL.md) | T2 | document + claims verdict |
| read this PDF, Word or Excel and use it | [ingesting-documents](../../ingesting-documents/SKILL.md) -> [deriving-requirements](../../deriving-requirements/SKILL.md) | T2 | extracted content + candidate requirements |
| turn this into requirements, write the spec | [deriving-requirements](../../deriving-requirements/SKILL.md) | T2 | candidate requirements with sources |
| design this, which architecture, what are the trade-offs | [designing-architecture](../../designing-architecture/SKILL.md) | T3 | options, trade-offs, candidate decision |
| challenge this idea, get other perspectives | [facilitating-panels](../../facilitating-panels/SKILL.md) | T3 | perspectives, risks, open questions |
| try this idea, prototype it, mock it up | [prototyping-ideas](../../prototyping-ideas/SKILL.md) | T2 | bounded prototype + finding |
| onboard this repo, we meet a new repo | [adopting-repos](../../adopting-repos/SKILL.md) | T1 | `knowledge/adoption.md` (scaffold with `scripts/adopt-repo.mjs`) |
| split this work, run it in parallel | [planning-work](../../planning-work/SKILL.md) | T2 | slices with groups, files and checks |
| run this to the end, unattended, overnight | [orchestrating-factory](../../orchestrating-factory/SKILL.md) | T2 | `runs/<id>/RUN.md` with report |
| hand off, where do I pick up, summary for the next session | [handing-off-work](../../handing-off-work/SKILL.md) | T1 | `runs/<date>-handoff/HANDOFF.md` |
| merge the slices, open the PR, revert this | [landing-changes](../../landing-changes/SKILL.md) | T2 | one branch, commits, PR text |
| remember this repo, keep this knowledge | [maintaining-workspace-knowledge](../../maintaining-workspace-knowledge/SKILL.md) | T1 | updated `knowledge/` pages |
| make a skill for this, this keeps happening | [authoring-skills](../../authoring-skills/SKILL.md) | T2 | skill folder + passing check |
| improve the factory, repeated route failure, measured skill or threshold change | [improving-factory](../../improving-factory/SKILL.md) -> [verifying-changes](../../verifying-changes/SKILL.md) -> [reviewing-code](../../reviewing-code/SKILL.md) | T2 implement; T3 review | isolated candidate, baseline/candidate delta, regression evidence, review verdict and rollback path; apply and adoption need separate explicit authorization |

## Tiers

The tier names a role. The model for each tier and harness lives only in
`scripts/tiers.json`; see [orchestrating-factory](../../orchestrating-factory/SKILL.md#model-selection).

| Tier | Use for | Effort |
| --- | --- | --- |
| T1 cheap | read, search, record, verify a named check, one file, one review lens | low |
| T2 standard | implement, review, diagnose, write a document | medium |
| T3 deep | design, audit, panel, a decision with trade-offs | high |

## Cost rules

1. Start at the row's tier. Escalate one tier after a failed check. Two escalations are the maximum.
2. A third failure ends the slice as `blocked`. Report it; do not retry a fourth time.
3. A slice with no named check is not schedulable. Send it to [scoping-tasks](../../scoping-tasks/SKILL.md).
4. A question costs no plan, no review and no subagent unless the read is long.
