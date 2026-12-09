# Knowledge MCP server

Design note. Standard: Google design doc.
Status: accepted for implementation.

## Understanding summary

- Build a local stdio MCP server, one repo per instance, started at the repo root.
- It reads `knowledge/`, `skills/` and `runs/`.
- Tool `map` returns pointers and counts, plus a stale list. Tool `search` answers
  "where does X live?". A `Basis:` verdict rides on both.
- Markdown stays the only truth. Modules and decisions come from `MAP.md`.
  Skills and runs are computed from their folders on each call.
- The server is read-only, local and dependency-free. A harness without MCP
  behaves as it does today.
- Success is faster orientation: the right page in at most 2 tool calls.

## Context

The repo is a harness-neutral skill library. A cold agent orients by reading
`knowledge/MAP.md`, the skill index in `skills/README.md`, and the `runs/`
folders. That costs reads, and the result depends on the agent's guess about
where to look.

The journal measured the gap: ten questions answered from `knowledge/` cost 2863
tokens, 286 average; the same answers from source cost 8283 tokens, and 2 had no
source file at all (`knowledge/journal.md:6`).

Staleness is checked by hand. A page ends with `Basis: path@hash`
(`skills/maintaining-workspace-knowledge/SKILL.md:56`). The page
`knowledge/modules/skill-library.md:25` records
`skills/README.md@22ab7aaa1134`. The real git blob hash is `edf87f9feb1e` at
HEAD and in the working tree. The page is stale, and nothing reports it.

OpenCode V2 connects local MCP servers over stdio and nests them under
`mcp.servers` (`https://opencode.ai/docs/mcp-servers/`).

## Goals

- Answer "where does X live?" across a knowledge page, a skill and a run.
- Answer "which knowledge pages are stale?" with one verdict per `Basis:` pair.
- Orient a cold agent with one `map` call that returns pointers, not bodies.
- Reach the right page in at most 2 tool calls and at most 600 estimated tokens,
  measured as characters divided by 4.
- Run from a clean clone with `node`, no install step.

## Non-goals

- No writes, no journal append, no page correction, no curator.
- No embeddings, model call, network request or hosted service.
- No multi-repo service. One process serves one repo.
- No run-state control. The server reads runs, it does not gate them.
- No replacement for `check-skills.mjs` or `check-run.mjs`.

## Assumptions

- Node 24 ESM, the runtime named in `knowledge/adoption.md:3`.
- The corpus stays at 200 pages or fewer. A query stays under 100 ms. A cold
  start stays under 1 s.
- A missing `knowledge/` folder still yields skills and runs, with a warning.
- `search` returns pointers and one matching line, not the page body.
- The stdout stream carries JSON-RPC only. Diagnostics go to stderr.

## Design

### Shape

One file, `scripts/knowledge-mcp.mjs`, holds six parts. No part writes to disk
or opens a socket.

```text
stdin/stdout  ->  protocol  ->  tools (map, search)
                                   |
                              scanner  ->  index (memory)
                                   |            |
                              basis check    scoring
```

### Protocol

Newline-delimited JSON on stdin and stdout. The server answers four methods:

| Method | Reply |
| --- | --- |
| `initialize` | protocol version, `capabilities.tools`, `serverInfo` |
| `tools/list` | `map` and `search`, each with an input schema |
| `tools/call` | one JSON text block |
| `ping` | `{}` |

It ignores `notifications/*`. A malformed line returns `-32700`. An invalid
envelope, an id that is not a string or a number, and a method that is not a
non-empty string return `-32600`. Bad params return `-32602`. An unknown method
returns `-32601`. `initialize` requires `protocolVersion`, `capabilities` and
`clientInfo` with a name and a version. A bad request never stops the server:
the next valid call still answers.

### Scanner

Walk `knowledge/`, `skills/` and `runs/`. Resolve each top-level folder and
every read through `realpath`. Refuse a read that leaves the root. Walk the
three canonical trees first and defer every directory symlink, including one at
the top level. Then index a deferred symlink only when its real target is not
already seen, so an alias can neither hide a canonical tree nor duplicate it.
Skip `_template`, `_`-prefixed folders, `.git` and `node_modules`. Skip any
symlink whose real path leaves the repo root. For each Markdown file, collect:

- path, kind (`page`, `skill`, `run`), title, headings
- frontmatter `name` and `description`
- `Basis:` pairs from the last `Basis:` line
- mtime and size

The index is a memory map from path to record, keyed by repo root and path. It
builds on the first call. On a later call, a file is re-read only when its
mtime, ctime, inode or size changed. An entry for a deleted file leaves the map
after the next scan. This follows decision 0003: compute edges, never store them
(`knowledge/decisions/0003-markdown-workspace-memory.md:15`).

### `map`

Input: `{ "scope"?: "all" | "modules" | "decisions" | "skills" | "runs" }`.
Default is `all`.

```json
{ "workspace": "an-software-factory",
  "modules":   [{ "name": "validator", "entry": "scripts/check-skills.mjs", "page": "knowledge/modules/validator.md" }],
  "decisions": [{ "id": "0003", "title": "markdown-workspace-memory", "status": "accepted" }],
  "skills":    [{ "name": "scoping-tasks", "trigger": "Use when a request has no clear end state" }],
  "runs":      [{ "id": "20261208-gap-loop", "type": "feature", "status": "done", "gates": "5/5" }],
  "stale":     [{ "page": "knowledge/modules/skill-library.md", "basis": "skills/README.md@22ab7aaa1134", "verdict": "stale" }],
  "warnings":  [] }
```

- Modules and decisions are parsed from the tables in `knowledge/MAP.md`. A
  wrong column name, a missing separator or a short row adds a warning and
  leaves the table empty.
- Skills come from `skills/*/SKILL.md` frontmatter. The trigger is the text
  after "Use when".
- A run's `type` and `level` come from `BRIEF.md`. Its status is `done` when
  each of the five named gates has a passing row in `RUN.md`, else `open`. A
  later row for the same gate wins. Its gate count reads `n/5`. The `runs/`
  folder is resolved and checked before it is enumerated.
- The stale list covers every knowledge page. Each line names the page, the
  `Basis:` pair and the verdict.
- `scope` omits the other groups. The stale list is always present.

### `search`

Input: `{ "query": string, "kind"?: "page" | "skill" | "run", "limit"?: 5 }`.
`limit` is capped at 10.

```json
{ "results": [{ "path": "skills/orchestrating-factory/SKILL.md", "kind": "skill",
                "title": "Parallel slices", "line": 86,
                "text": "Within a group, writer paths are pairwise disjoint.",
                "verdict": "n/a", "score": 12.4 }],
  "hint": "optional text when results is empty" }
```

Scoring, per file, with query terms lowercased and stop words dropped:

| Field | Weight |
| --- | --- |
| title | 5 |
| path | 4 |
| heading | 3 |
| frontmatter description | 3 |
| body | 1 |

An exact phrase match adds 6. The best line is the line with the most distinct
query terms; a tie takes the first. A body line counts each term twice and a
frontmatter line counts once, so the answer in the body outranks the route
description. Results sort by score, then path. A knowledge page carries its worst
`Basis:` verdict. A skill or a run carries `n/a`. Every result carries
`warnings`, including an empty result, which also gets a `hint` that names `rg`
as the next step.

### Basis check

Parse `path@hash` pairs from the last `Basis:` line. Compute the git blob hash
as `sha1("blob " + byteLength + "\0" + content)` with `crypto`, then take the
first 12 hex characters. Use sha256 first 12 when the repo has no `.git` folder.
Compare each pair:

| Case | Verdict |
| --- | --- |
| hash matches | `fresh` |
| hash differs | `stale` |
| no `Basis:` line | `n/a` |
| a `Basis:` line with no valid pair, including `Basis: ,` | `missing` |
| a pair is not exactly 12 hex characters | `missing` |
| target file absent | `missing` |
| target leaves the repo root | `missing` |

### Errors

| Case | Result |
| --- | --- |
| Unknown tool | error `-32601` |
| Missing or wrong argument | error `-32602`, message names the field |
| Query under 2 characters | error `-32602` |
| No hits | success with `results: []` and `hint` |
| Unreadable or escaping file | skip it, add one warning, finish the call |
| Missing `knowledge/` | skills and runs still return, plus a warning |
| Broken `MAP.md` table | modules or decisions empty, plus a warning |

A warning never becomes a failure. A caller can tell "nothing found" from "the
server broke".

### Check mode

`node scripts/knowledge-mcp.mjs --check` exits non-zero on the first failure.
It uses only builtins.

1. Protocol: spawn itself, send `initialize` and `tools/list`, assert two tools.
   Send a null `params`, an object id and a missing method, assert `-32602` and
   `-32600`, then assert a valid `ping` still answers.
2. Map on this repo: modules ≥ 3, skills ≥ 24 with `orchestrating-factory`
   present, runs ≥ 1, `_template` absent, and every stale entry carries a page,
   a basis and a verdict.
3. Search fixtures, each with a known page:

   | Query | Expected path |
   | --- | --- |
   | `one writer per path` | `skills/orchestrating-factory/SKILL.md` |
   | `harness link` | `knowledge/modules/harness-linking.md` |
   | `adopt a repo` | `skills/adopting-repos/SKILL.md` |
   | `Basis hash` | `skills/maintaining-workspace-knowledge/SKILL.md` |
   | `gate rows` | `skills/orchestrating-factory/SKILL.md` |

   The acceptance query must also return the factory skill at line 63 or 86,
   with the one-writer-per-path rule in its text.
4. Errors: empty query gives `-32602`; unknown tool gives `-32601`; an unknown
   argument gives `-32602`.
5. Budget: the acceptance search and the `modules` map each serialize to 2400
   characters or fewer, which is 600 estimated tokens.
6. Hash vectors: fixed git blob sha1 and sha256 values, checked in a temp git
   folder and a temp plain folder, so the oracle does not trust the code under
   test.
7. Staleness oracle in a temp folder under `os.tmpdir()`: a wrong hash gives
   `stale`, a corrected hash gives `fresh` for the page, a 7-character hash, an
   empty `Basis:` line and a deleted target give `missing`.
8. Alias fixtures: `knowledge/alias -> skills/` keeps the canonical skill,
   `skills/demo/reference -> knowledge/` keeps the canonical page, its `page`
   kind and its verdict, and top-level `runs/ -> knowledge/` keeps the same
   canonical page.

Normal mode never writes. Only `--check` touches a temp folder, and it says so
in its output.

## Alternatives

- Persistent index at `.knowledge-index.json` - rejected: adds a stored artifact
  that can go stale; decision 0003 says compute, never store.
- Delegate to `rg` - rejected: adds a runtime dependency outside Node and makes
  cross-kind ranking harder.
- Official MCP SDK - rejected: adds `node_modules` and a lockfile to a repo that
  has neither, and breaks clone-and-run.
- Embeddings - rejected: needs a model call or a network request, and the corpus
  is small enough for term scoring.
- Hosted service for a team - rejected: adds auth, hosting and a cache to
  invalidate for one local corpus.
- Separate `staleness` tool - rejected: `map` already lists every stale page and
  `search` marks each hit; a third call works against the success measure.
- `map` with page bodies - rejected: token cost; a pointer is enough to decide
  the next read.
- Multi-repo server - rejected: the knowledge convention is per repo, and one
  process per repo keeps the path jail simple.

## Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| `Basis:` or page format changes | medium | `--check` fixtures; the reviewer checks the parser against the template |
| Term search misses a paraphrase | medium | Weights, exact-phrase bonus, and a `hint` that names `rg` |
| mtime and size cache misses a same-size edit | low | Keep `mtimeMs`; `--check` reads from disk |
| Symlink escapes the repo root | low | `realpath` jail on every record |
| OpenCode waits on the 2026-07-28 probe | low | Set `"protocol": "legacy"` in the server entry |
| A hand-written JSON-RPC bug | medium | Protocol smoke test inside `--check` |
| Stale list grows with no curator | medium | `map` always lists it; a run names the curator |

## Open questions

- Who owns the server when a page format changes? The maintainer of
  `skills/maintaining-workspace-knowledge` decides.
- Does a stale page stay in `map` or hide? It stays, with its verdict, so the
  agent can fall back to code.
- Does `AGENTS.md` get a row for the script? It is a script, not a skill, so the
  folder table grows a line at implementation time.

## Decision log

| # | Decision | Alternatives | Why |
| --- | --- | --- | --- |
| D1 | Index `knowledge/`, `skills/` and `runs/` | knowledge only | Skills and runs have no knowledge page |
| D2 | `map` returns pointers only | bodies, one-line summaries | Token cost, and a pointer decides the next read |
| D3 | No separate `staleness` tool | own tool | `map` lists all stale pages; fewer calls |
| D4 | Node 24 ESM, zero dependency, one file | SDK, Python, Go | Matches the repo runtime and clone-and-run |
| D5 | Scan and score per call, cache by mtime and size | stored index | Freshness; decision 0003; under 100 ms at 200 pages |
| D6 | `--check` inside the file | separate test file | The standalone rule |
| D7 | git blob sha1 first 12, sha256 fallback | content sha256 only | Matches `maintaining-workspace-knowledge` |
| D8 | One repo per process, `cwd` is the root | many repos, hosted | Fits the per-repo memory convention |
| D9 | Read-only, `realpath` jail | allow writes | Safety and a small surface |
| D10 | Empty result is a success with a hint | empty result is an error | The agent can tell "nothing" from "broken" |
| D11 | Warnings never fail a call | fail fast | Partial knowledge is still useful |
| D12 | Weight title and path above body | flat scoring | Small corpus needs precision |
| D13 | `protocol: "legacy"` in OpenCode | default probe | Avoids a startup wait on `server/discover` |
| D14 | A body line counts twice in the best-line choice | flat term count | The frontmatter description must not outrank the rule in the body |
| D15 | 600 tokens = 2400 characters, measured on the acceptance search | a tokenizer | No dependency; one deterministic budget check |
| D16 | Canonical trees first, then a deferred alias pass | per-branch ancestor set | One guard, and an alias cannot hide or duplicate the real tree |

## Acceptance

1. `node scripts/knowledge-mcp.mjs --check` exits 0.
2. `opencode mcp list` shows `factory-knowledge` as connected.
3. In a fresh OpenCode session in this repo, ask "where does one writer per path
   live?". Pass names `skills/orchestrating-factory/SKILL.md` and quotes the
   one-writer-per-path rule (line 63 or 86) in at most 2 tool calls.
4. In the same session, ask "which knowledge page is stale?". Pass names
   `knowledge/modules/skill-library.md` and the failed `Basis:` hash.

Project config for step 2:

```jsonc
// opencode.jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "factory-knowledge": {
        "type": "local",
        "command": ["node", "scripts/knowledge-mcp.mjs"],
        "cwd": ".",
        "protocol": "legacy"
      }
    }
  }
}
```
