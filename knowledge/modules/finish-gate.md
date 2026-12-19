# finish-gate

Purpose: when an agent ends a turn in which files changed, sends it back one
time if the result block is missing or wrong or if a knowledge page went stale,
and adopts a repository that is not adopted yet. At session start it sets up the
repository. Why: `knowledge/decisions/0007-finish-gate.md` and
`knowledge/decisions/0008-setup-at-session-start.md`.

Entry points:

- `scripts/finish-gate.mjs:1` exports `startTurn`, `endTurn` and `readInput`.
  The hooks call `--start HARNESS` and `--end HARNESS` with the hook JSON on
  stdin; `--check` runs the fixtures. It prints `{}` or
  `{"decision":"block","reason":"..."}` and always exits 0.
- `scripts/finish-gate-opencode.mjs:1` is the OpenCode plugin. Its `context`
  hook runs `--start` before the first model request and puts the setup message
  in front of the messages. It calls `--end` from `experimental.idle` and sends
  the reason with `session.synthetic`.
- `scripts/install.mjs:1` registers it in `registerGate`: Claude Code and Codex
  `SessionStart` and `Stop`, the file
  `~/.copilot/hooks/factory-finish-gate.json` (`sessionStart`, `agentStop`),
  the file `~/.config/opencode/plugins/factory-finish-gate.js` and Antigravity's
  `~/.gemini/config/hooks.json` (`SessionStart`, `Stop`, reading `transcript_full.jsonl` when truncated).

Invariants:

- `--start` first runs `setUp`: it adopts a repository without
  `knowledge/adoption.md`, or calls `refreshInstructions` in an adopted one. It
  prints the message for the agent in the field of each harness
  (`startAnswer`). The setup runs before the first snapshot, so its files are
  not a change. `keptOut` excludes the temporary folders, the home folder,
  `factory.adopt false` and the factory itself; `FACTORY_GATE_TEST_ROOT=<dir>`
  lifts the temp rule only for repositories inside that folder (fixtures and
  live tests). A compact start changes no file. A setup error becomes the
  message, so the agent tells the user.
- The state is one small file per session and repository in `~/.factory/gate/`:
  the commit, a hash of the changed files and the stale pages. It holds no text
  of the reply. Files older than 30 days are removed at a session start.
- No state yet: save it and let the agent finish. The same change never causes
  a second nudge, because the state is saved after each look.
- `stop_hook_active` always lets the agent finish.
- For a harness in `LATE_SIMPLIFY` (OpenCode, which has no guard hook to stop
  a commit) the end of a judged turn also reads the commits since the last
  look (`lateSimplify`, at most 100). It skips merges, deleted files, commits
  with a commit time before the last look (a pull or a branch switch), rebased
  or amended copies of a patch it saw (`--cherry-pick --right-only`) and
  commits it asked about before in this repository, also from another session
  (`~/.factory/simplify-nudge/<root hash>.asked.json`, last 500). It keeps the
  commits with a file that `isCode` from `scripts/simplify-nudge.mjs` accepts,
  and a commit that the turn also pushed counts. An error in this step adds no
  item and keeps the other checks. The nudge then
  asks for a `simplifying-code` pass on those commits and a follow-up commit.
  `readInput` adds `harness` to the input. `FACTORY_SIMPLIFY_NUDGE=off`
  switches this item off. Why: `knowledge/decisions/0009-simplify-nudge-before-commit.md`.
- A turn that waits for a subagent or another task that wakes the agent is not
  judged, and the change still counts later. A background shell does not count
  as waiting, because a dev server would keep the gate silent.
- A start after compaction keeps the state, because compaction can happen in
  the middle of a turn.
- Files that git ignores and the state of other tools (`TOOL_STATE`) are not a
  change.
- Adoption needs a change in the files, or a commit that is newer than the last
  look and that no remote branch has. So a pull or a switch to an old branch
  adopts nothing. The temporary folders, the home folder and a
  repository with `git config factory.adopt false` are never adopted.
- A damaged state file counts as no state.
- Every error ends with exit 0 and no nudge; the reason goes to stderr.
- `FACTORY_FINISH_GATE=off` switches the gate off.

Guard: `node scripts/finish-gate.mjs --check` covers change detection, the
result block, stale pages, one nudge, adoption, the input of each harness, the
OpenCode plugin with a stand-in, and the command line. `install.mjs --check` and
`doctor.mjs --check` cover the registration.

Gotchas:

- The fields of the result block are in the nudge itself. In live runs two
  agents could not read the reference file outside their project.
- Copilot does not send the reply. `lastReply` reads it from the event log in
  `transcriptPath`.
- Copilot loads hooks of a repository (`.github/hooks/`) only when it trusts the
  folder, which matters for a test there.
- `experimental.idle` is not on the OpenCode plugin page. It was found in
  version 2.5.1 and proved there with a live run. When it disappears, the gate
  is silent in OpenCode.
- To test the gate by hand, set `FACTORY_HOME` to a scratch folder, so that the
  test leaves no state in the real one.

Basis: scripts/finish-gate.mjs@580ef459afe9, scripts/finish-gate-opencode.mjs@d750ea7a7bb5, scripts/install.mjs@b27464e03e75, scripts/doctor.mjs@407bc356fc2c, scripts/adopt-repo.mjs@e88915b1f574, scripts/check-report.mjs@8e6866e89852
