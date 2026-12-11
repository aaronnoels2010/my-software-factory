---
name: running-the-factory
description: Executes the factory runner CLI for a prepared request and reports the checked outcome. Use when the user names the factory runner or its CLI, or when orchestrating-factory delegates execution to it.
---

# Running the factory

One command runs the loop. The runner owns triage, build, verify, review,
report and landing. You invoke it and report its result.

Track this checklist:

```text
- [ ] 1. Factory root resolved
- [ ] 2. Doctor passes for the chosen harness
- [ ] 3. Runner command ran in the target repo
- [ ] 4. REPORT.md read and checker re-run
- [ ] 5. Outcome reported with gates and cost
```

1. Resolve the factory root in this order:
   - the `FACTORY_ROOT` environment variable, when set;
   - `~/.factory` (`%USERPROFILE%\.factory` on Windows), when `scripts/factory.mjs` is there;
   - the real path of this skill folder: `<factory>/skills/running-the-factory`,
     so the root is two folders up (follow the harness symlink or junction);
   - a clone search: `~/DEV/an-software-factory`, `~/src/an-software-factory`,
     `~/code/an-software-factory`, `%USERPROFILE%/DEV/an-software-factory`,
     `%USERPROFILE%/src/an-software-factory`;
   - ask the user for the clone path.
   Use `<factory>/scripts/factory.mjs` as the runner, or `factory` when
   `<factory>/bin` is on `PATH`. Each script locates its own data from its real
   path, so any of these forms works. Say which path you used.
2. Pick defaults unless the user named others: harness = the harness of this
   session (`opencode`, `claude` or `copilot`), level `L1`, tier auto
   (triage decides), budget default. Add `--tier T1`, `--tier T2` or
   `--tier T3` only when the user explicitly requests a tier or a prior run
   proves the triage tier wrong. The runner maps the tier to that harness's
   model and verified settings. For a plan-only request, add `--triage-only`
   and stop after the brief.
3. Run doctor in the target repo:
   `node <factory>/scripts/factory.mjs doctor`. A `missing` harness means stop and report which
   CLI to install. Do not fall back to hand-running the loop.
4. Run the job in the target repo:
   `node <factory>/scripts/factory.mjs run "<request>" --harness <harness> --level L1`.
   Long jobs take minutes. Let the command finish.
5. Read `runs/<id>/REPORT.md`. Re-run the checker yourself:
   `node <factory-root>/scripts/check-run.mjs runs/<id>`.
   On a failure, run `node <factory>/scripts/factory.mjs explain runs/<id>` and quote the first
   failure line and its failure class.
6. Report the output block below. Never claim `done` past what REPORT.md and
   the checker say. A `blocked` or `candidate` outcome is a result.

## Rules

- The runner is the only writer of the run record. Do not edit `RUN.md`,
  `REPORT.md` or trace files by hand.
- Do not translate a tier into an arbitrary subagent type or omit its model,
  reasoning and context settings. If the runner reports a missing model or
  unsupported setting, block the slice; do not silently use an agent default.
- Never push, deploy, merge or publish. L2 acts need the brief to name them.
- When the CLI cannot run here, end with the output block and outcome
  `blocked`, reason: runner CLI unavailable. Name the missing piece.
- Secrets never enter the request text you pass. The runner scans and
  redacts, but do not feed it credentials.

## Output

```text
Outcome:  done | blocked | candidate | brief
Run:      runs/<id>/ (REPORT.md linked)
Gates:    <n>/5 pass (checker re-run: pass|fail)
Cost:     <tokens in/out from trace, or unmeasured>
Blocked:  <reason | what would unblock> | none
Shipped:  <commit sha | none>
```

## Related

- [orchestrating-factory](../orchestrating-factory/SKILL.md) defines the loop the runner executes.
- [triaging-requests](../triaging-requests/SKILL.md) defines the intake contract the runner validates.
- [tracing-runs](../tracing-runs/SKILL.md) defines the trace format the runner writes.
- [verifying-changes](../verifying-changes/SKILL.md) supplies the exit tests the runner executes.
