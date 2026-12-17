---
name: maintaining-workspace-knowledge
description: Maintains a repository knowledge base of the workspace map, module pages, flows, decisions and open questions so a later session reads a page instead of the code. Use when exploring a workspace would repeat earlier work, when a decision or invariant must outlive the session, or when the knowledge base is missing or stale.
---

# Maintaining workspace knowledge

Memory lives in the repo, in Markdown a human can read.

Track this checklist:

```text
- [ ] 1. Map exists and is under 60 lines
- [ ] 2. Each fact points at path:line, never at pasted code
- [ ] 3. Basis hashes recorded and current
- [ ] 4. Unknowns recorded in questions.md
- [ ] 5. One curator wrote the pages
```

## Layout

```text
knowledge/
  MAP.md              modules, entry points, ownership - under 60 lines
  modules/<name>.md   purpose, invariants, gotchas - under 120 lines
  flows/<behavior>.md one behavior in order - under 60 lines
  decisions/NNNN-*.md MADR 4.0.0 record
  questions.md        open unknowns, one per line
  journal.md          append-only capture log
```

## Read protocol

1. Load `MAP.md` and nothing else.
2. Open the one page the map names. Check its `Basis:` line against the working tree.
3. Fresh page: answer from the page and its cited `path:line`. Read the file only when the page is silent.
4. Stale or absent page: explore the code, then append to the journal.
5. Search before reading. `grep` for the symbol, then read the file it names.

## Write protocol

Any agent may append one line to `journal.md`. No other write is allowed during a run.

```text
YYYY-MM-DD | module | fact in one sentence | path:line
```

A curator runs when no other agent writes, folds the journal into pages, dedupes, updates `Basis:`, then empties the journal. One writer, as [orchestrating-factory](../orchestrating-factory/SKILL.md) requires.

## Rules

Store reasons, invariants and entry points. Compute edges. A stored list of callers is a bug waiting to be trusted.

A page copies no code. It cites `path:line` and states what the code cannot say about itself.

`Basis:` holds one hash per cited file: `path@<git blob sha>` from `git hash-object`, or `path@<sha256 first 12>` when the repo is not git. Both hash the LF form of the file, so a CRLF checkout agrees with an LF checkout. A mismatch means the page is stale; mark it and fall back to code.

A generated base is read-only. When a tool builds the pages from data files, write the data file and run the rebuild; an edit to the generated page is lost on the next run. A page or entry marked as human origin is never rewritten by an agent.

For cited lookup across the whole working tree, use the rebuildable local context index (`scripts/context-index.mjs` or `context_index_search`, `context_pack`, `context_impact`). It indexes Markdown, scripts, evals and CI files into SQLite/FTS5 with source hashes, expands a query into a token-bounded cited pack and reports link/import/Basis impact. Treat it as a derived cache: `knowledge/` Markdown and the code remain truth, and stale results flag their sources.

Flows are written on the second ask, never on the first. First ask goes to `questions.md`. Pay for the page once, when a second person needs it.

A page unread across 10 runs is deleted, not archived.

Skeletons: [templates](references/templates.md).

## Curator output

```text
Journal lines folded: <n>
Pages updated:       <paths>
Pages marked stale:  <paths>
Pages deleted:       <paths and why>
Questions closed:    <ids>
```

## Related

- [adopting-repos](../adopting-repos/SKILL.md) records whether a repo's knowledge is hand-written or generated.
- [exploring-codebase](../exploring-codebase/SKILL.md) reads this base first and journals what it learns.
- [planning-work](../planning-work/SKILL.md) slices along the module seams in `MAP.md`.
- [writing-docs](../writing-docs/SKILL.md) holds the MADR standard the decisions use.
