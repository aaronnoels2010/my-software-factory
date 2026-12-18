# harness-smoke

Purpose: proves one installed harness end to end: a fixed prompt runs in a
temporary project, the reply is scored against the result envelope and the
expected route, the `factory-knowledge` MCP `status` call is probed, session
priming is probed with seeded stores, and a Markdown report records each
verdict.

Entry points:

- `scripts/harness-smoke.mjs:1` runs the smoke; flags `--list`, `--harness`,
  `--timeout`, `--out`, `--no-save`, `--dry-run`, `--json`, `--check`.
- `runs/<date>-harness-smoke/REPORT.md` is the default report.

Invariants:

- A harness reply passes only when `check-report.mjs` accepts the envelope,
  Outcome is `answered`, the Chain names `analyzing-data` (after the optional
  leading `orchestrating-factory` and `triaging-requests`) and no other skill.
- A missing CLI is reported as SKIP, not FAIL.
- The priming probe seeds temporary memory, goal and todo stores and checks
  that `memory-prime.mjs` emits the digest, open goal and open todo.
- The MCP probe sends JSON-RPC initialize, tools/list and a `status` call over
  stdio and expects all 26 tools, including evidence and context-index tools.
- Reports land under `runs/`; `--no-save` skips the file.

Guard: `node scripts/harness-smoke.mjs --check` uses mock harness scripts to
score good and bad replies.

Gotchas:

- The smoke spends tokens in the real harness; use `--dry-run` to plan and
  `--harness` to limit the set.
- The priming probe runs in the factory checkout, not the installed copy.
- A harness that needs login or a model flag not set in the CLI prints FAIL
  with the captured error; read the harness section of the report.
- Score only stdout (the assistant reply). Tool logs on stderr can quote envelope
  fields and look like duplicate fields. Copilot CLI runs with `--allow-all` so
  its noninteractive smoke can read the factory outside the temp project.

Basis: scripts/harness-smoke.mjs@b52bbb106e25, scripts/check-report.mjs@8e6866e89852, scripts/memory-prime.mjs@927221b3ee37, scripts/knowledge-mcp.mjs@fba5d58ab22b, scripts/status.mjs@54f274cbc2f9
