# 0001. Harness-neutral Markdown skills, delivered by symlink

- Status: accepted
- Date: 2026-12-07
- Deciders: user, agent

## Context and Problem Statement

Three harnesses are in use: Claude Code, omo/senpi and Codex. Each reads skills from a different place, and Codex reads no skill folder at all. A skill that lives only in one harness folder is invisible in the other two, and a copy in each folder drifts.

## Considered Options

1. One folder per harness, copies.
2. One repo, symlinked into each harness folder.
3. A generator that writes each harness its own file format.

## Decision Outcome

Chosen option: "One repo, symlinked", because a symlink carries one edit to every harness at once and needs no build step. Codex reads `AGENTS.md`, which the same repo holds.

### Consequences

- Good: one source, no drift, no build.
- Bad: a symlink breaks if the repo moves. Fallback: re-run `scripts/link-skills.sh`.

## Pros and Cons of the Options

### Copies per harness

- Good: no path coupling.
- Bad: every edit must be repeated, and the copies diverge.

### Symlinks

- Good: single source, immediate propagation.
- Bad: needs each harness to follow symlinks, which is true for Claude Code and senpi but untested for others.

### Generator

- Good: can emit native formats.
- Bad: a build step and a second source of truth.
