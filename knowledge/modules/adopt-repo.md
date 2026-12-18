# adopt-repo

Purpose: adopts a repository in one command: detects stack and verify command,
adds the managed instruction block to `AGENTS.md` while keeping user text,
writes `knowledge/adoption.md`, `knowledge/MAP.md`, `knowledge/journal.md`, a
starter `.repo-map.jsonc` when code files exist, excludes `runs/` via
`.git/info/exclude`, and installs git pre-commit and pre-push guard hooks in
a git repo.

Entry points:

- `scripts/adopt-repo.mjs:1` runs adoption; flags `[project]`, `--name NAME`,
  `--verify CMD`, `--run-verify`, `--json`, `--check`.
- `skills/adopting-repos/SKILL.md:1` reviews and corrects what the script wrote.
- `scripts/guard.mjs:1` checks commands and writes against the generated
  `Level:` and `Protected:` lines; see `knowledge/modules/guard.md`.

Invariants:

- Detection covers Node package managers, Python, Go, Rust, Java, Ruby, PHP,
  Makefile and justfile stacks and picks an exact verify command when found.
- Existing `AGENTS.md`, knowledge files and `.repo-map.jsonc` are preserved; the
  managed `<!-- factory:start -->` block is replaced in place on re-run.
- `runs/` is added to the repo-local `.git/info/exclude`, never to a tracked
  `.gitignore`.
- Executable `.git/hooks/pre-commit` and `.git/hooks/pre-push` call
  `guard.mjs --staged` and `guard.mjs --pre-push`; re-adoption is idempotent,
  and an existing hook without the factory marker is left untouched. In a linked
  worktree they go to the shared `.git/hooks`, and each hook checks the worktree
  in which git runs it.
- A link at a path that adoption writes (`AGENTS.md`, `.repo-map.jsonc`,
  `knowledge/`) is followed only when it stays in the repository. Otherwise
  adoption stops before the first write.
- `refreshInstructions` writes only the block and the `CLAUDE.md` import line.
  An old block is replaced in place, the text around it is kept, and a missing
  `AGENTS.md` or `CLAUDE.md` is created. `CLAUDE.md` gets `@AGENTS.md` unless it
  has that line or links to `AGENTS.md`. A start marker without an end marker
  is left alone. `AGENTS.md` and `CLAUDE.md` may link only to each other.
- Stack and verify detection read only regular files up to 1 MB (`readSmall`),
  so a clone cannot hold the start hook with a device or a pipe.
- The finish gate runs adoption without a person; see
  `knowledge/modules/finish-gate.md`.
- With `--run-verify`, the detected verify command runs once and its result is
  recorded in the baseline.
- `knowledge/adoption.md` records `Level: L1` and `Protected:`; the managed
  instruction block points at `scripts/guard.mjs` and names the
  `Level:`/`Protected:` contract.

Guard: `node scripts/adopt-repo.mjs --check` runs stack/verify detection,
block-preservation, knowledge skeleton, repo-map config, git exclude, git
guard hook installation/content/executable/idempotence, Level/Protected/guard-clue
assertions and CLI fixtures, including a repo-map scan of the generated config.

Gotchas:

- Detection is a heuristic; read every generated file and correct commands and
  fields before the first slice, especially `Protected:` and `Verify:`.
- A repo with no agent file gets a pointer line to `AGENTS.md` so a harness that
  reads only that file learns the adoption record exists.
- `guard.mjs` reads `Level:` and `Protected:` from `knowledge/adoption.md`; an
  edited line changes enforcement immediately.

Basis: scripts/adopt-repo.mjs@e88915b1f574, scripts/guard.mjs@add94b36bad8, skills/adopting-repos/SKILL.md@87926d3d8be1
