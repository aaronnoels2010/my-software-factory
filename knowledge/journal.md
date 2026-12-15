# Journal

Append one line per fact. The curator folds lines into pages.

Format: `YYYY-MM-DD | module | fact in one sentence | path:line`
2026-12-07 | workspace | Ten repo questions answered from knowledge/ cost 2863 tok total, 286 avg; the same answers from source files cost 8283 tok over 8 questions, and 2 had no source file at all. | knowledge/MAP.md:1
2026-12-07 | harness-linking | Codex reads AGENTS.md, not skill folders, so linking changes nothing for Codex. | skills/README.md:1
2026-12-07 | orchestrating-factory | Docs, changelog, audit and bug jobs now reach evidence: docs-impact line, changelog derived from history with a SemVer rule, audit triage with accepted risks and re-audit. | skills/orchestrating-factory/SKILL.md:71
2026-12-08 | skill-library | Six skills added - triaging-requests, diagnosing-failures, reading-history, researching-sources, verifying-ui, landing-changes - for 24 total. | AGENTS.md:10
2026-12-08 | skill-library | A cold run that could read only SKILL.md invented its chain; the router needs its route table, so a fallback rule now covers an unreadable table. | skills/triaging-requests/SKILL.md:21
2026-12-08 | validator | check-skills.mjs now fails when AGENTS.md and the skill folders disagree, in both directions. | scripts/check-skills.mjs:67
2026-12-08 | harness-linking | `copilot skill list` finds the factory skills through ~/.agents/skills and OpenCode finds them through ~/.claude/skills, so neither needs a second copy. | AGENTS.md:73
2026-12-08 | validator | The link check now scans every markdown file under a skill folder, not only SKILL.md. | scripts/check-skills.mjs:62
2026-12-08 | triaging-requests | A request with no table row (CI setup) composed implementing-changes -> verifying-changes, rejected the nearest five-step row and named the missing skill as a gap. | skills/triaging-requests/SKILL.md:21
2026-12-08 | triaging-requests | The six job types name an evidence shape, not a domain, so a new domain maps to an existing type by evidence instead of blocking. | skills/triaging-requests/SKILL.md:38
2026-12-08 | authoring-skills | The gate for a new skill moved from repetition to proof: a gap whose check passed is a case, beside the repeated wall. | skills/authoring-skills/SKILL.md:8
2026-12-08 | authoring-skills | A blocking gap is written as a candidate in runs/<id>/skills/, used, proven, then promoted; a candidate is never linked or indexed. | skills/authoring-skills/SKILL.md:45
2026-12-08 | gaps | The ledger lives in knowledge/gaps.md, one row per capability, and ends at skill written or rejected. | knowledge/gaps.md:1
2026-12-08 | orchestrating-factory | The rule "never commit runs/" contradicted the evidence gate and the first commit, which already held one run; a finished run record is now committed with its change. | skills/orchestrating-factory/SKILL.md:28
2026-12-08 | harness-linking | A clean clone plus link-skills.sh on an empty HOME yields 24 skills and 48 links, and the validator passes; the clone is the only install step. | AGENTS.md:86
2026-12-08 | harness-linking | `copilot skill add <dir>` registers a skill folder with no symlink, which is the Windows path. | AGENTS.md:103
2026-12-09 | knowledge-mcp | The read-only MCP server answers map and search over knowledge, skills and runs; check mode passes with 2 tools and 24 skills. | scripts/knowledge-mcp.mjs:1
2026-12-09 | knowledge-mcp | The first map run found four stale Basis pairs across harness-linking, skill-library and validator. | knowledge/modules/skill-library.md:25
2026-12-09 | harness-linking | OpenCode V2 connects the server from opencode.jsonc under mcp.servers with protocol legacy. | opencode.jsonc:1
2026-12-09 | knowledge | Four stale Basis pairs were corrected after reading link-skills.sh, check-skills.mjs, skills/README.md and AGENTS.md. | knowledge/modules/validator.md:24
2026-12-09 | knowledge | skill-library said nothing checked AGENTS.md; check-skills.mjs:84 checks both directions, so the page now names that guard. | knowledge/modules/skill-library.md:20
2026-12-09 | knowledge-mcp | The server is installed for every OpenCode project from ~/.config/opencode/opencode.json and starts in each project folder. | AGENTS.md:144
2026-12-09 | skill-library | installing-knowledge-mcp was added and linked into both harness folders; it covers install, use, verify and failures. | skills/installing-knowledge-mcp/SKILL.md:1
2026-12-09 | repo-map | A pattern scanner plus three search tiers maps a 10k-file repo from one config file; a zero-row facet, an untracked source and a hash mismatch are the three signals that keep it honest. | scripts/repo-map-scan.mjs:1
2026-12-10 | skill-library | AGENTS.md now has a Start here section: every request with no named skill enters through triaging-requests, and unattended-run rules sit beside it. | AGENTS.md:6
2026-12-10 | knowledge | Curation pass: 0 stale Basis entries and 35 fresh pairs; G-1 proven by green CI run 48560965299; Q-1 to Q-3 closed for factory runs by the D2 injection rule and Q-4 answered yes from the link script loop. | knowledge/gaps.md:10
2026-12-10 | harness-linking | End-user installer built with install, idempotent re-run, and uninstall fixtures; canonical copy per user replaces clone-path assumptions for installed users. | scripts/install.mjs:1
2026-12-11 | knowledge-mcp | On a CRLF checkout (Windows, core.autocrlf) the server dropped the last frontmatter key of every skill and hashed raw CRLF bytes against git's LF hashes; it now parses past the CR and accepts the raw or the LF hash. | scripts/knowledge-mcp.mjs:152
2026-12-11 | repo-map | The scanner now writes the LF-form hash, so a CRLF and an LF checkout produce identical Basis pairs; verify still accepts a hash made from raw CRLF bytes. | scripts/repo-map-scan.mjs:307
2026-12-14 | tracing | scripts/agents.mjs now generates the tier agents for Copilot, Claude Code and OpenCode from one neutral source plus tiers.json. Copilot was proven live: the CLI log shows session.model_change source agent with gpt-6-luna for T1 and gpt-6.2-sol for T3. Claude Code and OpenCode formats follow their docs and were not run (binaries absent); OpenCode uses the V2 permissions format. | scripts/agents.mjs:1
2026-12-14 | tracing | Subagent end-to-end passed with zero retries using only the Copilot harness (task tool, no runner, no CLI): factory-t2 wrote on gpt-6.1-terra, factory-t3 reviewed on gpt-6.2-sol (ship). The session events.jsonl subagent.started events prove the model per agent, so the generated model: field is honored by subagents. | runs/20261214-subagent-e2e/REPORT.md:1
2026-12-15 | report-contract | Every reply now ends with one result envelope: scripts/report-schema.json holds the ten fields, values and done/blocked rules, and scripts/check-report.mjs validates an envelope from a file or stdin (--check self-tests, including template drift). | scripts/check-report.mjs:1
2026-12-15 | portable-work-environment | One installer now fills ~/.agents/skills plus every detected harness folder, writes a managed instruction block into harness instruction files, registers the factory-knowledge MCP server by CLI or config file, and removes all of it on uninstall; memory and context stores live under ~/.factory and keep long output out of context; four general-work skills joined the catalogue. | scripts/install.mjs:1
2026-12-15 | portable-work-environment | The installer accepts --skills-dir for any harness without a registry row, the managed block names the result envelope contract, and triaging-requests now requires memory recall, context storage for long output and remembering durable facts. | scripts/install.mjs:1
2026-12-15 | workspace-store | Doctor checks installed copy, harness folders, instruction blocks, MCP configs, stale knowledge hashes and store writability; memory adds update, forget, digest, export and import; context adds run and prune. | scripts/doctor.mjs:1
