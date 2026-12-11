---
name: mapping-repos
description: Builds a repo map for any repository from one config file and a bounded explore pass, so a later session searches a page instead of re-reading the code. Use when a repository needs a first map, when the config file is missing, or when the map is partial, stale or has a facet with no rows.
---

# Mapping a repository

A repo map has four parts. One config file says where the code is. A scanner writes the structure. You write the meaning. A server answers `map` and `search`.

The scanner writes structure, never prose. You write prose, never structure. A re-scan then replaces structure and keeps your summaries.

Track this checklist:

```text
- [ ] 1. Stack named and code globs chosen
- [ ] 2. Config written from the example
- [ ] 3. Scan exits 0, every facet has rows
- [ ] 4. Bounded read pass finished
- [ ] 5. Every row has a summary
- [ ] 6. Verify exits 0
```

## Build

1. Read the manifests: `package.json`, `pyproject.toml`, `go.mod`, `pom.xml`, `composer.json`, `Gemfile`. Name the folders that hold code.
2. Choose facets. Default to `endpoints`, `services`, `schemas` and `data`. A `flows` page is hand-written, not a facet. Add a facet only when the repo has a shape the four miss.
3. Copy `.repo-map.jsonc.example` to `.repo-map.jsonc`. Set `code`, `ignore` and one facet per page. A pattern is RegExp source, applied to one line, with one capture group for the row label. A facet may set `summaryFrom` to quote a declared field, such as a skill `description`.
4. Run the scanner from the target repo root. The scanner is one file, so an absolute path needs no install. Resolve the library folder: `FACTORY_ROOT`, then `~/.factory` (`%USERPROFILE%\.factory` on Windows), then your clone. When `~/.factory/bin` is on `PATH`, `factory repo-map-scan scan` does the same.
   ```bash
   FACTORY=${FACTORY_ROOT:-$HOME/.factory}
   node "$FACTORY/scripts/repo-map-scan.mjs" scan
   ```
   A facet with zero rows is a wrong pattern. Fix the pattern and run again. Never edit the page to hide an empty facet.
5. Read `TO-READ.md` in the folder named by `map`. Open each file once, up to `cap.aiFiles`.
6. Fill one summary per row: what the thing does, in the repo's words, and keep the identifiers. They are the search terms later. An empty cell is a failure.
7. Write a flow page only for a flow that crosses three or more files.
8. Run `node "$FACTORY/scripts/repo-map-scan.mjs" verify`. Fix `missing`. Leave `stale` for the next pass.
9. Commit the config and the map folder. Do not commit a map with empty summaries, unless `summaryFrom` fills them.

## Rules

The cap is the contract. At `cap.aiFiles`, stop and say the map is partial. A partial map with a named gap is useful. A silent truncation is not.

Never hand-edit a skeleton table. Re-scan, then refill only the changed rows.

A summary states what the code cannot say about itself. Do not restate a route string that the row already shows.

## Output

```text
Facets:       <name: rows, files>
Files read:   <n> of <total>, cap <n>
Partial:      yes | no
Verify:       fresh <n>, stale <n>, missing <n>
Map:          <map folder>
```

## Related

- [navigating-repos](../navigating-repos/SKILL.md) uses the map this skill builds.
- [exploring-codebase](../exploring-codebase/SKILL.md) answers one question; this skill builds the reusable map.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) owns hand-written decisions and module pages; this skill owns the generated facets.
- [adopting-repos](../adopting-repos/SKILL.md) records the verify command this skill extends.
- [writing-docs](../writing-docs/SKILL.md) holds the standard for the flow pages.
