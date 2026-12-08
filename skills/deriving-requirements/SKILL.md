---
name: deriving-requirements
description: Derives reviewable candidate requirements from source evidence and tracks gaps and conflicts. Use when documents or stakeholder inputs must become traceable requirements for a project.
---

# Deriving requirements

1. Define the scope and decision owner. Read the source index and extraction warnings from [ingesting-documents](../ingesting-documents/SKILL.md), or record equivalent source evidence.
2. Extract each relevant obligation or constraint. Give each candidate a stable ID, an atomic and verifiable statement, type, status, source location and supporting passage. Preserve actor, conditions, units and qualifiers.
3. Distinguish explicit source statements from inferred proposals. Mark assumptions, missing evidence, ambiguity and conflicts as open questions; never present an inference as a source mandate.
4. Check each candidate against the original source. Check the relevant source sections for omissions, and report any unexamined sections or extraction gaps. Link duplicate or conflicting requirements without silently merging them.
5. Send the candidates, open questions and traceability links for review. Only the authorized decision owner approves them. Record the approval and source version; recheck affected requirements when a source changes.
6. Save approved requirements in the project's existing system. Preserve source access controls. Pass the approved scope and unresolved questions to architecture or planning.

Use the repository's requirements format. For requirements and traceability, follow ISO/IEC/IEEE 29148:2018; record the source and artifact links even when the project uses another format.

## Related

- [ingesting-documents](../ingesting-documents/SKILL.md) records source content, anchors and extraction limits.
- [verifying-claims](../verifying-claims/SKILL.md) checks supporting claims against original sources.
- [designing-architecture](../designing-architecture/SKILL.md) uses approved requirements to evaluate design options.
- [planning-work](../planning-work/SKILL.md) turns approved work into slices.
