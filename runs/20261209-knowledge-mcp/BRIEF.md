# Brief: knowledge MCP server

Goal: Build a read-only stdio MCP server that answers "where does X live?" and "which pages are stale?" from `knowledge/`, `skills/` and `runs/`, so a cold agent orients with fewer tool calls and fewer source reads.

Type: feature

Deliverable: `scripts/knowledge-mcp.mjs`, one standalone Node 24 ESM file with no dependency, plus `opencode.jsonc` with the server entry, and the design at `runs/20261209-knowledge-mcp/DESIGN.md`.

Exit test: In a fresh OpenCode session in this repo, ask "where does one writer per path live?" and "which knowledge page is stale?"; the first names `skills/orchestrating-factory/SKILL.md` and quotes the one-writer-per-path rule (line 63 or 86) in at most 2 tool calls, the second names `knowledge/modules/skill-library.md` and its failed `Basis:` hash.

Level: L1

Delegation: none

Constraints: Markdown in `knowledge/` stays the only truth; the server never writes and never uses the network; OpenCode V2 nests MCP servers under `mcp.servers`.
