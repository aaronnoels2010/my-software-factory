# adopt-repo

Purpose: adopts a repository in one command: detects stack and verify command,
adds the managed instruction block to `AGENTS.md` while keeping user text,
writes `knowledge/adoption.md`, `knowledge/MAP.md`, `knowledge/journal.md`, a
starter `.repo-map.jsonc` when code files exist, and excludes `runs/` via
`.git/info/exclude` in a git repo.

Entry points:

- `scripts/adopt-repo.mjs:1` runs adoption; flags `[project]`, `--name NAME`,
  `--verify CMD`, `--run-verify`, `--json`, `--check`.
- `skills/adopting-repos/SKILL.md:1` reviews and corrects what the script wrote.

Invariants:

- Detection covers Node package managers, Python, Go, Rust, Java, Ruby, PHP,
  Makefile and justfile stacks and picks an exact verify command when found.
- Existing `AGENTS.md`, knowledge files and `.repo-map.jsonc` are preserved; the
  managed `<!-- factory:start -->` block is replaced in place on re-run.
- `runs/` is added to the repo-local `.git/info/exclude`, never to a tracked
  `.gitignore`.
- With `--run-verify`, the detected verify command runs once and its result is
  recorded in the baseline.

Guard: `node scripts/adopt-repo.mjs --check` runs stack/verify detection,
block-preservation, knowledge skeleton, repo-map config, git exclude,
idempotence and CLI fixtures, including a repo-map scan of the generated config.

Gotchas:

- Detection is a heuristic; read every generated file and correct commands and
  fields before the first slice.
- A repo with no agent file gets a pointer line to `AGENTS.md` so a harness that
  reads only that file learns the adoption record exists.

Basis: scripts/adopt-repo.mjs@46af65f44cc8, skills/adopting-repos/SKILL.md@e9d1d77ecfcd
