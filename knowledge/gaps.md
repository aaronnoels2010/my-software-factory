# Gaps

A gap is a capability no skill covers. It is raw material for a skill, and the
only door into `authoring-skills` without a repeat.

Format: `G-<n> | capability | first seen | evidence | status`

Status: `open` (no proven procedure yet, including a failed attempt), `candidate` (invented by a run, not yet promoted), `proven` (the run did the work and its check passed), `skill written: skills/<name>`, `rejected` (not a class-level capability, with the reason).

G-1 | CI pipeline configuration: a workflow that runs the suite on every push and fails on a red test | cold run 2026-12-08, fixture `norow` | `.github/workflows/verify.yml` on `main`; verify run 48560965299 green 2026-12-10 | proven
