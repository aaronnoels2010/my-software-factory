# tracing

Purpose:      Records the history of a factory run as append-only JSON lines, so a reviewer in any harness can trace where a run went wrong.
Entry points: `scripts/trace.mjs:1` -> the start, event, run and verify commands; `skills/tracing-runs/SKILL.md:1` -> the procedure every agent follows
Depends on:   skill-library
Depended on by: none yet; the audit script (step 2) will read the trace

## Invariants

| Invariant | Guarded by |
| --- | --- |
| One trace file has one writer | the skill rule; a lock keeps `seq` unique if the rule breaks |
| A line is appended and never changed | the skill rule; `seq` must rise by 1 from 1 |
| The first line is the only `start` line | `verify` |
| A `fail` or `blocked` line carries a `failure_class` | `event`, `run` and `verify` |
| `--file` is a plain name, so a path never leaves `trace/` | `scripts/trace.mjs --check` |
| A saved output file matches `evidence.sha` when it exists | `verify` |
| A secret shape is cut from a summary and from saved output | `redact`, best effort only |

## Gotchas

- `evidence/` is not committed (`.gitignore`). A fresh clone has the hashes and no output, so `verify` accepts a missing file.
- The wrapper returns the exit code of the wrapped command (127 missing, 126 not executable, 128 plus the signal when killed), also when the trace line cannot be written. A signal reaches the command, not its descendants; the pipes of a lingering descendant are closed after 200 ms of quiet and after 2 s at most, unless a slow reader still reads the echo (then it waits for the reader, so no output is lost). A reader that closes early stops the echo and does not block the command. Its own codes are 64 for a usage error, where the command did not run, and 70 for an internal error.
- Each write takes a lock, a `<file>.lock` folder made with `mkdir`. A lock older than 5 seconds counts as a crash leftover.
- Every regex in `redact` must stay bounded or start on a literal. The self test times `redact` on a list of hostile shapes (one long line, and many lines just under the cut) and on 24 random texts of 300 KB, and a line over 8192 characters is cut and marked. A prefix pattern on word characters, or an unbounded scan after a literal, is quadratic. Redaction works per line, so a secret on the line after its key is not found.
- The redaction filter is a filter. Do not rely on it to hold a secret that you chose to print.
- `verify` checks format, not truth. It cannot tell that an agent skipped a check. The audit script in step 2 owns that.
- The design and its open questions are in `runs/20261210-tracing-runs/DESIGN.md`.

Basis: scripts/trace.mjs@f17314b165e0, skills/tracing-runs/SKILL.md@2f514ff87f34
