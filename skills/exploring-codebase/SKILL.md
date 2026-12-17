---
name: exploring-codebase
description: Answers a question about a codebase with file and line evidence and changes no files. Use when someone must find where behavior lives, how a flow works, or what depends on a symbol before planning or editing.
---

# Exploring a codebase

Answer one question with evidence. Edit nothing.

Track this checklist:

```text
- [ ] 1. knowledge/MAP.md read before any source file
- [ ] 2. Page found, Basis hashes checked
- [ ] 3. Entry point confirmed in code
- [ ] 4. Flow followed end to end
- [ ] 5. Every claim carries path:line
- [ ] 6. What you learned appended to the journal
```

1. Open `knowledge/MAP.md` first. It is the only file you load before deciding where to look.
2. Take the page the map names and compare its `Basis:` hashes with the working tree. A stale page is a lead, not an answer.
3. Restate the question. If it has two parts, split it and answer one.
4. Confirm the entry point in code: a route, an exported function, a CLI command or a test.
5. Follow the flow only as far as the page is silent. Read the whole function you land in, not a slice of it.
6. Cite. Every claim carries `path:line`.
7. Append one line per fact to `knowledge/journal.md`. One fact, one line, with its `path:line`. Never edit a page during a run; the curator folds the journal later.
8. For a broad lookup, cited prompt pack or dependency impact, use the local
   context index (`context_index_search`, `context_pack`, `context_impact` or
   `scripts/context-index.mjs`). It cites `path:line` with freshness hashes and
   reports extracted link/import/Basis edges; rebuild it when stale and treat
   it as a cache, not proof.

Findings only. Make no edits to code and no proposals here. Planning happens after, in another skill.

If no page exists, explore, then journal. A flow page is written on the second ask, not the first: record the first ask in `knowledge/questions.md` and answer it from the code.

If the repo cannot answer the question, say what is missing and record it in `knowledge/questions.md`. When the code and its docs disagree, report the code and name the disagreement.

## Output

```text
Question:
Answer:      <three sentences at most>
Evidence:    <path:line -> what it shows>
Also found:  <dead paths, other callers, surprises>
Unknown:     <what the repo does not answer>
```

## Related

- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) owns the map and journal this skill reads and writes.
- [planning-work](../planning-work/SKILL.md) turns answers into slices.
- [reviewing-code](../reviewing-code/SKILL.md) uses the same evidence rule on a diff.
