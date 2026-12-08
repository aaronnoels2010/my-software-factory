---
name: writing-docs
description: Writes or updates a repository document from the code itself, using the established standard for that document type and no invented structure. Use when a change needs a README, decision record, design note, runbook or changelog entry, or when the user asks for documentation.
---

# Writing docs

Write from the code. Never from memory of the code.

Track this checklist:

```text
- [ ] 1. Document type named, standard chosen from the table
- [ ] 2. Facts read from source, each with path:line
- [ ] 3. Only mandatory sections filled
- [ ] 4. Every command and example run
- [ ] 5. Links and headings resolve
```

1. Name the document type, then take its standard from the table below. Do not invent a structure when a standard already covers the job.
2. Read the source for every claim: signatures, config keys, commands, ports. Text that disagrees with the code is a defect.
3. Fill the mandatory sections only. A section with nothing true to say is deleted, not padded.
4. Run every command and example you write. A command that was not run does not go in.
5. Check that relative links and anchors resolve.

If a document has no standard, say so and give the section list to the user before you write. That decision is theirs.

No time-sensitive words ("currently", "new", "soon"). No date without a version.

## Which standard

| Document | Standard | Mandatory sections |
| --- | --- | --- |
| Decision record | MADR 4.0.0, `docs/decisions/nnnn-title.md` | Status, Context and Problem, Considered Options, Decision Outcome, Consequences |
| README | Standard Readme | Title, Short Description, Table of Contents, Install, Usage, License |
| Design note / RFC | Google design doc | Context, Goals, Non-goals, Design, Alternatives, Risks, Open questions |
| Runbook | Google SRE playbook | Service, Alerts with thresholds, First response, Diagnose, Mitigate, Escalate, Rollback |
| Changelog | Keep a Changelog 1.1.0 + SemVer 2.0.0 | Unreleased, then a version per release with Added/Changed/Fixed/Security |
| API reference | OpenAPI 3.1.0 | Generated from the spec, not hand-written |

A tutorial, how-to, reference and explanation are four different documents (Diátaxis). Do not mix them in one file.

Start from the skeleton in [templates](references/templates.md).

## Changelog from history

A changelog is derived from history, never remembered.

1. Fix the range: `<last-tag>..HEAD`, or the range the brief names.
2. Read the commits once: `git log --format='%h %s' <range>`.
3. Map each user-visible commit to a Keep a Changelog heading: `feat` -> Added, `fix` -> Fixed, a CVE or `security` -> Security, any other visible change -> Changed. Leave out internal work (`chore`, `test`, `ci`, `docs`).
4. Write the entry in the user's terms and put its commit id in parentheses. An entry with no commit is not written.
5. Set the version by SemVer 2.0.0: a breaking change (`!` or `BREAKING CHANGE`) bumps MAJOR, Added or Changed bumps MINOR, Fixed or Security alone bumps PATCH. State the bump reason in one line.
6. With no version control, derive from `runs/*/RUN.md` and cite the run id. Say in the report that history was not readable.

The evidence for the changelog job type is one mapping: every entry to a commit or a run id.

## Output

```text
Document:   <path>
Standard:   <name and version>
Sections:   <kept / dropped and why>
Verified:   <commands and links run>
Untrue:     <claims you could not confirm, or "none">
```

## Related

- [implementing-changes](../implementing-changes/SKILL.md) produces the change a decision record explains.
- [orchestrating-factory](../orchestrating-factory/SKILL.md) calls the write station for a docs job and the derive station for a release.
