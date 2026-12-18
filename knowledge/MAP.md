# Map

What this repo is: a portable work environment and harness-neutral skill library for any AI harness, one skill per job, with persistent memory, a context store, a todo store, a goal store, an append-only evidence ledger, a rebuildable context index and a knowledge MCP server.

| Module | Owns | Entry point | Page |
| --- | --- | --- | --- |
| skill-library | `skills/*/SKILL.md`, the contract | `skills/README.md:1` | modules/skill-library.md |
| harness-linking | symlinks, installer and health check for each harness | `scripts/link-skills.sh:1` | modules/harness-linking.md |
| validator | the rules a skill must pass | `scripts/check-skills.mjs:1` | modules/validator.md |
| knowledge-mcp | the MCP server: map, search, status, memory, context, todo, goal, evidence and context-index tools | `scripts/knowledge-mcp.mjs:1` | modules/knowledge-mcp.md |
| workspace-store | persistent memory, context, todo, goal and evidence stores, with CLI fallbacks | `scripts/workspace-store.mjs:1` | modules/workspace-store.md |
| evidence-ledger | append-only outcome evidence capture, rollups and non-mutating route advice | `scripts/evidence.mjs:1` | modules/evidence.md |
| context-index | rebuildable SQLite/FTS5 context index, citations, context packs and impact queries | `scripts/context-index.mjs:1` | modules/context-index.md |
| repo-map | the scanner, the config and the facet pages | `scripts/repo-map-scan.mjs:1` | modules/repo-map.md |
| tier-agents | T1/T2/T3 model IDs and the generated agent files | `scripts/agents.mjs:1` | `scripts/tiers.json` (no page yet) |
| report-contract | the result envelope, its schema and checker | `scripts/check-report.mjs:1` | modules/report-contract.md |
| evals | routing and skill quality benchmark cases, static and live | `evals/README.md:1` | `evals/` (no page yet) |
| outcome-eval | runnable outcome suites, JSONL results and artifact verification | `scripts/skill-eval.mjs:1` | `docs/OUTCOMES.md` |
| improvement-engine | isolated improvement candidates, outcome comparison and canonical integrity | `scripts/improve-factory.mjs:1` | `skills/improving-factory/SKILL.md` |
| status | the compact dashboard of goals, todos, stores, evidence, context index, knowledge and install health | `scripts/status.mjs:1` | modules/status.md |
| harness-smoke | the live harness conformance smoke and its report | `scripts/harness-smoke.mjs:1` | modules/harness-smoke.md |
| handoff | session handoff composed from stores, git and adoption | `scripts/handoff.mjs:1` | modules/handoff.md |
| adopt-repo | one-command repository adoption, knowledge scaffold and git guard hooks | `scripts/adopt-repo.mjs:1` | modules/adopt-repo.md |
| guard | level, protected-path and secret enforcement for commands, writes, harness hooks and git hooks; the simplify nudge before a commit | `scripts/guard.mjs:1` | modules/guard.md |
| finish-gate | one nudge at the end of a turn for the result block and stale pages, and adoption | `scripts/finish-gate.mjs:1` | modules/finish-gate.md |
| run-record | unattended run record created, updated and checked | `scripts/run-record.mjs:1` | modules/run-record.md |

## Flows

None yet. A flow page is written on the second ask of the same question. See `questions.md`.

## Decisions

| Id | Decision | Status |
| --- | --- | --- |
| 0001 | Harness-neutral Markdown skills, delivered by symlink | accepted |
| 0002 | Documents use an existing standard and version, never an invented structure | accepted |
| 0003 | Workspace memory is Markdown in `knowledge/`, edges computed not stored | accepted |
| 0004 | Every request is routed through one table before work starts | accepted |
| 0005 | The harness runs the loop; the runner, gate and trace scripts are removed | accepted |
| 0006 | Portable work environment: one installer for every harness, persistent memory and context stores, general work skills | accepted |
| 0007 | A finish gate nudges one time and adopts repositories | accepted |
| 0008 | Set up each repository at session start; orchestrating-factory is the door | accepted |
| 0009 | A simplify nudge before each commit of code, through the guard hook | accepted |

## Not here

No build system. The Node scripts carry their own `--check` fixtures and
`evals/` holds routing benchmark cases; nothing runs in production, and the
skills are instructions.
