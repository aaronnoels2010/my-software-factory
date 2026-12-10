# harness-linking

Purpose:      Symlinks every skill folder into each harness skill directory, so one edit reaches all of them.
Entry points: `scripts/link-skills.sh:1` -> the script; flags `--unlink`, and optional DIR arguments. `scripts/install.mjs:1` -> the end-user installer (canonical copy under `~/.factory/`, skills into detected harnesses, MCP registration, manifest uninstall)
Depends on:   skill-library
Depended on by: nothing

## Invariants

| Invariant | Guarded by |
| --- | --- |
| A real folder is never overwritten; the script skips it and exits 1 | `scripts/link-skills.sh` |
| `--unlink` removes only symlinks | `scripts/link-skills.sh` |
| Default targets are `~/.claude/skills` and `~/.agents/skills` | `scripts/link-skills.sh` |
| Folders starting with `_` and folders without SKILL.md are skipped | `scripts/link-skills.sh` |

## Gotchas

- `ln -sfn` replaces an existing symlink silently. If a skill was renamed, the old link stays until `--unlink` runs or the new link overwrites the name.
- Codex does not read skill folders at all; it reads `AGENTS.md`. Linking does nothing for Codex.
- On Windows (MSYS/MINGW/CYGWIN) `ln -s` can copy folders. The script prints the fallback: `copilot skill add`, or `mklink /J` junctions per skill.

Basis: scripts/link-skills.sh@f9556a2624e3
