# Brief: repo map for any repository

Goal: Turn the knowledge server into a repo map for any repository at 10k files or more. One small config file declares the code shape. A pattern scanner writes structural skeleton pages. The agent writes one summary line per row. The existing server answers `map` and `search` over the result in one or two tool calls.

Type: feature

Deliverable: `scripts/repo-map-scan.mjs` (scan and verify, zero dependency), the tiered `search` and facet `map` in `scripts/knowledge-mcp.mjs`, `.repo-map.jsonc.example`, the skills `mapping-repos` and `navigating-repos`, and the design at `runs/20261209-repo-map/DESIGN.md`.

Exit test: `node scripts/repo-map-scan.mjs --check` exits 0 on a generated 10k-file fixture, with scan plus verify under 10 seconds. A facet whose pattern matches zero rows makes `scan` exit non-zero and names the facet. In a fresh OpenCode session, "where is the orders endpoint?" names a file and a line in at most 2 tool calls. `node scripts/check-skills.mjs` passes with 27 skills.

Level: L1

Delegation: none

Constraints: Markdown stays the only truth. The server stays read-only, offline and model-free. The scanner is the only writer. The per-repo work is one config file plus one explore pass. The repo stays clone-and-run: Node 24 ESM, no `node_modules`.
