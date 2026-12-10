# Runner

Purpose: unattended execution of the skill loop. One CLI takes a question to a
checked output in any supported harness, without a person in the loop.

Entry points:

- `scripts/factory.mjs` — CLI: `run`, `doctor`, `adopt`, `eval`, `explain`, `--check`.
- `scripts/tiers.json` — T1/T2/T3 model IDs per harness, with fallbacks.
- `scripts/job-types.json` — evidence shapes per job type; unknown types fall
  back to `composed`.
- `evals/golden.json` — ten golden prompts for `factory eval` (stub mode).

Invariants and their guards:

- The model proposes, the runner disposes. Triage JSON is validated before
  any work; invalid replies retry once, then block at intake.
- The runner runs the exit test itself and stores output, exit code and hash.
  Guard: `factory --check` S4 fixtures; checker v2 evidence-format rule.
- Skills are injected by the runner, never trusted to harness discovery.
  Guard: S2/S3 fixtures; doctor flag probes per adapter.
- Gates, levels and the block list never change at run time. Unknown
  questions take composed routes or candidate skills.
- Owner decisions end `candidate`. Guard: S8 fixture; `knowledge/delegation.md`.
- Landing is an L1 local commit via a runner branch and fast-forward merge.
  Guard: S4g fixture asserts the commit lands on the target branch.
- The protection gate diffs the worktree before the exit test and again at
  landing. Writes outside the deliverable or onto a `Protected:` path fail
  the gate, block the run, and land nothing. Guard: S4i fixture.
- Level flags map per harness: L0 runs read-only (plan agent, plan
  permission mode with edit tools denied, read-only sandbox, denied write
  tools). Guard: S3L fixtures assert the flags in every adapter command.
- Attempt 3 escalates to the first model of the next tier. Guard: S4j
  fixture reads the stub call models.
- Budget caps (turns, minutes, cost) parse from the brief budget text and
  stop the slice at the first cap hit. Absent usage records as
  `unmeasured`, never as zero. Guards: S4k and S4n fixtures.
- Candidate skills in `runs/<id>/skills` join the skill list; an unknown
  skill writes a candidate gap row. Guard: S4l fixture.
- Blocked intake and manual paths write a complete BRIEF/RUN/REPORT set.
  Guard: S4m fixtures run the checker on both paths.
- The reviewer model differs from the build model, and the gate evidence
  records the real harness:model identities. Guard: S4n fixture.
- Factory root resolution carries no fixed clone path: `FACTORY_ROOT`
  env, then the skill folder real path, then a clone search. Scripts
  locate their own data from `import.meta.url`; `adopt` records the
  absolute factory script paths for the machine in the target
  `knowledge/adoption.md`. Guard: S5 fixture.

Gotchas:

- Codex model IDs in `tiers.json` are unverified on the owner machine (binary
  absent 2026-12-10). Doctor must confirm before a live Codex run.
- Live `factory eval` runs on demand only. CI uses the stub adapter.
- The runner writes trace lines itself (S4). `scripts/trace.mjs verify` runs
  in the same verify gate; the runner does not replace it.

Design: `runs/20261210-runner-mvp/DESIGN.md`.

Basis: scripts/factory.mjs@c5abc59f2c12, scripts/check-run.mjs@8bd9fd0dc7de
