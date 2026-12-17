# Outcome evaluation and governed improvement

Use the outcome suite to test real work in disposable projects, then use its
JSONL evidence to propose an isolated factory improvement. A passing harness
process or a confident `done` reply is not enough: the requested artifact must
pass its external verifier and every changed path must be allowed.

## Run the checks

```bash
node scripts/skill-eval.mjs --check --suite outcome
node scripts/improve-factory.mjs --check
```

The deterministic checks prove that false-done and untouched-broken fixtures
fail, allowed fixes pass, out-of-scope edits fail, and candidate generation
leaves the canonical tree unchanged. The full static gate is:

```bash
node scripts/check-skills.mjs
node scripts/agents.mjs --check
node scripts/skill-eval.mjs --check
node scripts/improve-factory.mjs --check
node scripts/evidence.mjs --check
node scripts/context-index.mjs --check
node scripts/status.mjs --check
node scripts/doctor.mjs --check
node scripts/knowledge-mcp.mjs --check
node scripts/install.mjs --check
node scripts/run-record.mjs --check
```

## Run live outcome evals

Live runs spend tokens in the selected harness CLIs. They copy each fixture to
a temporary project, run the prompt there, verify the resulting artifact, and
delete the temporary project.

```bash
node scripts/skill-eval.mjs --live --suite outcome --harness claude,opencode
node scripts/skill-eval.mjs --live --suite outcome --harness claude --case node-bug-fix
```

Use `--out runs/<run-id>/outcome` to choose the evidence directory. Each run
writes `REPORT.md` and `results.jsonl` with the run ID, factory revision, case,
harness and version, model, process and verifier status, elapsed time, changed
paths and problems. Unknown token and cost metrics remain `null`.

Cases and their external verifiers live under `evals/`; verifiers are outside
the fixture trees given to agents. See [evals/README.md](../evals/README.md)
for the case schema and allowed-path rules. Each live run binds the selected
factory through project-local skills and isolated harness config, records its
content and bound hashes, and fails if either changes. Empty directories,
symlinks and permission modes are measured; there are no telemetry path
exemptions. Default evidence includes the run ID and refuses to overwrite an
existing directory.

## Capture and compare outcome evidence

Outcome runs can be imported into an append-only local ledger instead of being
re-parsed by hand:

```bash
node scripts/evidence.mjs import runs/<run-id>/outcome/results.jsonl
node scripts/evidence.mjs import runs/<run-id>/outcome
node scripts/evidence.mjs rollup --json
node scripts/evidence.mjs advice --min-samples 2 --min-success 0.8 --json
```

The ledger lives at `~/.factory/evidence/events.jsonl` (override with
`FACTORY_EVIDENCE_DIR`). Imports are idempotent: each outcome gets a
deterministic id, and existing ids are skipped. Every write takes the store lock
and redacts secret-looking text. `rollup` groups outcomes by route, harness and
model with sample counts, pass rate, known/unknown metrics, average elapsed
time and known average tokens/cost. Unknown values stay `null` rather than
zero. `advice` filters routes with enough samples and a minimum success rate,
then prefers the lowest known average cost, lowest known average latency, and
lexical order. It is an advisory calculation only: it never edits routes, model
tiers or config and always reports `applied: false`.

Context-index commands complement this loop: `node scripts/context-index.mjs
build --incremental` indexes the repo locally with SQLite FTS5, `search`
returns cited chunks with freshness flags, `pack --query ... --budget ...`
produces a bounded context pack, and `impact <path>` reports extracted
link/import/Basis edges and stale reachable files. See
[docs/INSTALL.md](INSTALL.md) for the full commands and MCP tools.

## Generate and verify a candidate

Two or more measured failures with the same signature and target can produce a
candidate. A separately proven gap in `knowledge/gaps.md` is also valid
evidence. Outcome `results.jsonl` files carry these fields directly.

```bash
node scripts/improve-factory.mjs candidates \
  --results runs/<run-id>/outcome/results.jsonl --json
```

Prepare replacement files outside the canonical tree, then dry-run a candidate:

```bash
node scripts/improve-factory.mjs verify \
  --results runs/<run-id>/outcome/results.jsonl \
  --candidate <candidate-id> \
  --edit skills/<skill-name>/SKILL.md=<replacement-file> \
  --case <case-id> \
  --harness claude \
  --out runs/<run-id>/candidate
```

Add `--edit <path>=<replacement-file>` for each permitted edit and
`--holdouts <id,id>` to select related regression cases. Verification works in
an isolated copy and reruns the failing case, related holdouts, the complete
routing suite, static checks and a cold fresh-agent run for skill changes. It
writes `candidate.patch` and `REPORT.md` only under the evidence directory.

`verified` means every applicable gate passed. It is not approval. No command
commits, pushes, installs, promotes or lands a candidate; those are separate
owner-approved actions. Forbidden targets include eval cases, CI, runners,
verifiers and guards. See
[improving-factory](../skills/improving-factory/SKILL.md) and the
[improvement gates](../skills/orchestrating-factory/references/improvement-gates.md)
for the evidence and lifecycle rules.
