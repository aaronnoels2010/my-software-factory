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
- `scripts/shell-commands.mjs:1` exports `GIT_VALUE_OPTIONS` (shared by the
  guard and the nudge) and `splitShell`, which splits a flat shell
  line into simple commands with their pipes, redirects and here-documents. It
  evaluates nothing and throws on groups, functions, `case`, backticks, `${...}`
  other than `${name}`, and substitutions other than
  `"$(cat <<'EOF' ... EOF)"`.
- `scripts/simplify-nudge.mjs:1` exports `nudgeCommit` and `checkNudge`.
  After the guard allows a shell command, `--hook` asks `nudgeCommit` whether
  the line runs `git commit` on uncommitted code; the first such commit per
  `HEAD` and set of code files exits 2 with `guard: NUDGE` and a short simplify checklist that names
  the `simplifying-code` skill.
- `scripts/install.mjs:1` registers `guard.mjs --hook` in Claude Code and
  Codex `PreToolUse`, Gemini `BeforeTool`, Copilot `PreToolUse` and Antigravity
  `PreToolUse` (`~/.gemini/config/hooks.json`, exits 0 with JSON `decision`).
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
- `checkCommand` judges the commands in a line, not the words in it. Text that
  names an act is ignored only for commands on a list of known safe ones:
  `DATA_COMMANDS`, `SAFE_ARGUMENTS`, `GIT_DATA` and `DATA_SCRIPTS`. Every other
  command is checked in full with its quoted text, because that can be a script,
  and so is every command that shares a pipe with it.
- No text on the line is exempt when `textCanRun` finds another way to run it: a
  command in `NAME_CHANGERS`, a variable in `RUNNING_VARIABLE`, `git config`, a
  file write next to a command that is not on a safe list, a write to a git hook
  or git config, or a pipe or redirect on a whole loop or condition. A line that
  `splitShell` refuses is checked as plain text, so odd syntax never allows an
  act.
- At L0 a redirect into a file is a write. `/dev/null` and `2>&1` are not.
- Git options before the subcommand do not hide an act: `git -C <dir>` and
  `git -c <key>=<value>` are read through to the subcommand.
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
- The simplify nudge stops a commit one time per repository, `HEAD` and set
  of code file names (state in `~/.factory/simplify-nudge/`). Only files with a
  source code extension count, tests excluded; deleted files do not count. A
  folder it cannot be sure of (`$`, `~`, `pushd`, `--git-dir`, `GIT_*`) passes,
  any error passes, and `FACTORY_SIMPLIFY_NUDGE=off` switches it off. File
  names with control characters are quoted in the nudge text. `KINDS` in the
  script must match the table in `skills/simplifying-code/SKILL.md`. The git pre-commit hook has no nudge: it would also stop a person.
- `checkStaged(project)` checks staged paths from `git diff --cached`;
  `--pre-push` checks the outward `git push` command.
- The CLI prints `guard: allowed (level ...)` or `guard: BLOCKED (level ...)`
  with reasons; `--json` returns `{ ok, level, blocked, ... }`.

Guard: `node scripts/guard.mjs --check` covers protected path parsing and
matching, L0/L1/L2 rules, outward acts, harmless text that names an act, acts
hidden by options, quotes, pipes, files, functions and nested shells, write commands, secrets, default-level
behavior, Claude/Codex/Gemini hook events, the simplify nudge, staged paths, pre-push and CLI
allow/block exit codes.

Gotchas:

- Enforcement depends on the hook wiring: the installer registers harness
  hooks for detected Claude Code, Codex and Gemini, and `adopt-repo.mjs`
  installs git hooks in adopted repos. Re-run `doctor.mjs` after a reinstall,
  and trust Codex hooks once with `/hooks`. Existing user git hooks are left
  untouched, so the factory guard must be added by hand there.
- Add a command to a safe list only when no option of it runs an argument or
  writes a file. `find`, `xargs`, `env` and `test` stay out for that reason.
- Do not teach `splitShell` more syntax to remove a false alarm. Two wider
  versions each let real acts pass, because bash 3.2, bash 5 and zsh read groups,
  substitutions and expansions in different ways. Prove a change with
  `runs/20261217-guard-fix/guard-probe.mjs` and `guard-fuzz.mjs`: both run lines
  in real shells with a fake git and compare the result with an older guard.
- The guard stops mistakes, not a person who hides a command. It does not see a
  script file written in one call and run in the next, a word built from parts
  (`$(echo git) push`), a git alias from the environment, options between a tool
  and its subcommand (`npm --prefix app publish`), or `gh pr merge`.
- It still blocks harmless lines when a command on them is not on a safe list,
  such as `touch docs/deploy.md`, `npx vitest -t "deploy"` or a script that is
  written and run in one line, and when the syntax is not flat, such as a
  function body.
- `L1` does not block local writes; use `L0` when the brief is read-only.
- Path matching is lexical, not a symlink or filesystem permission check.
- Keep `Protected:` current in `knowledge/adoption.md`; pattern parsing splits
  comma/semicolon lists and treats quoted or backticked entries as literals.
- Secret detection is heuristic. It shares the patterns in
  `scripts/workspace-store.mjs`; redact the command or reference a secret
  location instead of passing the value.

Basis: scripts/shell-commands.mjs@9b2c8387fd82, scripts/guard.mjs@5f968c4691a5, scripts/workspace-store.mjs@574328e3a585, scripts/install.mjs@b27464e03e75, scripts/doctor.mjs@407bc356fc2c, scripts/adopt-repo.mjs@e88915b1f574, scripts/simplify-nudge.mjs@fd560c383ad1
