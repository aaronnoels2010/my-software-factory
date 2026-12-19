# harness-linking

Purpose:      Delivers every skill folder to each harness skill directory, as a symlink or a copy, installs the managed instruction block, MCP config and memory priming for each detected harness, and checks that the delivered content matches.
Entry points: `scripts/link-skills.sh:1` -> the script; flags `--unlink`, and optional DIR arguments. `scripts/check-links.mjs:1` -> the drift check; flags `--strict`, and optional DIR arguments. `scripts/install.mjs:1` -> the end-user installer (canonical copy under `~/.factory/`, skills into `~/.agents/skills` and every detected harness, managed instruction block, MCP registration for CLI and config-file clients, session priming hooks for the digest and open goals and todos, manifest uninstall; flags `--skills-dir`, `--skip-mcp`, `--uninstall`, `--update`, `--dry-run`, `--check`). `scripts/doctor.mjs:1` -> health check of the installed copy, harness folders, instruction blocks, MCP configs, session priming, knowledge hashes and stores (memory, context, todo, goal, evidence and context-index); flags `--home`, `--json`, `--fix`, `--check`. `scripts/memory-prime.mjs:1` -> SessionStart hook that refreshes and prints the global memory digest plus open project goals and todos.
Depends on:   skill-library
Depended on by: nothing

## Invariants

| Invariant | Guarded by |
| --- | --- |
| A real folder is never overwritten; the script skips it and exits 1 | `scripts/link-skills.sh` |
| `--unlink` removes only symlinks | `scripts/link-skills.sh` |
| Default targets are `~/.claude/skills` and `~/.agents/skills` | `scripts/link-skills.sh` |
| Folders starting with `_` and folders without SKILL.md are skipped | `scripts/link-skills.sh` |
| A stale copy, a broken link or a link to another path exits 1 | `scripts/check-links.mjs` |
| A skill with no entry in a target folder is reported as missing, and fails only with `--strict` | `scripts/check-links.mjs` |
| Content is compared by file hash, so a copy and a link give the same verdict | `scripts/check-links.mjs` |
| A re-install replaces the canonical `scripts/`, `skills/`, `knowledge/`, `evals/` and `docs/` folders and removes skills the old manifest placed but this version no longer ships | `scripts/install.mjs` |
| `~/.agents/skills` is always filled; other harness dirs are filled when detected | `scripts/install.mjs --check` |
| The managed `<!-- factory:start -->` block keeps user text, is replaced in place on re-install, and is removed on uninstall | `scripts/install.mjs --check` |
| Copilot and Windsurf receive a managed instruction block alongside Claude Code, Codex, Gemini and OpenCode, and the block names the status, harness-smoke, skill-eval, handoff, adopt-repo, guard and run-record commands plus the memory prune/compact and context TTL/prune lifecycle | `scripts/install.mjs --check` |
| JSON and TOML MCP entries are added for detected harnesses and removed on uninstall | `scripts/install.mjs --check` |
| Session priming is added once per harness (SessionStart hooks for Claude Code, Codex, Gemini, Copilot and Antigravity; digest path in OpenCode `instructions`), removed on uninstall, and the hook prints valid SessionStart JSON with the latest handoff, digest, open goals and open todos | `scripts/install.mjs --check` |
| The doctor fails on a missing canonical file, manifest, skill placement, instruction block, MCP entry, session priming, guard hook, stale knowledge hash or unwritable memory, context, todo, goal or evidence store or context-index folder; `--fix` re-applies the install and re-checks | `scripts/doctor.mjs --check` |
| The installer registers `guard.mjs --hook` once per harness (Claude Code, Codex, Copilot and Antigravity `PreToolUse`, Gemini `BeforeTool`) and removes those hooks on uninstall; the doctor verifies them | `scripts/install.mjs --check`, `scripts/doctor.mjs --check` |
| `adopt-repo.mjs` installs executable `pre-commit` (`--staged`) and `pre-push` guards in a git repo, is idempotent, and leaves existing user hooks untouched | `scripts/adopt-repo.mjs --check` |
| The installer registers the finish gate once per harness (Claude Code, Codex, Copilot, OpenCode) and removes it on uninstall; the doctor verifies it | `scripts/install.mjs --check`, `scripts/doctor.mjs --check` |
| The managed block and guide mention `guard.mjs`, memory prune/compact and context TTL/expiry, and the installer's fixtures assert those lines | `scripts/install.mjs --check` |
| `--update` snapshots `memory/`, `context/`, `todo/`, `goal/`, `evidence/` and `context-index/`, fast-forwards the source checkout, reinstalls and runs the doctor | `scripts/install.mjs --check` |

## Gotchas

- `ln -sfn` replaces an existing symlink silently. If a skill was renamed, the old link stays until `--unlink` runs or the new link overwrites the name.
- Codex reads `AGENTS.md`, not only skill folders; the installer writes the managed block to `~/.codex/AGENTS.md` and registers the server in `~/.codex/config.toml`.
- On Windows (MSYS/MINGW/CYGWIN) `ln -s` can copy folders. The script prints the fallback: `copilot skill add`, or `mklink /J` junctions per skill.
- `~/.factory` is a copy, so it goes stale after a repo change. Re-run `scripts/install.mjs` or `scripts/install.mjs --update`, then `scripts/check-links.mjs` on the harness folders.
- Codex SessionStart hooks must be trusted once with `/hooks` before they run; the installer prints that reminder.
- Cursor keeps user rules in its settings, and Continue and Qwen have no global instruction file; they receive skills (Cursor also MCP) but no managed block.

Basis: scripts/link-skills.sh@f9556a2624e3, scripts/check-links.mjs@c9021a2a3458, scripts/install.mjs@b27464e03e75, scripts/doctor.mjs@407bc356fc2c, scripts/memory-prime.mjs@8254b28fc2a3, scripts/handoff.mjs@534a2099905f, scripts/adopt-repo.mjs@e88915b1f574, scripts/guard.mjs@5f968c4691a5, scripts/status.mjs@54f274cbc2f9, scripts/harness-smoke.mjs@b52bbb106e25
