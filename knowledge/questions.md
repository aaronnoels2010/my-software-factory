# Questions

Format: `Q-n | question | asked in | answerable by | status`

Q-1 | Does the Claude Code skill loader follow a symlinked skill folder, including a nested references/ directory? | 2026-12-07 setup | a Claude Code session that lists skills | closed 2026-12-10 for factory runs: the runner injects skill text and never trusts harness discovery (D2, runs/20261210-runner-mvp/DESIGN.md); native loader behavior still untested
Q-2 | Does senpi load nested files under ~/.agents/skills/<name>/references/ the same way it loads SKILL.md? | 2026-12-07 | a session where the model is asked to open a reference | closed 2026-12-10 for factory runs by the same injection rule (D2); native loader behavior still untested
Q-3 | Does Codex read AGENTS.md at the repo root automatically, without a per-repo instruction? | 2026-12-07 | one Codex session in this repo | closed 2026-12-10 for factory runs by the same injection rule (D2); native loader behavior still untested
Q-4 | Does renaming a skill leave a stale symlink in a harness folder? | 2026-12-07 | scripts/link-skills.sh gotchas, unconfirmed in practice | answered 2026-12-10: yes. The script iterates current skill folders only and never prunes a removed name; --unlink visits current folders too (scripts/link-skills.sh:37). Remove a stale link by hand.
