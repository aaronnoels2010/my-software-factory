# Install and harness setup

## Install

End users run the cross-platform installer from a clone or an unpacked release:

```bash
node <clone>/scripts/install.mjs
```

It needs no shell, no git and no dependency. It:

1. Places one canonical copy under `~/.factory/` (`%USERPROFILE%\.factory\` on
   Windows) with `scripts/`, `skills/` and `knowledge/`.
2. Copies every skill into each detected harness skill folder. The shared
   `~/.agents/skills` folder is always filled, because Codex, OpenCode, Cline
   and other harnesses read it.
3. Adds a managed `<!-- factory:start -->` block to the harness instruction
   file, so the harness finds the skills, the MCP server and the CLI fallbacks.
4. Registers the `factory-knowledge` MCP server with the client CLI where one
   exists, or merges it into the client config file.
5. Writes `~/.factory/install-manifest.json` for `--uninstall`.

Reinstall is safe: it replaces `scripts/`, `skills/` and `knowledge/` and
removes skills the new version no longer ships. It keeps `memory/` and
`context/`.

| Flag | Effect |
| --- | --- |
| `--home DIR` | Use another home folder (tests, portable install). |
| `--skills-dir DIR` | Also place the skills in another harness folder and record it for uninstall. |
| `--link` | Symlink skill folders instead of copying them. |
| `--skip-mcp` | Do not register the MCP server. |
| `--skip-verify` | Do not run `check-skills.mjs` after install. |
| `--uninstall` | Remove placements, managed instruction blocks and MCP entries, then `~/.factory/`. |
| `--dry-run` | Print the plan and write nothing. |
| `--check` | Run the installer self-test fixtures. |

| Harness | Skills folder | Instruction file | MCP config |
| --- | --- | --- | --- |
| Claude Code | `~/.claude/skills` | `~/.claude/CLAUDE.md` | `claude mcp add` |
| Shared agents | `~/.agents/skills` | - | - |
| Copilot | `~/.copilot/skills` | - | `~/.copilot/mcp-config.json` |
| Codex | `~/.codex/skills` | `~/.codex/AGENTS.md` | `~/.codex/config.toml` |
| OpenCode | `~/.config/opencode/skills` | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/opencode.json` |
| Cursor | `~/.cursor/skills` | - | `~/.cursor/mcp.json` |
| Gemini | `~/.gemini/skills` | `~/.gemini/GEMINI.md` | `~/.gemini/settings.json` |
| Windsurf | `~/.codeium/windsurf/skills` | - | `~/.codeium/windsurf/mcp_config.json` |
| Continue | `~/.continue/skills` | - | - |
| Qwen | `~/.qwen/skills` | - | - |

Run a script with node from the canonical copy:

```bash
node ~/.factory/scripts/check-skills.mjs
node ~/.factory/scripts/agents.mjs write
```

## Persistent memory and context

Memory holds durable facts across sessions and agents. Context holds long text
outside the context window: command output, logs, documents.

```bash
node ~/.factory/scripts/memory.mjs remember "User prefers short replies" --kind preference --scope global
node ~/.factory/scripts/memory.mjs recall --query "prefers"
node ~/.factory/scripts/context.mjs add --label build < build.log
node ~/.factory/scripts/context.mjs search "error"
node ~/.factory/scripts/context.mjs show <id>
```

The `factory-knowledge` MCP server exposes the same store as `remember`,
`recall`, `context_add`, `context_search` and `context_get`. With no MCP, the
CLI is the fallback. `FACTORY_HOME`, `FACTORY_MEMORY_DIR` and
`FACTORY_CONTEXT_DIR` override the default paths. Never store secrets.

## Tier agents in a repo

In each repo that should use the tier agents:

```bash
node <factory>/scripts/agents.mjs write
```

It writes `factory-t1/t2/t3` into `.github/agents/`, `.claude/agents/` and
`.opencode/agents/`, with the model IDs from `scripts/tiers.json`.
`node <factory>/scripts/agents.mjs verify` fails when a file is missing or stale.

## Contributor setup (links)

One link per skill in two folders covers every harness on this machine:

```bash
scripts/link-skills.sh          # links in ~/.claude/skills and ~/.agents/skills
scripts/link-skills.sh --unlink # remove links that point into this repo
node scripts/check-links.mjs    # compare link or copy content with the repo
```

On Windows, use Git Bash or WSL for the link script, or `copilot skill add
<clone>/skills`, or a junction per skill:
`mklink /J %USERPROFILE%\.claude\skills\<name> <clone>\skills\<name>`.

Do not edit a skill inside a harness folder. Edit it in the clone.

## Knowledge server

The server answers `map`, `search`, `remember`, `recall`, `context_add`,
`context_search` and `context_get`. It needs no dependency.

```bash
node scripts/knowledge-mcp.mjs --check
```

OpenCode connects it from `opencode.jsonc`. For a global OpenCode install:

```bash
opencode mcp add factory-knowledge --global -- node "$(pwd -P)/scripts/knowledge-mcp.mjs"
```

Then add `"cwd": "."` and `"protocol": "legacy"` to that entry in
`~/.config/opencode/opencode.json`. See
[installing-knowledge-mcp](../skills/installing-knowledge-mcp/SKILL.md).

## Repo map

`map` and `search` read a repo map when `.repo-map.jsonc` exists at the repo
root. Write the config from `.repo-map.jsonc.example`, then:

```bash
node scripts/repo-map-scan.mjs scan     # write the skeleton facet pages
node scripts/repo-map-scan.mjs verify   # check every Basis hash
```

In another repo, run the same file from that repo's root. See
[mapping-repos](../skills/mapping-repos/SKILL.md) and
[navigating-repos](../skills/navigating-repos/SKILL.md).
