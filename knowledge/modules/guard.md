# guard

Purpose: checks a command or a file write against the run level and protected
paths recorded in `knowledge/adoption.md`, and blocks secret-looking arguments
before a command runs. Exit 0 allows; exit 2 blocks.

Entry points:

- `scripts/guard.mjs:1` exports `parseProtected`, `readLevel`, `globToRegExp`,
  `matchProtected`, `checkPath`, `checkCommand`, `checkHook`, `checkStaged`
  and `checkGuard`; runs a command/file check from the CLI with `--project
  DIR`, `--level L0|L1|L2`, `--json`, `-- <command...>`, `--path FILE`,
  `--hook` (JSON tool event on stdin), `--staged`, `--pre-push`, and
  `--check` for fixtures.
- `scripts/install.mjs:1` registers `guard.mjs --hook` in Claude Code and
  Codex `PreToolUse` and Gemini `BeforeTool`.
- `scripts/adopt-repo.mjs:1` seeds `Level: L1` and `Protected:` in
  `knowledge/adoption.md`, prints the guard command in its managed block, and
  installs `.git/hooks/pre-commit` (`--staged`) and `.git/hooks/pre-push`
  (`--pre-push`) when the project is a git repo.

Invariants:

- The level comes from `--level`, then `FACTORY_LEVEL`, then the adoption
  `Level:` line, then defaults to `L1`. Invalid levels are rejected.
- `L0` allows read commands only and blocks writes and write commands. `L1`
  allows local edits and local commits and blocks outward acts `push`, `merge`,
  `deploy` and `publish`. `L2` allows outward acts.
- `checkPath(file, { kind: "write" })` blocks a write at `L0` and any path
  matching a protected pattern. `checkCommand` also scans path-like tokens and
  output redirects for protected paths.
- Protected patterns come from the `Protected:` line in
  `knowledge/adoption.md`; `none` means no protected paths. Globs support `*`,
  `?` and `**`, and an absolute or relative directory prefix protects its
  contents.
- A command containing a secret matched by `scanSecrets` is blocked with a
  message to remove or redact it first.
- `checkHook(input)` reads a harness tool event: shell tools
  (`Bash`, `run_shell_command`, `exec_command` and similar) run
  `checkCommand`; `apply_patch` checks every `*** Add/Update/Delete File:` and
  `*** Move to:` path as a write; file tools (`Write`, `Edit`,
  `MultiEdit`, `NotebookEdit`, `write_file`, `replace`, `edit_file` and
  similar) check `tool_input.file_path` or equivalent; unknown tools are
  skipped. `--hook` exits 2 with reasons on stderr when blocked and stays
  silent on allow; invalid hook JSON is a failure (exit 2).
- `checkStaged(project)` checks staged paths from `git diff --cached`;
  `--pre-push` checks the outward `git push` command.
- The CLI prints `guard: allowed (level ...)` or `guard: BLOCKED (level ...)`
  with reasons; `--json` returns `{ ok, level, blocked, ... }`.

Guard: `node scripts/guard.mjs --check` covers protected path parsing and
matching, L0/L1/L2 rules, outward acts, write commands, secrets, default-level
behavior, Claude/Codex/Gemini hook events, staged paths, pre-push and CLI
allow/block exit codes.

Gotchas:

- Enforcement depends on the hook wiring: the installer registers harness
  hooks for detected Claude Code, Codex and Gemini, and `adopt-repo.mjs`
  installs git hooks in adopted repos. Re-run `doctor.mjs` after a reinstall,
  and trust Codex hooks once with `/hooks`. Existing user git hooks are left
  untouched, so the factory guard must be added by hand there.
- `L1` does not block local writes; use `L0` when the brief is read-only.
- Path matching is lexical, not a symlink or filesystem permission check.
- Keep `Protected:` current in `knowledge/adoption.md`; pattern parsing splits
  comma/semicolon lists and treats quoted or backticked entries as literals.
- Secret detection is heuristic. It shares the patterns in
  `scripts/workspace-store.mjs`; redact the command or reference a secret
  location instead of passing the value.

Basis: scripts/guard.mjs@3426a727ebfe, scripts/workspace-store.mjs@574328e3a585, scripts/install.mjs@33d06770de61, scripts/doctor.mjs@189dee9b6650, scripts/adopt-repo.mjs@6a986bbdebbf
