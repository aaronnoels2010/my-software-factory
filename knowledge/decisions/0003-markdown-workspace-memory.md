# 0003. Workspace memory is Markdown in knowledge/, edges computed not stored

- Status: accepted
- Date: 2026-12-07
- Deciders: user, agent

## Context and Problem Statement

Agents re-derive the same facts each session: where behavior lives, why a choice was made, what is still unknown. Each re-derivation costs file reads that a page could have answered.

## Considered Options

1. A session index only (context-mode `ctx_index`).
2. A vector database over the repo.
3. Markdown pages in the repo, with hashes for staleness and no stored edge list.

## Decision Outcome

Chosen option: "Markdown pages in the repo", because it is readable by every harness, reviewable in a diff, and it survives the machine.

Edges are computed live, never stored: a stored caller list is stale after the next merge. The base stores reasons, invariants and entry points only.

### Consequences

- Good: one page load replaces several file reads; decisions survive the session.
- Bad: pages rot. `Basis:` hashes catch it, and a curator folds an append-only journal after each run.
