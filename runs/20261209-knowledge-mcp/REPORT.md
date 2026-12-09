# Report: knowledge MCP server

Outcome: done. The factory now ships a read-only stdio MCP server that answers
"where does X live?" and "which page is stale?" from `knowledge/`, `skills/` and
`runs/`.

## What shipped

- `scripts/knowledge-mcp.mjs` - one standalone Node 24 ESM file, no dependency.
  Tools `map` and `search`; `--check` runs the self test.
- `opencode.jsonc` - connects the server to OpenCode under `mcp.servers`, with
  `protocol: "legacy"`.
- `knowledge/modules/knowledge-mcp.md` - the module page.
- `skills/installing-knowledge-mcp/SKILL.md` - install, use, verify and failure
  guidance; linked into `~/.claude/skills` and `~/.agents/skills`.
- Updates to `AGENTS.md`, `knowledge/MAP.md`, `knowledge/adoption.md` and
  `knowledge/journal.md`.

## Evidence

| Check | Result |
| --- | --- |
| `node scripts/knowledge-mcp.mjs --check` | ok: 2 tools, 27 skills, 5 modules, 0 stale entries |
| `node scripts/check-skills.mjs` | ok: 27 skills |
| `opencode mcp list` | `factory-knowledge connected` |
| MCP call in this session | `search` returned `skills/orchestrating-factory/SKILL.md:63` |
| Fresh OpenCode session, strict prompt | 2 MCP calls; named `SKILL.md:63` and all four stale Basis pairs |
| Independent review | server `verdict: ship`; install skill `verdict: ship with notes` |

The fresh session is the design exit test. It ran in a new OpenCode session in
this repo, used only the MCP tools, and answered both questions. An earlier
fresh session also answered correctly but explored with 9 calls; the strict run
met the 2-call target.

## Findings

The first `map` run found four stale `Basis:` pairs across three module pages:

- `knowledge/modules/harness-linking.md` - `scripts/link-skills.sh@dcb5325a676a`
- `knowledge/modules/skill-library.md` - `skills/README.md@22ab7aaa1134`
- `knowledge/modules/skill-library.md` - `AGENTS.md@661855a1067c`
- `knowledge/modules/validator.md` - `scripts/check-skills.mjs@55ed09d87921`

The hashes were real. A curation pass read the cited files and updated them:

- `harness-linking.md` and `validator.md` keep their text. Only the hashes moved.
- `skill-library.md` had one wrong gotcha. It said nothing checks `AGENTS.md`,
  but `scripts/check-skills.mjs:84` checks both directions. The page now names
  that guard.

Current `--check` output: 0 stale entries.

## Install

The server is connected for this repo by `opencode.jsonc`. It is installed for
all OpenCode projects by `~/.config/opencode/opencode.json`, which starts the
absolute script path in each project folder with `"cwd": "."`.
`opencode mcp list` shows the entry after the first session in that folder uses
it. The install skill is `skills/installing-knowledge-mcp/SKILL.md`.

## Docs impact

Updated: `AGENTS.md`, `knowledge/MAP.md`, `knowledge/adoption.md`,
`knowledge/journal.md`, the three curated module pages, the new module page and
the install skill. The design and brief live in `runs/20261209-knowledge-mcp/`.

## Left over

- `map` with no scope is the full inventory, about 1,600 estimated tokens. Use a
  scope when the caller needs a small payload.
- `--check` covers the protocol paths this server uses. It is not a full MCP
  conformance suite.
