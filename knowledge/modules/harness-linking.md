# harness-linking

Purpose:      Delivers every skill folder to each harness skill directory, as a symlink or a copy, installs the managed instruction block and MCP config for each detected harness, and checks that the delivered content matches.
Entry points: `scripts/link-skills.sh:1` -> the script; flags `--unlink`, and optional DIR arguments. `scripts/check-links.mjs:1` -> the drift check; flags `--strict`, and optional DIR arguments. `scripts/install.mjs:1` -> the end-user installer (canonical copy under `~/.factory/`, skills into `~/.agents/skills` and every detected harness, managed instruction block, MCP registration for CLI and config-file clients, manifest uninstall; flags `--skills-dir`, `--no-mcp`, `--uninstall`, `--check`). `scripts/doctor.mjs:1` -> health check of the installed copy, harness folders, instruction blocks, MCP configs, knowledge hashes and stores; flags `--home`, `--json`, `--check`.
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
| A re-install replaces the canonical folders and removes skills the old manifest placed but this version no longer ships | `scripts/install.mjs` |
| `~/.agents/skills` is always filled; other harness dirs are filled when detected | `scripts/install.mjs --check` |
| The managed `<!-- factory:start -->` block keeps user text, is replaced in place on re-install, and is removed on uninstall | `scripts/install.mjs --check` |
| JSON and TOML MCP entries are added for detected harnesses and removed on uninstall | `scripts/install.mjs --check` |
| The doctor fails on a missing canonical file, manifest, skill placement, instruction block, MCP entry, stale knowledge hash or unwritable store | `scripts/doctor.mjs --check` |

## Gotchas

- `ln -sfn` replaces an existing symlink silently. If a skill was renamed, the old link stays until `--unlink` runs or the new link overwrites the name.
- Codex reads `AGENTS.md`, not only skill folders; the installer writes the managed block to `~/.codex/AGENTS.md` and registers the server in `~/.codex/config.toml`.
- On Windows (MSYS/MINGW/CYGWIN) `ln -s` can copy folders. The script prints the fallback: `copilot skill add`, or `mklink /J` junctions per skill.
- `~/.factory` is a copy, so it goes stale after a repo change. Re-run `scripts/install.mjs`, then `scripts/check-links.mjs` on the harness folders.

Basis: scripts/link-skills.sh@f9556a2624e3, scripts/check-links.mjs@c9021a2a3458, scripts/install.mjs@3a960813b953, scripts/doctor.mjs@ada821218efe
