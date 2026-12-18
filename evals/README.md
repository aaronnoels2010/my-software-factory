# Factory evals

A portable prompt set that checks whether a harness routes requests to the right
factory skills and ends with a valid result envelope. Use it to compare Claude
Code, Codex, OpenCode, Gemini, Copilot and other setups on the same inputs.

## Run in a harness

1. Open a fresh session of the harness in a temporary copy of this repository.
2. Print the prompts and run each one separately:
   `node scripts/skill-eval.mjs --sheet`
3. Save each final reply, including its result envelope, as
   `runs/eval-<harness>/<case-id>.md`.
4. Score the whole set:
   `node scripts/skill-eval.mjs --score-dir runs/eval-<harness>`

A case passes when the result envelope passes
`scripts/check-report.mjs`, its `Outcome` matches the golden value, and its
`Chain` matches the expected chain. A leading `orchestrating-factory` and
`triaging-requests` in `Chain` are ignored. Check the golden set itself with
`node scripts/skill-eval.mjs --check`.

Expected prompts, chains and outcomes live in `evals/routing-golden.json`. Do
not show that file to the harness under test.

## Run live through harness CLIs

```bash
node scripts/skill-eval.mjs --live
node scripts/skill-eval.mjs --live --harness claude,opencode --case analyze-numbers
```

`--live` detects the installed harnesses (Claude Code, OpenCode, Copilot), copies
the factory into a temporary project per case, runs each prompt
noninteractively, scores the reply with the same rules as `--score`, and writes
`runs/<date>-skill-eval-live/REPORT.md`. Flags: `--harness`, `--case`,
`--max-cases`, `--timeout SECONDS`, `--out DIR`, `--no-save`, `--json`. A
missing CLI is reported as SKIP. This spends tokens in the real harness.

## Outcome suite

See [docs/OUTCOMES.md](../docs/OUTCOMES.md) for the complete eval-to-candidate
workflow. `--suite routing` is the default. Add `--suite outcome` to run tasks that
change a fixture and are checked by an external verifier.

```bash
node scripts/skill-eval.mjs --live --suite outcome
node scripts/skill-eval.mjs --live --suite outcome --harness claude --case node-bug-fix
node scripts/skill-eval.mjs --check --suite outcome
node scripts/skill-eval.mjs --sheet --suite outcome
```

Cases live in `evals/outcome-golden.json`. Each case names `id`, `prompt`,
`expectedChain`, `expectedOutcome`, `signature`, `target`, `fixture`, `verify`
(the external verify command), `allowedPaths` and `timeout` in seconds.
Fixtures are copied into a temporary project per case; the agent writes only
there.

- `signature` is a stable, unique case failure signature (for example
  `outcome:node-bug-fix`) and `target` is the single valid improvement target
  (`skill:<name>` for a skill directory, `route-table` or `tiers`). Both are
  validated; the target skill must exist and the golden set must have exactly
  one target per case.
- Successful and error JSONL records both carry `signature` and `target`,
  alongside `caseId` and `ok`, so `results.jsonl` can be fed directly to the
  improvement engine: `node scripts/improve-factory.mjs candidates --results
  <results.jsonl>`.
- Fixture directories live under `evals/fixtures/<name>`. Verifiers live under
  `evals/fixtures/verifiers/`, outside every fixture directory, so the agent
  cannot edit them. A verifier receives `EVAL_PROJECT` (and `EVAL_CASE_ID`) and
  can also take `{project}` in the command string. Exit 0 means every check
  passed, exit 1 means a task assertion or artifact check failed, and exit 2
  means verifier infrastructure failed. Module checks execute submitted code
  in a child process while trusted verifier assertions check a completed
  result; early `process.exit(0)` cannot pass.
- Each live case copies the selected factory to a temporary bound source of
  truth, binds project-local skills and instructions to it, and records
  `factoryContentHash`, `boundFactoryHash` and `selectedFactoryHashAfter` in
  JSONL. Claude uses project-only settings, read access to the bound copy,
  explicit unattended edit permission and strict MCP isolation; OpenCode uses
  the project config with an isolated config directory. A hash change or
  mismatched binding fails the case. Compare only runs whose three hashes are
  equal.
- Verification runs against the temporary project after the harness exits.
  The final snapshot is taken after the verifier, and tracks files, empty
  directories, symlinks and modes. Every added, changed or deleted path must
  match `allowedPaths` (exact path, directory prefix or `*`/`**` glob). There
  are no telemetry path exemptions; harnesses must write outside the measured
  project.
- A live case passes only when the harness exits 0, the reply is a valid result
  envelope with the expected `Chain` and `Outcome`, the verifier exits 0, the
  factory binding stays intact, and all changes stay in `allowedPaths`.

`--live --suite outcome` writes
`runs/<date>-skill-eval-outcome-<runId>/REPORT.md` and `results.jsonl`
(override with a new `--out DIR`, or skip with `--no-save`). It refuses to
overwrite an existing evidence directory. Flags
also include `--harness`, `--case`, `--max-cases`, `--timeout`, `--model` and
`--json`. Each JSONL record carries `schemaVersion`, `runId`,
`factoryRevision`, `caseId`, `signature`, `target`, `harness`,
`harnessVersion`, `model`, `processStatus`, `verifierExitCode`, `elapsedMs`,
`problems`, `tokens` and `cost`; `tokens` and `cost` stay `null` unless a
harness reports them.

`node scripts/skill-eval.mjs --check` validates the routing golden set and mock
fixtures and then the outcome golden set and mocks. Outcome checks require
clean assertion failures on untouched fixtures, known-good passes for every
production golden case, early-exit rejection, binding hashes, path modes and
no evidence overwrite. Use `--suite routing` or `--suite outcome` to check one
suite only.

## Evidence rollup and context index

Imported outcome records feed the local evidence ledger and advisory rollup:

```bash
node scripts/evidence.mjs import runs/<run-id>/outcome/results.jsonl
node scripts/evidence.mjs rollup --json
node scripts/evidence.mjs advice --json
node scripts/evidence.mjs --check
```

Unknown tokens and cost stay `null`; advice never mutates routes or config.
The rebuildable context index powers cited code search, packs and impact
queries, checked with `node scripts/context-index.mjs --check` and exercised
through `build`, `search`, `pack`, `impact` and `status`. See
[docs/OUTCOMES.md](../docs/OUTCOMES.md) and
[docs/INSTALL.md](../docs/INSTALL.md).
