# evidence

Purpose: keeps append-only local outcome/check evidence in the factory home,
computes rollups by route, harness and model, and advises which eligible variant
to prefer from observed cost, latency and success. It never mutates routing,
configuration or skills and never calls the network.

Entry points:

- `scripts/evidence.mjs:1` owns the ledger and commands `add`, `import`,
  `list`, `rollup`, `advice` and `--check`. `add --file` accepts JSON or text;
  `import` accepts a JSONL file, JSON object/array or a directory and caps at
  100 files and 10 MB. Outcome imports keep unknown tokens and cost as `null`.
- `scripts/knowledge-mcp.mjs:1` exposes read-only `evidence_list`,
  `evidence_rollup` and `evidence_advice`, plus `evidence_add` for the same
  append-only capture and redaction.
- `scripts/status.mjs:1`, `scripts/doctor.mjs:1` and `scripts/install.mjs:1`
  read ledger health and preserve `evidence/` across reinstall and update.

Invariants:

- The ledger is `~/.factory/evidence/events.jsonl` unless
  `FACTORY_EVIDENCE_DIR` or `FACTORY_HOME` overrides it. Records are JSON
  lines with `schemaVersion`, id, kind, capturedAt and normalized fields.
- Capture validates kind and id, redacts secret-looking strings recursively
  through `workspace-store.redactSecrets`, locks the ledger with `withStoreLock`,
  and appends without rewriting existing lines. Re-import is idempotent by
  deterministic id; records with the same identity are skipped and existing
  lines stay byte-identical.
- Outcome records preserve the `skill-eval` shape (`runId`, `caseId`,
  `signature`, `target`, `harness`, `model`, `ok`, `verifierExitCode`,
  `elapsedMs`, `tokens`, `cost`, `problems`, `changedPaths`). Missing or
  non-finite token/cost values stay `null`, never zero.
- `rollup` counts samples, passes, fails, success rate, known/unknown metrics
  and averages by route + harness + model. `advice` requires `minSamples`
  (default 2) and `minSuccessRate` (default 0.8); among eligible variants it
  prefers lowest known average cost, then lowest known latency, then lexical
  order. Advisory output always reports `applied: false` and
  `configMutation: false`.

Guard: `node scripts/evidence.mjs --check` uses a temp ledger and proving
idempotent import, append-only secret redaction, unknown metric nulls, rollup,
threshold behavior and non-mutating advice; `node scripts/knowledge-mcp.mjs
--check` covers the MCP evidence tools.

Gotchas:

- The ledger is plain local JSONL and grows until pruned by an operator; it is
  a heuristic redaction boundary, not a substitute for never storing secrets.
- Advice is evidence, not an automatic switch. Unknown cost is never treated as
  free; a route with no qualified variant yields `insufficient-evidence` or
  `no-eligible-variant` with `recommendation: null`.
- Reinstall and `--update` preserve `evidence/`, but do not merge or rewrite the
  ledger. Back it up externally if needed.

Basis: scripts/evidence.mjs@89d0bd780a91, scripts/workspace-store.mjs@574328e3a585, scripts/knowledge-mcp.mjs@8b9ee39ab567, scripts/status.mjs@54f274cbc2f9, scripts/doctor.mjs@189dee9b6650, scripts/install.mjs@33d06770de61
