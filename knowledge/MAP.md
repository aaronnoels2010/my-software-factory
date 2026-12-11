# Map

What this repo is: a harness-neutral skill library for Claude Code, omo/senpi and Codex, one skill per job.

| Module | Owns | Entry point | Page |
| --- | --- | --- | --- |
| skill-library | `skills/*/SKILL.md`, the contract | `skills/README.md:1` | modules/skill-library.md |
| harness-linking | symlinks into each harness | `scripts/link-skills.sh:1` | modules/harness-linking.md |
| validator | the rules a skill must pass | `scripts/check-skills.mjs:1` | modules/validator.md |
| knowledge-mcp | the read-only MCP server | `scripts/knowledge-mcp.mjs:1` | modules/knowledge-mcp.md |
| repo-map | the scanner, the config and the facet pages | `scripts/repo-map-scan.mjs:1` | modules/repo-map.md |
| tracing | the append-only trace of a run | `scripts/trace.mjs:1` | modules/tracing.md |

## Flows

None yet. A flow page is written on the second ask of the same question. See `questions.md`.

## Decisions

| Id | Decision | Status |
| --- | --- | --- |
| 0001 | Harness-neutral Markdown skills, delivered by symlink | accepted |
| 0002 | Documents use an existing standard and version, never an invented structure | accepted |
| 0003 | Workspace memory is Markdown in `knowledge/`, edges computed not stored | accepted |
| 0004 | Every request is routed through one table before work starts | accepted |

## Not here

No build system and no tests. Nothing in this repo runs in production; the
skills are instructions, and the Node scripts and the one shell script are the
only executable code.
