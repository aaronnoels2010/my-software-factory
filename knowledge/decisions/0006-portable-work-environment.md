# 0006. One portable work environment with registry-driven harness installs

- Status: accepted
- Date: 2026-12-15
- Deciders: user, agent

## Context and Problem Statement

The user wants the factory installed inside any AI harness on any computer, with
the same output quality, persistent memory across agents and sessions, token
context reduction, and skills for general and specialised work. Today the
installer covers three harnesses, memory stops at repo Markdown, and long output
has no portable store.

## Considered Options

1. One canonical tree, one MCP server and a table-driven installer.
2. Separate installers and servers per harness.
3. A hosted memory and context service.

## Decision Outcome

Chosen option: "One canonical tree, one MCP server and a table-driven
installer", because a single store and skill library keeps behaviour identical
across harnesses, and table rows absorb vendor differences without forks.

### Consequences

- Good: memory and context tools work with or without MCP (CLI fallback).
- Good: adding a harness is one registry row plus a fixture.
- Good: reinstall replaces code but keeps `~/.factory/memory` and `~/.factory/context`.
- Bad: vendor config formats can change and need fixture updates.
- Bad: instruction-level guarantees are weaker than harness hooks on vendors
  that do not expose hooks.
- Revisit: add sync or retention limits only when a real need appears.

## Pros and Cons of the Options

### One canonical tree, one MCP server and a table-driven installer

- Good: no duplicated skills; one check suite; portable fallback CLIs.
- Bad: the MCP server grows beyond read-only knowledge lookup.

### Separate installers and servers per harness

- Good: each adapter can use native features fully.
- Bad: duplicated logic and drift; more than one place to fix a rule.

### Hosted memory and context service

- Good: cross-computer sync out of the box.
- Bad: accounts, secrets, network failures and privacy cost for a local tool.
