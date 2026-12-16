# handoff

Purpose: composes a session handoff from the local stores and the working tree
so another agent or computer resumes from facts: summary, next steps, open
goals, open todos, recent context, memory digest, changed files and the
verification command.

Entry points:

- `scripts/handoff.mjs:1` builds and writes `runs/<YYYYMMDD>-handoff/HANDOFF.md`
  under the project folder. Flags `--project DIR`, `--out FILE`, `--summary
  TEXT`, `--next TEXT`, `--verify CMD`, `--stdout`, `--json`, `--check`.
- `skills/handing-off-work/SKILL.md:1` is the workflow that updates the stores
  first, writes the handoff, then checks it against the tree.

Invariants:

- Goals and todos come from the stores scoped to the project folder; completed
  items are hidden and empty sections print a fallback.
- Changed files are `git status --short` in the project; outside git the
  section prints `(not a git repository)`.
- The verification command is `Verify:` from `knowledge/adoption.md` unless
  `--verify` overrides it.
- Summary, next steps and verification text pass through `redactSecrets`;
  `--json` reports the redaction count.
- `scripts/memory-prime.mjs` injects the latest project handoff from
  `runs/*-handoff/HANDOFF.md` at session start, clipped to 2400 characters.
- Output is deterministic Markdown plus a JSON object for `--json`.

Guard: `node scripts/handoff.mjs --check` runs fixtures for empty stores, seeded
stores, secret redaction, git/adoption sections, default and custom writes, and
CLI text/JSON.

Gotchas:

- The handoff is a snapshot; do not copy it into `knowledge/` unless a fact is
  durable and belongs in a page.
- Secrets never belong in the handoff; the CLI redacts known patterns, but
  reference the secret location instead of relying on redaction.

Basis: scripts/handoff.mjs@534a2099905f, scripts/memory-prime.mjs@8c5e54c10bcb, skills/handing-off-work/SKILL.md@f4fec47e61d1
