# Tracing runs

Design note. Standard: Google design doc.
Status: accepted for step 1. Steps 2 and 3 are open.

## Context

A factory run leaves three files: `BRIEF.md`, `RUN.md` and `REPORT.md`
(`skills/orchestrating-factory/references/run-record.md`). They describe the
state of a run. They do not describe its history.

- `RUN.md` is a snapshot. A slice row changes its status in place, so the order
  of events is lost.
- A row has no timestamp, no actor and no command output. A `done` row holds
  free text as evidence.
- `scripts/check-run.mjs` checks that the text exists. It does not check that
  the text is true (`scripts/check-run.mjs:1`).
- Each harness keeps its own native log in its own format. The factory runs in
  Claude Code, omo/senpi, OpenCode and Codex, so no single native log can serve
  as the trace.

When a run goes wrong, a reviewer has the outcome and no path to the cause.

## Goals

- Record each event of a run in one format that every harness can write.
- Make a recorded command re-checkable: its exit code, its duration and a hash
  of its output are in the trace, and the output is on disk.
- Name the cause class of each failure, so a failure can feed
  `knowledge/gaps.md` and not stay a one-off.
- Work with no hook, no plugin and no network. A shell or a file write is enough.
- Keep the format small enough that an agent can write a line by hand.

## Non-goals

- No audit logic in this step. `audit-run.mjs` is step 2.
- No parse of native harness logs. The trace only points to them.
- No dashboard, no server and no database.
- No change to `check-run.mjs` or to the run record templates.

## Design

### Files

```text
runs/<id>/trace/run.jsonl        written by the orchestrator
runs/<id>/trace/<slice>.jsonl    one file per slice, written by that slice's agent
runs/<id>/evidence/<file>-<seq>.txt   full output of a recorded command, local only
```

One file has one writer, so the rule of one writer per path holds. A line is
appended and never changed.

### Line format

One JSON object per line, version 1.

| Field | Type | Rule |
| --- | --- | --- |
| `v` | number | always `1` |
| `ts` | string | UTC, ISO 8601, second precision |
| `seq` | number | starts at 1 in each file and rises by 1 |
| `actor` | string | agent id, for example `orchestrator` or `writer-2` |
| `model` | string | model id, or `unknown` |
| `harness` | string | for example `claude-code`, `opencode`, `codex`, or `unknown` |
| `phase` | string | `adopt`, `intake`, `scope`, `discover`, `plan`, `explore`, `build`, `verify`, `review`, `report` or `curate`. The agent maps a station of a job type to one of these before it writes the line (the tool rejects a station name): `write`, `derive`, `audit` and `fix` to `build`; `claims` and `re-audit` to `verify`; `triage` to `plan`. |
| `slice` | number or null | slice number, or `null` for a run event |
| `event` | string | `start`, `assume`, `command`, `gate`, `retry`, `block`, `handoff`, `end` |
| `summary` | string | one sentence, at most 200 characters, redacted |
| `outcome` | string | `pass`, `fail`, `blocked` or `info` |
| `failure_class` | string | required when `outcome` is `fail` or `blocked` |
| `evidence` | object | optional: `exit`, `ms`, `out`, `sha` |
| `session`, `transcript` | string | optional, on the `start` event: the link to the native log. Only the writer puts them there; `verify` does not check it. |

`failure_class` is one of `skill-gap`, `harness-limit`, `model-error`,
`environment`, `spec` or `unclassified`. A tool that cannot judge a failure
writes `unclassified`. A silent default would hide it.

### Commands

```text
node scripts/trace.mjs start  <runDir> --file <name> --actor A --model M --harness H [--phase P] [--slice N] [--summary S] [--session S] [--transcript T]
node scripts/trace.mjs event  <runDir> --file <name> --phase P --event E --summary S [--slice N] [--outcome O] [--failure-class C]
node scripts/trace.mjs run    <runDir> --file <name> --phase P [--slice N] [--failure-class C] -- <command> [args]
node scripts/trace.mjs verify <runDir>
node scripts/trace.mjs --check
```

- `event` writes the events `assume`, `gate`, `retry`, `block`, `handoff` and
  `end`. It rejects `start` and `command`: a command line comes only from `run`,
  so that it carries evidence.
- `start` writes the first line of a file. Its phase is `intake` unless `--phase` says otherwise. `event` and `run` copy `actor`,
  `model` and `harness` from that line when the flags are absent. This removes
  the need to repeat them, and the shell keeps no state between calls.
- `run` starts the command with no shell, so a value is never parsed as shell
  text. It joins stdout and stderr, redacts secrets, saves the result under
  `evidence/`, and appends a `command` event. It returns the exit code of the
  command, so a harness sees the same result as without the wrapper, even when
  the trace line cannot be written: the tool then prints the error and still
  returns the code of the command. A program
  that is missing gives 127, one that cannot be executed gives 126, and one that
  a signal killed gives 128 plus the signal number, as a shell does. A SIGINT,
  SIGTERM or SIGHUP for the wrapper goes to the command, and the trace still gets its line. The signal
  reaches the command itself, not its descendants. A descendant that keeps the
  output pipes open after the command exits is given 200 ms of quiet, and never
  more than 2 seconds in all, then the pipes are closed, so the wrapper does not
  wait for a background server. One exception: while a slow reader still reads
  the echo, the wrapper waits for it, so that no output is lost. A reader that
  never reads therefore holds the wrapper after the command has finished. A reader that closes early (`run ... | head -1`)
  stops the echo and does not block the command; the saved output still fills.
- `verify` checks every line of every file in `trace/`: valid JSON, required
  fields, known values, rising `seq`, and a `failure_class` on each failure.
  When an `evidence.out` file is on disk, its hash must match `evidence.sha`. A
  missing file is not an error, because `evidence/` is not committed and a fresh
  clone does not hold it.
- `--check` is the self test, in the style of `knowledge-mcp.mjs --check`. It
  counts only as the first argument, so a wrapped command may use `--check`.
- Flags come in name and value pairs. The first `--` in a name position starts
  the command, and a `--` in a value position is a value.
- The tool has its own exit codes: 64 for a usage error (the command did not
  run) and 70 for an internal error. `verify` gives 1 for a problem. These
  codes stay clear of the common 1 and 2 of a wrapped command.
- Two processes may write one file, so each write takes a lock (`<file>.lock`, a
  folder made with `mkdir`). The seq and the evidence name come from inside the
  lock. A lock older than 5 seconds is a leftover of a crash: the next writer
  renames it, checks its age again, and removes it, or puts it back when the
  lock proves to be fresh. A writer removes only a lock that still holds its own
  token. A writer that cannot take the lock within 10 seconds gives up with an
  internal error (exit 70) and writes no line. A holder that stays over 5
  seconds loses its lock, but a write takes milliseconds.

### Redaction

The tool replaces secret shapes with `[redacted]` in `summary` and in saved
output. It works one line at a time, apart from private key blocks, which span
lines. A line over 8192 characters is cut and marked `[line cut: N characters]`,
so no hostile line can make a rule slow. A secret on the line after its key
(`password:` then a newline) is not found. The rules in `LINE_RULES` and `BLOCK_RULE` cover, among others: `Bearer` and
`Authorization` values, `key`, `token`, `secret` and `password` assignments,
`--password` style flags and `curl -u user:pass`, passwords in URLs, cookies,
private key blocks (also PGP), JWTs, session ids and signatures, values with a
JSON-escaped quote, and the key formats of GitHub, GitLab, npm, Slack,
OpenAI-style `sk-` and AWS. This is a best effort
filter, not a guarantee. The live echo of a wrapped command is not filtered: the
tool passes it through unchanged, so the native transcript of the harness keeps
it. Only the saved copy and the summary are filtered. The skill tells the agent never to write a secret into
a summary.

### Storage

- `trace/*.jsonl` is committed. It is small, and a reviewer needs it.
- `evidence/` is not committed (`.gitignore`). Its content hash is in the trace,
  so a later reader sees whether a local file still matches.

### Fit with the factory

- `orchestrating-factory` starts a run, so it writes the `start` event. A
  harness that cannot run scripts appends the same lines by hand.
- The knowledge server indexes only `.md` files, so it does not read a trace. A
  reader uses `grep` on `trace/*.jsonl`, as the skill shows. Search over traces
  is not part of step 1.

## Alternatives

| Option | Why not |
| --- | --- |
| Parse each harness's native log | Four formats, all unstable, and a change in one harness breaks the audit. The trace links to the native log instead. |
| Hooks per harness | Not every harness has hooks, and each one differs. A hook is an optional extra for later. |
| Extend `RUN.md` with a log table | The file has one writer by rule, so parallel slices would queue behind it. The table also changes in place, which loses order. |
| OpenTelemetry | It needs a collector or a library. It breaks the rule of no dependency and no network. |
| SQLite | A binary file does not diff in a pull request. JSONL diffs, greps and appends. |

## Risks

- **An agent skips the trace.** A command that never ran through the wrapper
  leaves no line and no gap in `seq`, so `verify` cannot see it. Only the audit
  in step 2 can: it finds a `done` row with no command line. Step 1 alone cannot
  force the habit.
- **A secret reaches the trace.** The filter is best effort. Mitigation: commit
  only `trace/*.jsonl`, keep output local, and review the first real traces.
- **The wrapper changes a command's behavior.** The saved output joins stdout and
  stderr in the order they arrive, and a stream that arrives late can swap two
  lines. The saved output is cut at 1 MB. The exit code is unchanged.
- **Two writers share one file.** The lock keeps `seq` unique, so the file stays
  valid, but the order of lines then follows the lock and not the work. One file
  per writer remains the rule.
- **The format needs change.** The `v` field allows version 2 with no break.

## Open questions

- Should `failure_class` use a fixed list in a shared file that `gaps.md` also
  reads? Decide in step 2, when the audit reads the classes.
- Should step 3 add an optional hook adapter for one harness? Decide after the
  fault-injection run shows how often agents skip the trace.
