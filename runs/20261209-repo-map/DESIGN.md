# Repo map for any repository

Design note. Standard: Google design doc.
Status: accepted for implementation.

## Understanding summary

- One config file per repo, `.repo-map.jsonc`, declares the code shape: globs,
  facets, patterns and synonyms.
- A zero-dependency scanner, `scripts/repo-map-scan.mjs`, walks the code and
  writes skeleton facet pages. Each row holds a location and an empty summary.
- The agent writes the meaning: one summary line per row, and one flow page for
  a flow worth naming. The AI enrichment is the agent in the session.
- The existing `scripts/knowledge-mcp.mjs` serves the result with `map` and
  `search`, in three tiers, and reports a `Basis:` verdict per hit.
- The per-repo work is one config file and one explore pass. No install step,
  because the server is already installed once, globally.
- The map is committed Markdown, so it is shared, reviewable and hashed. Code
  remains the source of truth, and the hash check shows when a page drifts.

## Context

The knowledge server exists and is connected. It answers `map` and `search` over
`knowledge/`, `skills/` and `runs/` for this repo, and `AGENTS.md` installs it
globally, so it starts in every OpenCode project and reads that project's
`knowledge/` (`AGENTS.md:150`). The server is 1089 lines, has two tools, and
`--check` passes (`knowledge/journal.md`, 2026-12-09).

That covers this repo and any repo that already keeps a `knowledge/` folder. It
does not cover a 10k-file codebase with no such folder. The gap is measured: ten
questions answered from `knowledge/` cost 2863 tokens; the same answers from
source cost 8283, and two had no source file (`knowledge/journal.md:6`).

A cold agent in a new repo orients by guessing. It lists folders, then greps,
then reads. "Where are the endpoints" costs several calls and a wide read.

The corpus size changes the design. At 10k files, no agent reads the repo, and
no server indexes every body on each call. Structure must be indexed once, and
bodies must stay unread until a query needs them.

## Goals

- Answer "where are the endpoints?", "where are the services?" and "what do they
  do?" in one or two tool calls, on a repo the server has never seen.
- Hold at 10k files or more: the scan stays under 10 seconds, and the agent
  reads at most about 2% of files.
- Make the per-repo work one config file and one bounded pass.
- Report a stale page with the exact source that moved, not just the page.
- Fail in the open when a config pattern matches nothing.
- Reuse the installed server. No second server, no second client config.

## Non-goals

- No embeddings in v1. Term scoring over curated pages finds the domain words.
- No AST, no language server, no per-framework parser code.
- No hosted service, no model call from the server, no API key.
- No server writes. The scanner is the only writer.
- No CI job. The pass runs when a person or an agent asks for it.
- No monitoring of every repo. One process serves one repo root.
- No replacement for `check-skills.mjs`, `check-run.mjs` or `verify`. Each keeps
  its own job.

## Assumptions

- Node 24 ESM is present, as `knowledge/adoption.md:3` records.
- The server is installed once, globally, per `AGENTS.md:150`.
- The config is `.repo-map.jsonc` at the repo root. Its presence is what turns
  the map on. No config means today's behaviour, unchanged.
- The map folder defaults to `.repo-map/`. A `map` key overrides it, and this
  repo points it under `knowledge/repo-map/`, which the existing scan already
  covers.
- Patterns are RegExp source strings, applied per line. A pattern declares what
  a row looks like, not how to parse a language.
- The agent that runs the pass is the model in the session. The server never
  calls a model.
- `rg` is optional. Tier 2 uses it when present and a Node walk when absent.
- The map is committed. A generated map that nobody commits cannot be hashed or
  reviewed.

## Design

### Shape

Two scripts, one config, one map folder. The split is deliberate: the scanner
writes, the server never does.

```text
repo-root/
  .repo-map.jsonc           # the only per-repo file a human writes
  .repo-map/
    endpoints.md            # method, route, file:line, summary
    services.md             # service, entry, port, summary
    flows/<name>.md         # one request or job, step by step
    data.md                 # tables, models, queues
  scripts/repo-map-scan.mjs # CLI: scan and verify. writes. zero dependency
  scripts/knowledge-mcp.mjs # server: map and search. read-only
```

### Config

The whole per-repo contract. Every key is optional except `code`.

```jsonc
{
  "map": "knowledge/repo-map",
  "code": ["src/**/*.{ts,tsx,py,go}", "app/**"],
  "ignore": ["**/*.test.*", "**/node_modules/**", "vendor/**"],
  "cap": { "pages": 8, "rows": 200, "aiFiles": 200 },
  "facets": {
    "endpoints": { "glob": "src/**/*.ts", "pattern": "@(Get|Post|Put|Delete)\\(\\s*[\"']([^\"']+)" },
    "services":  { "glob": "**/Dockerfile", "pattern": "^FROM" },
    "schemas":   { "glob": "**/openapi.{yaml,json}" }
  },
  "synonyms": { "retry": ["backoff", "attempt", "again"] }
}
```

- `code` decides what tier 1 and tier 2 may read.
- `facets` decides which pages exist and what a row looks like. A facet with no
  `pattern` counts files, and the row is the path.
- A facet `glob` filters the walked tree, not `code`. A `Dockerfile` outside
  `code` still becomes a row. `code` bounds tiers 1 and 2 only.
- `cap.aiFiles` bounds the explore pass. `cap.rows` and `cap.pages` bound the
  map. A crossed `cap.rows` or `cap.pages` warns and the scan still finishes. A crossed
`cap.aiFiles` warns, and the short `TO-READ.md` sets `partial` on `map`.
- `synonyms` widens a query without a model. It is the only recall knob.

### `scan`

`node scripts/repo-map-scan.mjs` runs at the repo root.

1. Read the config. Missing config exits 2 and names the template file.
2. Walk `code`, minus `ignore`. Skip symlinks whose real path leaves the root.
3. For each facet, apply `glob` then `pattern`, and collect `path:line` plus the
   captured text.
4. Write the skeleton page: a header, a three-column table (`Location`,
   `Match`, `What it does`) with an empty summary cell, and a `Basis:` line
   listing every source with its hash.
5. Record the first `cap.aiFiles` distinct files in `TO-READ.md`: facet rows
   first, then the remaining `code` files in path order.
6. When git is present, warn about a source that `git ls-files` does not list,
   because a removed file leaves a `missing` row.

The scan never writes prose. A re-scan keeps a filled summary when the file and
the match are unchanged, and clears it when the match changed. The line number
alone is not the key, so a moved line keeps its summary.

Each facet prints one line: `endpoints: 42 rows in 9 files`. A facet with zero
rows, zero files or a bad regex is a failure, not a warning.

### Enrichment

This is the only step with a model, and the model is the agent in the session.

1. Read `TO-READ.md`. Open each file once.
2. For each row, write one sentence: what the thing does, in the repo's words.
   Keep the identifiers. They are the search terms later.
3. Write a `flows/<name>.md` only for a flow that crosses three or more files.
   Stop at `cap.pages`.
4. Run `verify`. Fix a `missing` source. Leave `stale` to the next pass.

The pass stops at `cap.aiFiles`. Past that, the map is a partial map with a
named gap, and the server says so.

### `verify`

Recompute each source hash on each `Basis:` line: git blob sha1 when `.git`
exists, sha256 first 12 otherwise. Compare the first 12 hex characters.

| Case | Verdict |
| --- | --- |
| hash matches | `fresh` |
| hash differs | `stale` |
| source absent | `missing` |
| source leaves the root | `missing` |
| `Basis:` line unreadable | `missing` |

`verify` prints one line per pair, names the row that owns it, and exits
non-zero when any pair is not `fresh`. `--check` runs the whole thing on a
generated fixture: 10k files, a known pattern, one wrong pattern and one moved
file. It reads no repo state and touches only `os.tmpdir()`.

### Server: `map`

`map` gains a `facets` group, read from the config and the map folder. Pointers
and counts only, as today.

```json
{ "workspace": "shop-api",
  "facets": [{ "name": "endpoints", "page": ".repo-map/endpoints.md",
               "rows": 42, "verdict": "fresh" }],
  "partial": false,
  "warnings": [] }
```

`partial` is true when `TO-READ.md` holds fewer files than `code` matched, so the pass stopped at `cap.aiFiles`.
`map` keeps its current groups. `scope` adds `facets`. With no config, `facets`
is absent and the reply is byte-for-byte today's reply.

### Server: `search`

`search` gains three tiers and one new reply field, `tier`.

| Tier | Source | Cost | Runs when |
| --- | --- | --- | --- |
| 0 | knowledge pages, skills, runs and facet pages | milliseconds | always, first |
| 1 | path and symbol names from `code` | one walk, about 40 ms at 10k files | tier 0 returns nothing |
| 2 | file bodies | slow, capped | tiers 0 and 1 return nothing, or `tier: 2` is asked |

Tier 1 splits a path on `/`, `-`, `_`, `.` and camelCase. A match in a segment
scores below a facet row and above a body line. Tier 1 recomputes on each call:
a names-only walk is cheap, and a cache would serve a renamed file.

A forced `tier` runs only that tier. Automatic mode walks 0, then 1, then 2, and
stops at the first hit.

Tier 2 uses `rg --json` when it exists, and a Node walk when it does not. Both
stop at `cap.aiFiles` files or 30 MB, and the reply sets `truncated: true` when
they stop early.

`TO-READ.md` is a work list, not a page, so the server skips it.

Tier 2 bounds a different unit per engine. `rg` caps the number of matched
files; the Node walk caps the number of files it reads and stops before a match
may appear. Both set `truncated`, so a caller can tell a partial answer.

`tier` in the reply explains a slow call. Without it, an agent blames the server.

### Skills

Two skills, with one boundary line each way.

| Skill | Job | Exit test |
| --- | --- | --- |
| `mapping-repos` | Ask three questions, write `.repo-map.jsonc`, run `scan`, drive enrichment, run `verify` | `verify` exits 0; one question returns a `path:line` |
| `navigating-repos` | Order the work: `map`, `search`, `rg`, read. Re-scan on a `stale` verdict | a cold session names a file and a line in 2 calls |

Boundary: `maintaining-workspace-knowledge` owns hand-written decisions,
modules and flows. The facet pages are generated structure, owned by the
scanner and the pass. Both use the same `Basis:` rule. Each skill carries a
`## Related` link to the other, and to `maintaining-workspace-knowledge`.

### Errors

| Case | Result |
| --- | --- |
| Config absent | `scan` exits 2 and names the template file |
| Bad regex in a facet | `scan` exits non-zero, names the facet |
| A facet with 0 rows | `scan` exits non-zero, names the facet |
| Glob matches 0 files | `scan` exits non-zero, names the facet |
| A bound crossed | warn, finish, and set `partial` |
| Symlink leaves the root | skip, one warning |
| No map in the repo | `map` omits `facets`; `search` stays on tier 0, because tiers 1 and 2 need `code` |
| Tier 2 capped | success with `truncated: true` |
| No hits | success, `results: []`, a hint that names `rg` |

A warning never fails a server call. A broken config fails the scan, because the
scanner is the tool that can fix nothing silently.

## Alternatives

- A second server, `repo-map-mcp.mjs` - rejected: a second client entry, a
  second install and two owners of `search`. The installed server already starts
  in every project.
- Fixed facets written by the agent only - rejected: unbounded at 10k files.
- Per-framework extractors - rejected: parser code per ecosystem, and this repo
  has no dependency budget.
- Tree-sitter or a language server - rejected: an install step, and clone-and-run
  is the delivery rule.
- Embeddings - rejected: a model, a key or a download, and the facet pages are
  already the domain words.
- A stored index at `.repo-map/index.json` - rejected: a second truth that goes
  stale; decision 0003 says compute, never store.
- A CI job that rebuilds the map - rejected: no owner, and a stale map with a
  `stale` verdict is usable.
- Server calls a model at index time - rejected: breaks read-only and offline.

## Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| A wrong pattern returns zero rows silently | medium | `scan` fails, and `--check` holds a wrong-pattern fixture |
| The map goes stale and nobody notices | medium | `verify` per row, `verdict` on every hit, `partial` on `map` |
| Re-scan overwrites a written summary | medium | Keep a summary by file, match and ordinal; `--check` covers it |
| Tier 2 walks 10k bodies and blocks | low | File and byte caps, `truncated`, and `rg` when present |
| Two memory systems drift apart | medium | The boundary line, plus `## Related` in both directions |
| The agent writes vague summaries | medium | `mapping-repos` names the shape: what it does, in the repo's words |
| A big monorepo has 40 services | low | `cap.pages` warns; the pass stops and `partial` is true |

## Open questions

- Does `.repo-map/` ship in the template, or is `.repo-map.jsonc.example` the
  only copy? The example keeps the repo clean; the template teaches the shape.
- Should `scan` write `TO-READ.md` into the map folder, or into `runs/` for the
  current pass? The map folder is simpler and survives a session.
- Who owns the first map on a legacy repo with no config: the person asking, or
  the agent that hit a miss? `navigating-repos` may offer the pass on a miss.

## Decision log

| # | Decision | Alternatives | Why |
| --- | --- | --- | --- |
| D1 | Extend `knowledge-mcp.mjs`, do not add a server | second server | One install, one client entry, one owner of `search` |
| D2 | Lexical and structural search, no embeddings | embeddings, hybrid | Offline, clone-and-run, and the pages carry the domain words |
| D3 | The scanner writes structure, the agent writes meaning | agent writes both | Bounded pass, safe re-scan, small merge |
| D4 | Patterns in the config, no per-framework code | extractors, AST | One scanner for any stack, five lines per repo |
| D5 | Three tiers: pages, names, bodies | one flat scan | Holds at 10k files; `tier` explains the cost |
| D6 | A zero-row facet is a failure | warning | A silent empty page is the worst outcome |
| D7 | `Basis:` per source, not per page | page hash | `verify` can name the page, the source and its row range |
| D8 | Scanner in its own file, server read-only | one file for both | The read-only rule stays provable by the file that holds it |
| D9 | Map commits to the repo | generated and ignored | Shared, reviewable, hashable |
| D10 | Two skills: build and use | one skill, three skills | One skill per job, per this repo's rule |
| D11 | Boundary line with `maintaining-workspace-knowledge` | fold it in | Two page kinds, one `Basis:` rule, two owners named |
| D12 | Default map folder `.repo-map/`, overridable | always `knowledge/` | A repo with no memory still gets a map; this repo points it under `knowledge/` |
| D13 | A facet glob filters the walked tree, not `code` | facets filter `code` | A `Dockerfile` or a schema outside `code` still becomes a row |
| D14 | Tier 1 recomputes per call | cache by directory mtime | About 40 ms at 10k names; a cache would serve a renamed file |
| D15 | A forced `tier` runs only that tier | force the minimum | "Show me what tier 2 finds" must be a real test, not a hint |
| D16 | The summary key is the file plus the match, plus an ordinal | key by path:line | A moved line keeps its summary; two rows with one match cannot swap text |
| D17 | A configured map folder outside `knowledge/` is indexed | always use `knowledge/` | A repo with no memory gets `.repo-map/` and still reaches tier 0 |
| D18 | A facet may quote a declared field (`summaryFrom`) | leave the cell empty | A skill `description` is already the "what it does" text; quoting it is not authoring |

## Acceptance

1. `node scripts/repo-map-scan.mjs --check` exits 0, with scan plus verify under
   10 seconds on a generated 10k-file fixture.
2. A wrong pattern makes `scan` exit non-zero and names the facet.
3. A facet with 0 rows makes `scan` exit non-zero.
4. `node scripts/knowledge-mcp.mjs --check` still exits 0, and `tools/list` is
   still `map,search`.
5. With no config, `map` and `search` return today's reply.
6. `verify` on a changed source names the page, the source and the row range.
7. In a fresh OpenCode session in a configured repo, "where is the orders
   endpoint?" names a file and a line in at most 2 tool calls.
8. `node scripts/check-skills.mjs` passes with 27 skills, and `AGENTS.md` lists
   the two new rows.

Docs impact: `AGENTS.md` gains two skill rows and a repo-map section;
`knowledge/MAP.md` gains a `repo-map` module page; `knowledge/adoption.md`
`Knowledge:` names the scanner.
