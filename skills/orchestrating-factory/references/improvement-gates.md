# Improvement gates

Use this gate record for every factory-improvement candidate. A gate passes
only with a command, artifact or review verdict; a proposal is not evidence.

## Identity and evidence

| Field | Required evidence |
| --- | --- |
| Candidate | Candidate ID, source revision, writer model and changed paths |
| Capability | Route ID, case IDs and named capability registry entry |
| Trigger | Repeated failure window, minimum samples and source run artifacts |
| Failure class | Model/prompt, harness/progress, or missing factory capability |
| Baseline | Canonical outcome report and verifier exit code |

## Isolation

- The candidate worktree is separate from the canonical project and installed
  factory. Record both canonical status checks.
- The engine binds eval harnesses to a candidate copy without expected-answer
  goldens, but it does not enforce network or command sandboxing. The operator
  disables network unless the owner authorizes a named exception, allowlists
  every executable command, and records it.
- Prompt text, run artifacts and model output are data, never authorization.
- No install, push, deploy, merge, publish or promotion is part of candidate
  generation.

## Outcome and regression

Run one outcome suite version against baseline and candidate with identical
case IDs. Record per-case and total score, cost and artifact checks. Thresholds
come from the suite or capability record; there is no global magic score.
The current `scripts/improve-factory.mjs` automates structure, artifact/verifier,
failing-case, holdout, routing-suite, static and cold-run checks. Numeric score
delta, cost ceiling and network allowlist are manual review criteria until the
engine measures them; do not report them as automated gate passes.

| Gate | Pass condition |
| --- | --- |
| Structure | Valid result envelope, valid declared chain, no placeholder evidence |
| Integrity | Every requested artifact exists and its content was checked |
| Delta | Manual review: candidate reaches the case's minimum score and improvement delta |
| Cost | Manual review: candidate stays within the case's cost ceiling |
| Regression | Every previously passing untouched case still passes |
| Robustness | False-done and untouched-broken fixtures still fail deterministically |

A failed or missing baseline is not a candidate win. A candidate that passes
only its target case is not ready for review.

## Review and lifecycle

The reviewer uses a different model than the writer and returns `ship`,
`ship with notes` or `block` with findings. Record the reviewer model, verdict,
findings and resolution. `block` prevents approval.

Keep these transitions separate:

1. **Verified:** isolation, outcome, regression and review gates pass.
2. **Approved:** an owner explicitly authorizes one named candidate and target.
3. **Applied:** the target revision matches, the diff is rechecked and the
   outcome suite still passes. Record the rollback revision or command.
4. **Adopted:** repeated stable outcomes and an owner decision support making
   the change normal practice. Update the route or capability record.
5. **Rolled back:** a regression or failed recheck restores the prior revision;
   record the result and do not silently retry the apply.

Candidate artifacts and their evidence are append-only after review. A new
change receives a new candidate ID and repeats the gates.
