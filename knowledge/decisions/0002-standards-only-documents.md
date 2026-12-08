# 0002. Documents use an existing standard and version

- Status: accepted
- Date: 2026-12-07
- Deciders: user

## Context and Problem Statement

An agent invents document structure when none is given, and the result is unreadable to a reviewer and different on every run. The user asked that the factory use only proven, enterprise standards.

## Considered Options

1. Let each skill choose a structure.
2. Fix a standard per document type, with a pinned version.

## Decision Outcome

Chosen option: "Fix a standard per document type", listed in `skills/writing-docs/SKILL.md`: MADR 4.0.0, Standard Readme, Google design doc, Google SRE playbook, Keep a Changelog 1.1.0, SemVer 2.0.0, OpenAPI 3.1.0, Diátaxis.

### Consequences

- Good: a reviewer knows the shape before reading; a missing section is visible.
- Bad: versions age. When a standard moves, its version moves with it, in one table.
