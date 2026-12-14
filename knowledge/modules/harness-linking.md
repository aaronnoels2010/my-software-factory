# harness-linking

Purpose:      Delivers every skill folder to each harness skill directory, as a symlink or a copy, and checks that the delivered content matches.
Entry points: `scripts/link-skills.sh:1` -> the script; flags `--unlink`, and optional DIR arguments. `scripts/check-links.mjs:1` -> the drift check; flags `--strict`, and optional DIR arguments. `scripts/install.mjs:1` -> the end-user installer (canonical copy under `~/.factory/`, launcher under `~/.factory/bin`, skills into detected harnesses, MCP registration, manifest uninstall)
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
| `factory <name> ...` runs `scripts/<name>.mjs`; an unknown name exits 2 | `scripts/install.mjs` |
| The launcher honours `FACTORY_ROOT`, then the canonical path baked at install | `scripts/install.mjs` |
| A re-install replaces the canonical folders and removes skills the old manifest placed but this version no longer ships | `scripts/install.mjs` |

## Gotchas

- `ln -sfn` replaces an existing symlink silently. If a skill was renamed, the old link stays until `--unlink` runs or the new link overwrites the name.
- Codex does not read skill folders at all; it reads `AGENTS.md`. Linking does nothing for Codex.
- On Windows (MSYS/MINGW/CYGWIN) `ln -s` can copy folders. The script prints the fallback: `copilot skill add`, or `mklink /J` junctions per skill.
- The launcher does nothing until `~/.factory/bin` is on `PATH`. Without it, a skill uses `node <factory>/scripts/<name>.mjs`.
- `~/.factory` is a copy, so it goes stale after a repo change. Re-run `scripts/install.mjs`, then `scripts/check-links.mjs` on the harness folders.

Basis: scripts/link-skills.sh@f192b5110787, scripts/check-links.mjs@ffa7ca7cf545, scripts/install.mjs@a281c92cd619
