# Routing golden evals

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
`Chain` matches the expected chain. A leading `triaging-requests` in `Chain` is
ignored. Check the golden set itself with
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
