---
name: navigating-repos
description: Answers where a behavior lives in a repository by calling map and search before any file read, and re-scans only when a verdict says the page is stale. Use when a question asks where code lives, what an endpoint or service does, or which files a change touches, and a repo map exists or the map and search tools are available.
---

# Navigating a repository

One order answers most questions. The map first, the search second, the code last. Reading ten files to answer one question is the failure this skill prevents.

Track this checklist:

```text
- [ ] 1. Map called, one facet chosen
- [ ] 2. Search called, one path chosen
- [ ] 3. Verdict read before the file
- [ ] 4. One file read, or the code consulted when stale
```

## Order

1. Call `map`. Read the facets, their row counts and their verdicts. Use `scope: "facets"` for a small reply. If a facet is missing, the next step is [mapping-repos](../mapping-repos/SKILL.md).
2. Call `search` with the words the repo would use: a route, a service name, a symbol. Keep it short.
3. Read the verdict on the hit before the file. `fresh` means the page describes the code. `stale` means the code moved.
4. Read one file, at the `path:line` the hit names.
5. When a hit is `stale`, answer from the code, then run the scanner and tell the reader the page moved.

For a full-tree keyword lookup, a token-bounded prompt pack or a dependency
impact query, use the local context index (`context_index_search`,
`context_pack`, `context_impact`, or `scripts/context-index.mjs`). Each hit
carries `path:line`, a heading, a freshness verdict and extracted
link/import/Basis edges. Rebuild with `build --incremental` when stale; the
index is a derived cache and never replaces `knowledge/` or code evidence.

## Arguments

`search` takes `query`, `kind` (`page`, `skill` or `run`), `limit` (1 to 10) and `tier` (0, 1 or 2). It takes no facet and no glob. To narrow a query, change the words, the tier or the limit.

## Tiers

| Tier | Source | Meaning |
| --- | --- | --- |
| 0 | knowledge and facet pages | the answer is written down |
| 1 | code paths and names | the answer is a file |
| 2 | code bodies | the answer is a line in a file |

The reply names the tier. Tier 2 is slow and rare. A `truncated` reply means the search stopped at the cap: narrow the query.

## Rules

A facet answers a class of question: `endpoints` for routes, `services` for entry points, `data` for tables and queues. Ask the facet page before the free text.

An empty result is information. The map has no row, so read the code and add the row on the next pass. Do not invent a path.

Never call `search` twice with the same query. Change the words, the tier or the limit.

## Output

```text
Answer:  <one sentence>
Where:   <path:line>
Source:  facet <name> | code | knowledge page
Verdict: fresh | stale | missing | n/a
```

## Related

- [mapping-repos](../mapping-repos/SKILL.md) builds or repairs the map this skill reads.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) owns hand-written decisions and module pages; the facets are generated.
- [exploring-codebase](../exploring-codebase/SKILL.md) is the fallback when no map exists.
- [implementing-changes](../implementing-changes/SKILL.md) changes the code after this skill names it.
- [reading-history](../reading-history/SKILL.md) explains why the code became what the map describes.
