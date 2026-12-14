# Install and harness setup

## Install

End users run the cross-platform installer from a clone or an unpacked release:

```bash
node <clone>/scripts/install.mjs
```

It places one canonical copy under `~/.factory/` (`%USERPROFILE%\.factory\` on
Windows), copies the skills into each detected harness, registers the knowledge
MCP server where the client CLI allows it, and writes a manifest for
`--uninstall`. It needs no shell and no git.

Add the launcher folder to `PATH`, so `factory <script>` runs
`scripts/<script>.mjs` from any folder:

```bash
export PATH="$HOME/.factory/bin:$PATH"   # macOS and Linux
```

```bat
set PATH=%USERPROFILE%\.factory\bin;%PATH%
```

Examples: `factory check-skills`, `factory agents write`,
`factory repo-map-scan scan`, `factory check-links`.

## Tier agents in a repo

In each repo that should use the tier agents:

```bash
factory agents write     # or: node <factory>/scripts/agents.mjs write
```

It writes `factory-t1/t2/t3` into `.github/agents/`, `.claude/agents/` and
`.opencode/agents/`, with the model IDs from `scripts/tiers.json`.
`factory agents verify` fails when a file is missing or stale.

## Contributor setup (links)

One link per skill in two folders covers every harness on this machine:

```bash
scripts/link-skills.sh          # links in ~/.claude/skills and ~/.agents/skills
scripts/link-skills.sh --unlink # remove links that point into this repo
node scripts/check-links.mjs    # compare link or copy content with the repo
```

| Harness | Reads |
| --- | --- |
| Claude Code | `~/.claude/skills` |
| omo / senpi | `~/.agents/skills` |
| OpenCode | `~/.claude/skills` and `~/.agents/skills` |
| GitHub Copilot, VS Code | `~/.claude/skills`, `~/.agents/skills`, `~/.copilot/skills` |
| GitHub Copilot CLI | `~/.agents/skills`, `~/.copilot/skills` |
| Codex | `AGENTS.md`; it does not load skill folders |

On Windows, use Git Bash or WSL for the link script, or `copilot skill add
<clone>/skills`, or a junction per skill:
`mklink /J %USERPROFILE%\.claude\skills\<name> <clone>\skills\<name>`.

Do not edit a skill inside a harness folder. Edit it in the clone.

## Knowledge server

The server answers `map` and `search` from `knowledge/`, `skills/` and `runs/`.
It is read-only and needs no dependency.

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
