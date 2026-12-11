---
name: tracing-runs
description: Records each event of a run as one JSON line in the trace folder of that run, saves command output as local evidence, and checks the trace format, so a reviewer in any harness can find where a run went wrong. Use when a run starts, when a command or gate result must become evidence, when a slice fails or blocks, or when you must read the history of a run.
---

# Tracing runs

A run leaves a history, not only an end state. Write one line for each event. Never edit a line you wrote.

Track this checklist:

```text
- [ ] 1. Your trace file has a start line
- [ ] 2. Each check command ran through the wrapper
- [ ] 3. Each assumption, gate, retry and block has a line
- [ ] 4. Each failure has a failure class
- [ ] 5. verify passes, and you wrote an end line (verify does not check for it)
```

## Write the trace

Each writer owns one file under `runs/<id>/trace/`. The orchestrator owns `run.jsonl`. A slice agent owns `s<N>.jsonl`. Two agents never share a file.

Resolve `<factory>` before the first command: `FACTORY_ROOT`, then `~/.factory` (`%USERPROFILE%\.factory` on Windows), then two folders above this skill's real path, then a clone of the library. When `<factory>/bin` is on `PATH`, `factory trace` below means `node <factory>/scripts/trace.mjs`.

1. Start your file. Repeat nothing later: `event` and `run` copy the actor, the model and the harness from this line. Pass the id of the native session and the path of its transcript when you know them.

   ```bash
   factory trace start runs/<id> --file run --actor orchestrator \
     --model <model id> --harness <harness name> [--session <id>] [--transcript <path>]
   ```

   The harness name is a plain word, such as `claude-code`, `opencode` or `codex`.

2. Run each command that proves something through the wrapper. It saves the output, hashes it, and returns the exit code of your command unchanged.

   ```bash
   factory trace run runs/<id> --file s2 --phase verify --slice 2 -- node scripts/check-skills.mjs
   ```

3. Write one line for each other event: `assume`, `gate`, `retry`, `block`, `handoff` and `end`. The tool refuses `command` here: a command line comes only from the wrapper in step 2.

   ```bash
   factory trace event runs/<id> --file run --phase plan --event assume \
     --summary "file placement follows the repo layout"
   ```

4. Give each `fail` and each `blocked` line a failure class. Use `unclassified` when you cannot tell. Do not guess.

   | Class | Meaning | Also do |
   | --- | --- | --- |
   | `skill-gap` | No skill covers this work | Add a row to `knowledge/gaps.md` |
   | `harness-limit` | This harness lacks a tool the job needs | Say which tool |
   | `model-error` | The agent made a mistake | Name the mistake in the summary |
   | `environment` | A network, permission or missing dependency | Name it |
   | `spec` | The brief or the exit test is unclear or wrong | Quote the unclear words |
   | `unclassified` | The cause is not known yet | Come back and append the cause |

5. Append an `end` line with the outcome of the run or the slice. Then, before the report, run `factory trace verify runs/<id>`. A problem blocks the report. `verify` checks the format only: it does not check that an `end` line exists, or that your commands ran.

## Rules

- Append only. To correct a line, write a new line that says what changed.
- Never write a secret, a token or a password in a summary. The tool cuts common shapes from a summary and from the saved output, but it is a filter and not a guarantee. The live echo of a wrapped command is not filtered, and the native transcript of your harness keeps it.
- The tool exits 64 on a usage error and the command did not run, and 70 on an internal error. `run` also gives 127 for a program that is missing, 126 for one that cannot be executed, and 128 plus the signal number for a command that a signal killed. Any other exit code is the code of your command, so a 64 that comes with a new trace line is your command's.
- A summary is one sentence of at most 200 characters. Put detail in the command output, not in the summary.
- A slice agent returns its Output block with the slice id and writes a `handoff` line. The orchestrator is still the only writer of `RUN.md`.
- Commit `trace/*.jsonl` with the run record. Do not commit `evidence/`: it holds full output and is local. The hash in the trace shows whether a later copy still matches.
- If the harness cannot run scripts, append the same JSON lines by hand with the same fields. Omit `evidence` and put the command and its exit code in the summary. `verify` still checks the lines.

## Line format

One JSON object per line, in this order:

```text
v:1  ts:<UTC, to the second>  seq:<1,2,3...>  actor  model  harness
phase:<adopt|intake|scope|discover|plan|explore|build|verify|review|report|curate>
slice:<number|null>  event:<start|assume|command|gate|retry|block|handoff|end>
summary  outcome:<pass|fail|blocked|info>  [failure_class]  [evidence:{exit,ms,out,sha}]
```

`seq` starts at 1 in each file. The first line is the only `start` line. The `start` line may also carry `session` and `transcript`, which link to the native log of the harness.

A job type has stations that are not phases. Write the phase in this table:

| Station | Phase |
| --- | --- |
| `write`, `derive`, `audit`, `fix` | `build` |
| `claims`, `re-audit` | `verify` |
| `triage` | `plan` |

## Read a trace

1. Run `factory trace verify runs/<id>`. Fix a format problem first, because a broken line hides the cause.
2. Find the first failure: `grep -nE '"outcome": ?"(fail|blocked)"' runs/<id>/trace/*.jsonl`.
3. Open the file named in `evidence.out` for that line. It is local, so a fresh clone does not hold it.
4. Read the lines before the failure in the same file. The cause is usually one `assume` or one skipped check earlier.
5. Follow `session` and `transcript` on the `start` line to the native log when the trace is not enough.

## Output

```text
Trace:    runs/<id>/trace/<file>.jsonl
Lines:    <count>
Verify:   ok | <problems>
Failures: <seq: failure_class - one line each> | none
```

## Related

- [orchestrating-factory](../orchestrating-factory/SKILL.md) starts the run and owns `run.jsonl`.
- [verifying-changes](../verifying-changes/SKILL.md) supplies the commands that the wrapper records.
- [authoring-skills](../authoring-skills/SKILL.md) takes a `skill-gap` failure through `knowledge/gaps.md`.
- [diagnosing-failures](../diagnosing-failures/SKILL.md) finds the cause when the trace shows a failure and not why.
