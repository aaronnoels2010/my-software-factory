# Copilot instructions

This repository is a harness-neutral skill library plus a factory runner.

- Skills live in `skills/<name>/SKILL.md`. One skill per job.
- Unattended runs go through `node scripts/factory.mjs run "<question>"`.
  The runner injects skill text; do not rely on skill discovery.
- Tier agents: `factory-t1` (cheap/read), `factory-t2` (standard/build),
  `factory-t3` (deep/design). See `scripts/tiers.json` for model IDs.
- Levels: L0 read-only, L1 edits + tests + local commits in a worktree,
  L2 only acts named in the brief. Never push or publish at L1.
- Evidence: a run is done only when `node scripts/check-run.mjs runs/<id>`
  passes. The runner writes trace lines; do not hand-write them.
