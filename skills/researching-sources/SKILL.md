---
name: researching-sources
description: Answers a question from an external source at a pinned version, such as library documentation, release notes, an API reference or a standard, and records the citation, the version and what the source does not cover. Use when the answer depends on how an outside library or service behaves, when a version must be confirmed, or when the model would otherwise answer from memory.
---

# Researching sources

An answer from memory is a guess with good grammar.

Track this checklist:

```text
- [ ] 1. Question written as one sentence with the version in it
- [ ] 2. Primary source opened, not a search snippet
- [ ] 3. Repo evidence checked first
- [ ] 4. Citation recorded: location, version, date
- [ ] 5. Limits of the source stated
```

1. Write the question as one sentence that contains the version, for example "which option in `lib` 4.2 rejects an empty list". Output: the question. If the version is unknown, read the lockfile or manifest and fix the version first.
2. Check what the repository already proves: vendored source, generated types, a lockfile entry, or an existing call that works. Output: the local evidence. Working code in the repo outranks prose.
3. Open the primary source for that exact version, in this order: the pinned version's own documentation, its release notes or changelog, the upstream source at the version tag, the standard or specification, then an issue or discussion from a maintainer. Output: the source you chose and why the higher ones failed.
4. Read only the section that answers the question. Do not read the whole site. Output: the passage, the URL or path, the version and the access date.
5. Answer with the citation next to the claim it supports. State what the source does not cover, and whether the answer differs in another version. Output: the answer and its limits.
6. When a behaviour can be settled by running one small example, run it and cite the result as evidence. A run outranks a paragraph.
7. Record the answer on the second ask in `knowledge/flows/` with [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md), so the next session costs one page read instead of one search.

## Rules

- Never cite a page you did not open. A search result is a lead, not a source.
- Documentation for `latest` is unversioned. Say so, or pin the version before you answer.
- A deprecation notice is part of the answer, even when the old call still works.
- Do not extend an answer past its source. "The source does not say" is a correct answer, and it is cheaper than a wrong one.
- Prefer one authoritative page over four agreeing blogs.
- Do not paste long excerpts. Cite, paraphrase, quote the one line that decides the question.

## Output

```text
Question:
Version:
Source:       <url or path> | <version> | accessed <YYYY-MM-DD>
Answer:
Evidence:     <quote, line or run result>
Not covered:  <what the source leaves open>
Recorded at:  <knowledge page> | not yet, first ask
```

## Related

- [exploring-codebase](../exploring-codebase/SKILL.md) answers the same question when the repo itself holds the evidence.
- [reading-history](../reading-history/SKILL.md) answers why a dependency or a call was chosen.
- [ingesting-documents](../ingesting-documents/SKILL.md) extracts a specification supplied as a file.
- [verifying-claims](../verifying-claims/SKILL.md) checks citations in a document that quotes these sources.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) stores a repeated answer as a flow page.
