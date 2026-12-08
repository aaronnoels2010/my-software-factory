---
name: verifying-claims
description: Checks every factual claim in a document against its cited source and reports which claims resolve, which fail, and which stay unverified. Use when a deliverable is prose with no runnable test, when a claim cites a source or a URL, or when a document must be proved before it ships.
---

# Verifying claims

A document has no test suite. Its evidence is the source behind each sentence.

Track this checklist:

```text
- [ ] 1. Claims extracted, one per line
- [ ] 2. Each claim names its source and anchor
- [ ] 3. Each anchor opened and the claim found in it
- [ ] 4. Numbers, dates and names match the source exactly
- [ ] 5. Placeholders left as placeholders
- [ ] 6. Unverifiable claims marked, not filled
```

1. Extract every assertion of fact: a requirement, a number, a date, a name, a price, a quote, a brand value. An opinion or a proposal of our own is not a claim; label it as such and leave it out.
2. Write the source as `path#anchor` for a local file, or the full URL plus the date you fetched it. A claim with no source is a failure already.
3. Open the anchor and find the claim in it. A citation whose anchor does not exist is worse than no citation: it looks like evidence.
4. Match numbers, dates and identifiers character by character, including the source's format. `04/12/2026` and `12/04/2026` are different claims.
5. A placeholder such as `TO COMPLETE` marks content that belongs to a person. Filling it with plausible text is a failed check, not a finished document.
6. When a claim cannot be checked here, write `unverified` with the reason. Never infer a value and present it as sourced.

A quote may drop leading and trailing whitespace. Nothing else relaxes.

A live source beats a snapshot. When only a snapshot can be read, cite its URL and date, and say the live value was not readable.

Traceability links, requirement to artifact, follow ISO/IEC/IEEE 29148:2018.

## Output

```text
Claims:      <n> checked
Resolved:    <n>
Failed:      <claim -> source -> why>
Unverified:  <claim -> reason>
Placeholders: <n> intact, <n> filled (a filled one is a failure)
Verdict:     pass | fail
```

## Related

- [verifying-changes](../verifying-changes/SKILL.md) is the same gate for code with a runnable check.
- [writing-docs](../writing-docs/SKILL.md) wrote the document and its citations.
- [auditing-code](../auditing-code/SKILL.md) is the whole-repo pass, not one document.
