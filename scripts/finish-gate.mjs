#!/usr/bin/env node
// Finish gate: when an agent ends a turn in which files changed, send it back
// one time if the result block is missing or wrong, or if a knowledge page went
// stale. It adopts a repository that is not adopted yet. Any error lets the
// agent finish. FACTORY_FINISH_GATE=off switches it off.
// Usage (hook JSON on stdin):
//   node scripts/finish-gate.mjs --start claude|codex|copilot|opencode|antigravity
//   node scripts/finish-gate.mjs --end claude|codex|copilot|opencode|antigravity
//   node scripts/finish-gate.mjs --check
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { factoryHome } from "./workspace-store.mjs";

const STATE_DAYS = 30;
// In the nudge itself, because an agent may not read outside its project.
const BLOCK = `Outcome: done | blocked | candidate | answered
Chain: <the factory skills that name this kind of work, never none, such as implementing-changes -> verifying-changes>
Tiers used: <T1, T2 or T3 for the size of the work, never none; retries>
Evidence: <command> -> exit 0 <then what it printed; without "-> exit 0" the outcome is not done>
Changed: <paths>
Docs impact: <paths, or none and why>
Assumed: <decisions, or none>
Blocked: <what would unblock it, or none>
Not verified: <what did not run, or none>
Learned: <fact for the next session, or none>`;
// Work that wakes the agent up again. A background shell is not in the list,
// because a dev server would keep the gate silent for the whole session.
const WAITS = new Set(["subagent", "workflow", "teammate", "cloud session", "MCP task"]);
// Harnesses with no guard hook to stop a commit before it lands: the gate asks
// for the simplify pass after the commit instead.
const LATE_SIMPLIFY = new Set(["opencode"]);
// Evals and agents make throwaway repositories here.
const NEVER_ADOPT = [os.tmpdir(), "/tmp"];
// Other tools write these while the agent only answers a question.
const TOOL_STATE = /(^|\/)(\.omc|\.omo|\.remember|\.DS_Store)(\/|$)/;

function git(cwd, args) {
  const run = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 5000, maxBuffer: 64 * 1024 * 1024 });
  return run.status === 0 ? run.stdout : null;
}

const real = (file) => {
  try { return fs.realpathSync(file); } catch { return path.resolve(file); }
};

// The commit, and a hash of every file that differs from it.
function snapshot(root) {
  const status = git(root, ["status", "--porcelain", "-z", "--untracked-files=all"]);
  if (status === null) throw new Error("git status failed");
  const hash = crypto.createHash("sha1");
  for (const entry of status.split("\0")) {
    const name = entry.slice(3);
    if (!name || TOOL_STATE.test(name)) continue;
    const stat = fs.statSync(path.join(root, name), { throwIfNoEntry: false });
    hash.update(`${entry}:${stat?.size}:${stat?.mtimeMs}\0`);
  }
  return { head: git(root, ["rev-parse", "HEAD"])?.trim() ?? "", work: hash.digest("hex") };
}

async function stalePages(root) {
  const { scanKnowledge } = await import("./doctor.mjs");
  return scanKnowledge(root).staleRefs;
}

function stateFile(session, root, env) {
  const id = crypto.createHash("sha1").update(`${session}\0${root}`).digest("hex").slice(0, 16);
  return path.join(factoryHome(env), "gate", `${id}.json`);
}

function load(file) {
  try { return { ...JSON.parse(fs.readFileSync(file, "utf8")), savedAt: fs.statSync(file).mtimeMs }; } catch { return null; }
}

function save(file, now, stale) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ ...now, stale }));
}

function locate({ session, cwd }, env) {
  const root = session && cwd ? git(cwd, ["rev-parse", "--show-toplevel"])?.trim() : "";
  return root ? { root, file: stateFile(session, root, env) } : null;
}

// Adopt the repository, or bring its instructions up to date. Returns what the
// agent must hear, or "".
async function setUp(root, neverAdopt) {
  if (keptOut(root, neverAdopt)) return "";
  if (!fs.existsSync(path.join(root, "knowledge", "adoption.md"))) return adopt(root, "when this session started");
  const { refreshInstructions } = await import("./adopt-repo.mjs");
  const { created, updated } = refreshInstructions(root);
  const changed = [...created, ...updated];
  return changed.length ? `The factory updated the instructions of this repository: ${changed.join(", ")}. ${DOOR}` : "";
}

// The setup runs before the first snapshot, so its files are not a change.
export async function startTurn(input, { env = process.env, neverAdopt = NEVER_ADOPT } = {}) {
  const place = locate(input, env);
  if (!place) return { message: "" };
  // Compaction can happen in the middle of a turn, so it keeps the state and
  // changes no file.
  if (input.source === "compact" && fs.existsSync(place.file)) return { message: "" };
  let message = "";
  try {
    message = await setUp(place.root, neverAdopt);
  } catch (error) {
    message = `The factory could not set up this repository: ${error.message}. Tell the user.`;
  }
  save(place.file, snapshot(place.root), await stalePages(place.root));
  const oldest = Date.now() - STATE_DAYS * 24 * 60 * 60 * 1000;
  const dir = path.dirname(place.file);
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (fs.statSync(file).mtimeMs < oldest) fs.rmSync(file, { force: true });
  }
  return { message };
}

// Never adopt or change: temporary folders, the home folder, a repository that
// says no, and the factory itself.
function keptOut(root, neverAdopt) {
  const inside = (dir) => `${real(root)}/`.startsWith(`${real(dir)}/`);
  if (neverAdopt.some(inside) || real(root) === real(os.homedir())) return true;
  if (fs.existsSync(path.join(root, "skills", "orchestrating-factory", "SKILL.md"))) return true;
  return git(root, ["config", "--type=bool", "factory.adopt"])?.trim() === "false";
}

// Adopt when the agent worked here. A commit that a remote branch already has
// came in with a pull, and one older than the last look with a branch switch.
function mayAdopt(root, before, now, neverAdopt) {
  if (keptOut(root, neverAdopt)) return false;
  if (now.work !== before.work) return true;
  const committed = Number(git(root, ["log", "-1", "--format=%ct"]));
  return committed >= Math.floor(before.savedAt / 1000) && !git(root, ["branch", "-r", "--contains", "HEAD"])?.trim();
}

const ASKED_KEEP = 500;
const MAX_SHOWN = 10;

// The commits of this turn that hold code, with those files, or null. A commit
// from a pull or a branch switch is older than the last look, a rebase or an
// amend keeps its patch, and each commit gets one ask per repository, also
// across sessions.
async function lateSimplify(root, before, now, env) {
  const { isCode, nudgeOff, shown, stateFile, writeAtomic } = await import("./simplify-nudge.mjs");
  if (nudgeOff(env) || !now.head || now.head === before.head) return "";
  const range = /^[0-9a-f]{40,64}$/.test(before.head) ? ["--cherry-pick", "--right-only", `${before.head}...${now.head}`] : [now.head];
  const log = git(root, ["-c", "core.quotePath=false", "log", "--no-merges", "--max-count=100", "--diff-filter=d", "--name-only", "--format=%x00%H %ct", ...range]);
  const asked = stateFile(root, env, ".asked.json");
  let known = [];
  try { known = JSON.parse(fs.readFileSync(asked, "utf8")); } catch { /* nothing asked in this repository yet */ }
  const since = Math.floor(before.savedAt / 1000);
  const commits = [];
  const files = new Set();
  for (const entry of (log ?? "").split("\0").filter(Boolean)) {
    const [line, ...names] = entry.split("\n").filter(Boolean);
    const [sha, time] = line.split(" ");
    const code = names.filter(isCode);
    if (Number(time) < since || !code.length || known.includes(sha)) continue;
    commits.push(sha);
    for (const name of code) files.add(name);
  }
  if (!commits.length) return "";
  writeAtomic(asked, JSON.stringify([...known, ...commits].slice(-ASKED_KEEP)));
  const short = commits.slice(0, MAX_SHOWN).map((sha) => sha.slice(0, 7));
  const more = commits.length > MAX_SHOWN ? ` and ${commits.length - MAX_SHOWN} more` : "";
  return `Simplify nudge: commit ${short.join(", ")}${more} of this turn added code with no simplify pass: ${[...files].slice(0, 8).map(shown).join(", ")}. Make one pass with the simplifying-code skill on these commits (\`git show ${short.join(" ")}\`), run the verify command, and commit the fixes as a follow-up commit. When you already made this pass before the commit, say so in the reply.`;
}

const DOOR = "Every request in this repository starts with the orchestrating-factory skill, as AGENTS.md says.";

async function adopt(root, reason) {
  const { adoptRepo } = await import("./adopt-repo.mjs");
  const { created, updated, verify } = adoptRepo({ project: root });
  return [
    `The factory adopted this repository ${reason}. Created or updated: ${[...created, ...updated].join(", ")}.`,
    DOOR,
    `Tell the user about it, and that git config factory.adopt false keeps a repository out. Check that the Verify line in knowledge/adoption.md is right (now: ${verify}).`,
    created.some((item) => item.includes("pre-push")) && "The git pre-push hook refuses every push at level L1, also one that the user types. The user can set Level: L2 in knowledge/adoption.md, or run the push with FACTORY_LEVEL=L2.",
  ].filter(Boolean).join(" ");
}

// What the agent must still do, or "" when it can finish.
export async function endTurn(input, { env = process.env, neverAdopt = NEVER_ADOPT } = {}) {
  const place = input.waiting ? null : locate(input, env);
  if (!place) return { nudge: "" };
  const { root, file } = place;
  const before = load(file);
  let now = snapshot(root);
  if (before && before.head === now.head && before.work === now.work) return { nudge: "" };
  const items = [];
  const judge = before && !input.again;
  let adopted = fs.existsSync(path.join(root, "knowledge", "adoption.md"));
  if (judge && !adopted && mayAdopt(root, before, now, neverAdopt)) {
    items.push(await adopt(root, "because files changed in it"));
    adopted = true;
    now = snapshot(root);
  }
  if (judge && LATE_SIMPLIFY.has(input.harness)) {
    // An error here must not cost the other checks of the gate.
    const late = await lateSimplify(root, before, now, env).catch(() => "");
    if (late) items.push(late);
  }
  const allStale = await stalePages(root);
  if (judge && adopted) {
    const stale = allStale.filter((line) => !before.stale.includes(line));
    if (stale.length) items.push(`These knowledge pages went stale in this turn: ${stale.slice(0, 8).join("; ")}. Read each page, correct it if the change made it wrong, then refresh its hash (git hash-object FILE, first 12 characters).`);
    const { check } = await import("./check-report.mjs");
    const problems = input.reply ? check(input.reply) : [];
    if (problems.length) items.push(`The result block at the end of the reply is missing or wrong: ${problems.slice(0, 4).join("; ")}. Use all ten fields, one per line, with true values:\n${BLOCK}`);
  }
  save(file, now, allStale);
  return { nudge: items.length ? `Finish gate: files changed in this turn, and this is not complete yet.\n${items.map((item) => `- ${item}`).join("\n")}\nDo this now, then give your final reply again with the result block. The gate does not ask a second time.` : "" };
}

// Scan a JSONL file backwards in 64 KB chunks so large transcripts do not load
// wholly into memory. Stops at the first parsed object where match(entry) returns a defined value.
function findLastJsonl(file, marker, match) {
  if (!file || !fs.existsSync(file)) return undefined;
  const CHUNK = 64 * 1024;
  let fd;
  try {
    fd = fs.openSync(file, "r");
    let pos = fs.fstatSync(fd).size;
    let carry = Buffer.alloc(0);
    while (pos > 0) {
      const size = Math.min(CHUNK, pos);
      pos -= size;
      const buf = Buffer.allocUnsafe(size);
      fs.readSync(fd, buf, 0, size, pos);
      const data = carry.length ? Buffer.concat([buf, carry]) : buf;
      const start = pos > 0 ? data.indexOf(10) : -1;
      if (pos > 0 && start === -1) {
        carry = data;
        continue;
      }
      const slice = start >= 0 ? data.subarray(start + 1) : data;
      carry = start >= 0 ? data.subarray(0, start) : Buffer.alloc(0);
      const lines = slice.toString("utf8").split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        if (!line || !line.includes(marker)) continue;
        let entry;
        try { entry = JSON.parse(line); } catch { continue; }
        const value = match(entry);
        if (value !== undefined) return value;
      }
    }
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return undefined;
}

// Copilot gives the path of its event log, not the reply.
function lastReply(transcript) {
  return findLastJsonl(transcript, '"assistant.message"', (entry) =>
    entry.type === "assistant.message" && entry.data?.content ? entry.data.content : undefined
  ) ?? null;
}

// Antigravity writes compact entries to transcript.jsonl and full content to
// sibling transcript_full.jsonl when truncated_fields includes "content".
function lastAntigravityReply(transcript) {
  const entry = findLastJsonl(transcript, '"PLANNER_RESPONSE"', (item) => {
    if (item.type !== "PLANNER_RESPONSE") return undefined;
    const truncated = Array.isArray(item.truncated_fields) && item.truncated_fields.includes("content");
    if (truncated || (typeof item.content === "string" && item.content)) return { item, truncated };
    return undefined;
  });
  if (!entry) return null;
  if (!entry.truncated) return entry.item.content;
  const fullPath = path.join(path.dirname(transcript), "transcript_full.jsonl");
  return findLastJsonl(fullPath, '"PLANNER_RESPONSE"', (full) =>
    full.step_index === entry.item.step_index && full.type === "PLANNER_RESPONSE" && typeof full.content === "string" && full.content
      ? full.content
      : undefined
  ) ?? null;
}

export function readInput(harness, data) {
  if (harness === "antigravity") {
    const ws = Array.isArray(data.workspacePaths) && typeof data.workspacePaths[0] === "string" && data.workspacePaths[0] ? data.workspacePaths[0] : undefined;
    return {
      harness,
      session: data.conversationId,
      cwd: (typeof data.cwd === "string" && data.cwd) || ws,
      source: data.source,
      reply: lastAntigravityReply(data.transcriptPath),
      again: data.continuationActive === true,
      waiting: false,
    };
  }
  if (harness === "copilot") {
    return { harness, session: data.sessionId, cwd: data.cwd, source: data.source, reply: lastReply(data.transcriptPath), again: data.stop_hook_active === true, waiting: false };
  }
  return {
    harness,
    session: data.session_id,
    cwd: data.cwd,
    source: data.source,
    reply: data.last_assistant_message ?? null,
    again: data.stop_hook_active === true,
    waiting: (data.background_tasks ?? []).some(({ type }) => WAITS.has(type)),
  };
}

const VALID = [
  "Outcome:       done",
  "Chain:         implementing-changes -> verifying-changes",
  "Tiers used:    T2/factory-t2, 0 retries",
  "Evidence:      node check.mjs -> exit 0",
  "Changed:       src/a.js",
  "Docs impact:   none, because the change is internal",
  "Assumed:       none",
  "Blocked:       none",
  "Not verified:  none",
  "Learned:       none",
].join("\n");

async function runCheck() {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "factory-finish-gate-check-"));
  const env = { ...process.env, FACTORY_HOME: path.join(temp, "home"), FACTORY_FINISH_GATE: "" };
  // CI has no global git identity.
  const IDENTITY = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"];
  const git = (project, ...args) => {
    const run = spawnSync("git", [...IDENTITY, ...args], { cwd: project, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`git ${args[0]}: ${run.stderr}`);
    return run.stdout.trim();
  };
  const blob = (text) => crypto.createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex").slice(0, 12);
  const makeRepo = (name, adopted = true) => {
    const project = path.join(temp, name);
    fs.mkdirSync(path.join(project, "src"), { recursive: true });
    fs.writeFileSync(path.join(project, "src", "a.js"), "1\n");
    fs.writeFileSync(path.join(project, "src", "b.js"), "1\n");
    if (adopted) {
      fs.mkdirSync(path.join(project, "knowledge"));
      fs.writeFileSync(path.join(project, "knowledge", "adoption.md"), "Level: L1\n");
      fs.writeFileSync(path.join(project, "knowledge", "a.md"), `Basis: src/a.js@${blob("1\n")}\n`);
      fs.writeFileSync(path.join(project, "knowledge", "b.md"), "Basis: src/b.js@000000000000\n");
    }
    git(project, "init", "-q");
    git(project, "add", ".");
    git(project, "commit", "-qm", "init");
    return project;
  };
  const edit = (project, file, text) => fs.writeFileSync(path.join(project, file), text);
  // The fixtures live in the temp folder, where the gate never adopts by default.
  const turn = (project, extra = {}) => endTurn({ session: "s1", cwd: project, reply: "Done.", ...extra }, { env, neverAdopt: [] });
  const start = (project, extra = {}, more = {}) => startTurn({ session: "s1", cwd: project, ...extra }, { env, ...more });
  try {
    const repo = makeRepo("repo");
    await start(repo);
    must((await turn(repo)).nudge === "", "a turn without changes should end silently");
    edit(repo, "src/new.js", "1\n");
    const missing = (await turn(repo)).nudge;
    must(missing.includes("missing or wrong") && !missing.includes("knowledge/"), `a change without a result block should nudge for the block only: ${missing}`);
    const fields = JSON.parse(fs.readFileSync(new URL("./report-schema.json", import.meta.url), "utf8")).fields.map(({ label }) => label);
    must(fields.length === 10 && fields.every((field) => missing.includes(`${field}:`)), `the nudge should name every field of the block: ${missing}`);
    must(/^Chain: .*[a-z-]+ -> [a-z-]+/m.test(missing), "the nudge should show the arrow between skills");
    must((await turn(repo)).nudge === "", "the same change should not nudge two times");
    edit(repo, "src/new.js", "2\n");
    must((await turn(repo, { reply: `Text.\n\n\`\`\`text\n${VALID}\n\`\`\`` })).nudge === "", "a valid result block should end silently");
    edit(repo, "src/new.js", "3\n");
    const wrong = (await turn(repo, { reply: VALID.replace("-> exit 0", "ran") })).nudge;
    must(wrong.includes("Evidence"), `a wrong block should name the wrong field: ${wrong}`);
    edit(repo, "src/new.js", "4\n");
    must((await turn(repo, { again: true })).nudge === "", "a turn that a nudge started should always end");
    must((await turn(repo)).nudge === "", "the repair turn should count as seen");
    edit(repo, "src/new.js", "5\n");
    must((await turn(repo, { waiting: true })).nudge === "", "a turn that waits for agents should end silently");
    must((await turn(repo)).nudge !== "", "the change should still count after the wait");
    edit(repo, "src/new.js", "6\n");
    must((await turn(repo, { reply: null })).nudge === "", "an unknown reply should not be judged");

    edit(repo, "src/a.js", "2\n");
    const stale = (await turn(repo, { reply: VALID })).nudge;
    must(stale.includes("knowledge/a.md") && stale.includes("src/a.js"), `a page that went stale should be named: ${stale}`);
    must(!stale.includes("knowledge/b.md"), "a page that was stale before should not be named");
    must(!stale.includes("missing or wrong"), "a valid block should not be mentioned");

    const noise = makeRepo("noise");
    edit(noise, ".gitignore", "*.log\n");
    await start(noise);
    edit(noise, "out.log", "1\n");
    fs.mkdirSync(path.join(noise, "src", ".omc"));
    edit(noise, "src/.omc/state.json", "{}\n");
    edit(noise, ".DS_Store", "x");
    must((await turn(noise)).nudge === "", "ignored files and the state of other tools are not a change");

    const commits = makeRepo("commits");
    await start(commits);
    edit(commits, "src/b.js", "2\n");
    git(commits, "commit", "-qam", "change");
    must((await turn(commits)).nudge.includes("result block"), "a change that was committed in the turn should count");

    // OpenCode cannot stop a commit before it lands, so the gate asks after it.
    const simplify = makeRepo("simplify");
    const ask = (extra = {}) => turn(simplify, { harness: "opencode", reply: VALID, ...extra });
    const commit = (file, text, message = "code", date = "") => {
      edit(simplify, file, text);
      git(simplify, "add", file);
      const run = spawnSync("git", [...IDENTITY, "commit", "-qm", message], { cwd: simplify, encoding: "utf8", env: { ...process.env, ...(date && { GIT_COMMITTER_DATE: date }) } });
      if (run.status !== 0) throw new Error(`git commit: ${run.stderr}`);
    };
    const asks = async (extra) => (await ask(extra)).nudge.includes("simplifying-code");
    await start(simplify);
    await startTurn({ session: "s2", cwd: simplify }, { env });
    commit("src/b.js", "2\n");
    const asked = (await ask()).nudge;
    must(asked.includes("simplifying-code") && asked.includes("src/b.js"), `an OpenCode commit of code should ask for a simplify pass: ${asked}`);
    must(!(await endTurn({ session: "s2", cwd: simplify, reply: VALID, harness: "opencode" }, { env, neverAdopt: [] })).nudge.includes("simplifying-code"), "a second session should not ask about the same commit again");
    commit("src/b.js", "3\n", "fix");
    must((await ask({ again: true })).nudge === "", "the repair turn should not ask again");
    commit("src/b.js", "4\n");
    must(!(await turn(simplify, { harness: "claude", reply: VALID })).nudge.includes("simplifying-code"), "a harness with a guard hook should not ask after the commit");
    commit("README.md", "r\n", "docs");
    must(!(await asks()), "a commit of documents only should not ask");
    commit("src/b.js", "5\n", "theirs", "2001-01-01T00:00:00");
    must(!(await asks()), "a commit from before the last look, such as one from a pull, should not ask");
    commit("src/b.js", "6\n", "pushed");
    git(simplify, "update-ref", "refs/remotes/origin/main", "HEAD");
    must(await asks(), "a commit that the turn also pushed should ask");
    const amended = spawnSync("git", [...IDENTITY, "commit", "-q", "--amend", "--no-edit"], { cwd: simplify, env: { ...process.env, GIT_COMMITTER_DATE: "2099-01-01T00:00:00" } });
    must(amended.status === 0, `the amend should work: ${amended.stderr}`);
    must(!(await asks()), "a rewritten commit with the same patch should not ask again");
    commit("src/\u00e4.js", "1\n");
    const named = (await ask()).nudge;
    must(named.includes("src/\u00e4.js"), `a code file with a non-ASCII name should count: ${named}`);
    commit("src/b.js", "7\n");
    must(readInput("opencode", { session_id: "x" }).harness === "opencode" && readInput("copilot", { sessionId: "x" }).harness === "copilot", "the input should name its harness");
    const quiet = await endTurn({ session: "s1", cwd: simplify, reply: VALID, harness: "opencode" }, { env: { ...env, FACTORY_SIMPLIFY_NUDGE: "off" }, neverAdopt: [] });
    must(!quiet.nudge.includes("simplifying-code"), "the off switch should stop the ask after the commit");

    const compact = makeRepo("compact");
    await start(compact);
    edit(compact, "src/b.js", "2\n");
    await start(compact, { source: "compact" });
    must((await turn(compact)).nudge !== "", "a start after compaction should keep the first state");
    edit(compact, "src/b.js", "3\n");
    await start(compact, { source: "resume" });
    must((await turn(compact)).nudge === "", "a resumed session should start from the present state");

    const late = makeRepo("late");
    edit(late, "src/b.js", "2\n");
    must((await turn(late)).nudge === "", "a session without a start state should end silently");
    edit(late, "src/b.js", "3\n");
    must((await turn(late)).nudge !== "", "the first end should save a state");
    must((await turn(late, { session: "other" })).nudge === "", "each session should have its own state");
    edit(late, "src/b.js", "4\n");
    must((await turn(path.join(late, "src"))).nudge !== "", "a subfolder should count as its repository");

    const damaged = makeRepo("damaged");
    await start(damaged);
    const gateDir = path.join(env.FACTORY_HOME, "gate");
    for (const name of fs.readdirSync(gateDir)) fs.writeFileSync(path.join(gateDir, name), "{");
    edit(damaged, "src/b.js", "2\n");
    must((await turn(damaged)).nudge === "", "a damaged state should count as no state");
    edit(damaged, "src/b.js", "3\n");
    must((await turn(damaged)).nudge !== "", "a damaged state should be replaced");

    // Setup at session start.
    const opened = makeRepo("opened", false);
    const setup = await start(opened, {}, { neverAdopt: [] });
    must(setup.message.includes("adopted") && setup.message.includes("orchestrating-factory") && fs.existsSync(path.join(opened, "knowledge", "adoption.md")) && fs.readFileSync(path.join(opened, "CLAUDE.md"), "utf8") === "@AGENTS.md\n", `a session start should adopt a repository: ${setup.message}`);
    must((await turn(opened)).nudge === "", "the files of the setup should not count as a change");
    must((await start(opened, {}, { neverAdopt: [] })).message === "", "a second start should change nothing");
    const older = makeRepo("older");
    edit(older, "AGENTS.md", "# Ours\n\n<!-- factory:start -->\nStart every request with `triaging-requests`.\n<!-- factory:end -->\n");
    const refreshed = await start(older, {}, { neverAdopt: [] });
    must(refreshed.message.includes("updated") && fs.readFileSync(path.join(older, "AGENTS.md"), "utf8").includes("orchestrating-factory") && fs.readFileSync(path.join(older, "AGENTS.md"), "utf8").startsWith("# Ours"), `a session start should replace an old block: ${refreshed.message}`);
    const own = makeRepo("factory-copy", false);
    fs.mkdirSync(path.join(own, "skills", "orchestrating-factory"), { recursive: true });
    edit(own, "skills/orchestrating-factory/SKILL.md", "# Skill\n");
    must((await start(own, {}, { neverAdopt: [] })).message === "" && !fs.existsSync(path.join(own, "AGENTS.md")), "the factory itself should not be adopted");
    const keptOut = makeRepo("kept-out", false);
    git(keptOut, "config", "factory.adopt", "false");
    must((await start(keptOut, {}, { neverAdopt: [] })).message === "" && !fs.existsSync(path.join(keptOut, "AGENTS.md")), "factory.adopt=false should keep a repository out at the start");
    must((await start(makeRepo("in-temp", false))).message === "", "a repository in the temp folder should not be adopted at the start");
    must((await start(older)).message === "", "an adopted repository in the temp folder should not be changed at the start");
    edit(older, "AGENTS.md", "# Ours\n\n<!-- factory:start -->\nOld text.\n<!-- factory:end -->\n");
    git(older, "add", "-A");
    git(older, "commit", "-qm", "old block");
    await start(older);
    await start(older, { source: "compact" }, { neverAdopt: [] });
    must(fs.readFileSync(path.join(older, "AGENTS.md"), "utf8").includes("Old text."), "a compact start should not refresh the block");
    must((await turn(older)).nudge === "", "a compact start should not change files in the middle of a turn");
    const hostileStart = makeRepo("hostile-start", false);
    fs.writeFileSync(path.join(temp, "outside.md"), "mine\n");
    fs.symlinkSync(path.join(temp, "outside.md"), path.join(hostileStart, "AGENTS.md"));
    const failed = await start(hostileStart, {}, { neverAdopt: [] });
    must(failed.message.includes("could not set up"), `a failed setup should be told to the agent: ${failed.message}`);

    // Adoption.
    const fresh = makeRepo("fresh", false);
    await start(fresh);
    must((await turn(fresh)).nudge === "" && !fs.existsSync(path.join(fresh, "knowledge")), "a repository without changes should not be adopted");
    edit(fresh, "src/b.js", "2\n");
    const adopted = (await turn(fresh, { reply: VALID })).nudge;
    must(adopted.includes("adopted") && adopted.includes("knowledge/adoption.md") && adopted.includes("pre-push"), `the nudge should tell about the adoption: ${adopted}`);
    must(fs.existsSync(path.join(fresh, "knowledge", "adoption.md")) && fs.existsSync(path.join(fresh, "AGENTS.md")) && fs.existsSync(path.join(fresh, ".git", "hooks", "pre-push")), "a changed repository should be adopted in full");
    must((await turn(fresh)).nudge === "", "the files of the adoption should not count as a new change");
    const pulled = makeRepo("pulled", false);
    const clone = path.join(temp, "clone");
    git(temp, "clone", "-q", pulled, clone);
    await start(clone);
    edit(pulled, "src/b.js", "2\n");
    git(pulled, "commit", "-qam", "change");
    git(clone, "pull", "-q");
    await turn(clone);
    must(!fs.existsSync(path.join(clone, "knowledge")), "a pull alone should not adopt a repository");
    edit(clone, "src/b.js", "3\n");
    git(clone, "commit", "-qam", "own");
    await turn(clone);
    must(fs.existsSync(path.join(clone, "knowledge", "adoption.md")), "an own commit should adopt a repository");
    const switched = makeRepo("switched", false);
    git(switched, "checkout", "-qb", "old");
    git(switched, "commit", "-q", "--allow-empty", "-m", "old");
    git(switched, "checkout", "-q", "-");
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await start(switched);
    git(switched, "checkout", "-q", "old");
    await turn(switched);
    must(!fs.existsSync(path.join(switched, "knowledge")), "a switch to an old branch should not adopt a repository");
    const declined = makeRepo("declined", false);
    git(declined, "config", "factory.adopt", "false");
    await start(declined);
    edit(declined, "src/b.js", "2\n");
    must((await turn(declined)).nudge === "" && !fs.existsSync(path.join(declined, "knowledge")), "factory.adopt=false should keep a repository out");
    const scratch = makeRepo("scratch", false);
    await start(scratch);
    edit(scratch, "src/b.js", "2\n");
    must((await endTurn({ session: "s1", cwd: scratch, reply: "Done." }, { env })).nudge === "" && !fs.existsSync(path.join(scratch, "knowledge")), "a repository in the temp folder should not be adopted");

    const plain = path.join(temp, "plain");
    fs.mkdirSync(plain);
    await start(plain);
    edit(plain, "x.js", "1\n");
    must((await turn(plain)).nudge === "", "a folder without git should end silently");
    must((await endTurn({}, { env })).nudge === "", "empty input should end silently");

    // What each harness sends.
    const agentTask = { type: "subagent", status: "running" };
    const claude = readInput("claude", { session_id: "x", cwd: "/r", last_assistant_message: "Hi", stop_hook_active: true, background_tasks: [agentTask], source: "compact" });
    must(claude.session === "x" && claude.cwd === "/r" && claude.reply === "Hi" && claude.again === true && claude.waiting === true && claude.source === "compact", `claude input wrong: ${JSON.stringify(claude)}`);
    must(readInput("claude", { background_tasks: [{ type: "shell", status: "running" }] }).waiting === false, "a background shell is not a waiting agent");
    must(readInput("codex", { session_id: "x", last_assistant_message: null }).reply === null, "codex without a reply should give null");

    const transcript = path.join(temp, "events.jsonl");
    const said = (content) => JSON.stringify({ type: "assistant.message", data: { content } });
    fs.writeFileSync(transcript, [said("First"), said("Last"), said(""), '{"type":"session.info","data":{}}', ""].join("\n"));
    const copilot = readInput("copilot", { sessionId: "y", cwd: "/r", transcriptPath: transcript, stop_hook_active: false, source: "new" });
    must(copilot.session === "y" && copilot.reply === "Last" && copilot.again === false && copilot.waiting === false, `copilot input wrong: ${JSON.stringify(copilot)}`);
    must(readInput("copilot", { sessionId: "y", transcriptPath: path.join(temp, "absent") }).reply === null, "copilot without a transcript should give null");

    const agDir = path.join(temp, "ag-logs");
    fs.mkdirSync(agDir, { recursive: true });
    const agTranscript = path.join(agDir, "transcript.jsonl");
    const agFull = path.join(agDir, "transcript_full.jsonl");
    fs.writeFileSync(agTranscript, [
      JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", content: "Old reply" }),
      JSON.stringify({ step_index: 2, type: "PLANNER_RESPONSE", content: "Short...", truncated_fields: ["content"] }),
      "",
    ].join("\n"));
    fs.writeFileSync(agFull, [
      JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", content: "Old reply" }),
      JSON.stringify({ step_index: 2, type: "PLANNER_RESPONSE", content: `Full reply\n\n${VALID}` }),
      "",
    ].join("\n"));
    const ag = readInput("antigravity", { conversationId: "ag-1", workspacePaths: ["/ws"], transcriptPath: agTranscript, continuationActive: true });
    must(ag.session === "ag-1" && ag.cwd === "/ws" && ag.again === true && ag.waiting === false && ag.reply?.includes("Full reply") && ag.reply?.includes("Outcome:"), `antigravity input wrong: ${JSON.stringify(ag)}`);
    const agMissingFull = path.join(temp, "ag-missing-full");
    fs.mkdirSync(agMissingFull, { recursive: true });
    const agOnlyCompact = path.join(agMissingFull, "transcript.jsonl");
    fs.writeFileSync(agOnlyCompact, [
      JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", content: "Old reply" }),
      JSON.stringify({ step_index: 2, type: "PLANNER_RESPONSE", truncated_fields: ["content"] }),
      "",
    ].join("\n"));
    must(readInput("antigravity", { conversationId: "ag-3", transcriptPath: agOnlyCompact }).reply === null, "truncated entry without transcript_full.jsonl should return null");
    must(readInput("antigravity", { conversationId: "ag-2", transcriptPath: path.join(temp, "absent") }).reply === null, "antigravity without a transcript should give null");

    // The OpenCode plugin, with a stand-in for OpenCode.
    const { default: plugin } = await import("./finish-gate-opencode.mjs");
    let context;
    const open = makeRepo("open");
    const sent = [];
    let idle;
    let begin;
    const sessions = { main: { location: { directory: open } }, child: { parentID: "main", location: { directory: open } }, far: { location: { directory: commits } } };
    const saved = { home: process.env.FACTORY_HOME, gate: process.env.FACTORY_FINISH_GATE, temp: process.env.FACTORY_GATE_TEST_ROOT };
    process.env.FACTORY_HOME = env.FACTORY_HOME;
    process.env.FACTORY_FINISH_GATE = "";
    process.env.FACTORY_GATE_TEST_ROOT = temp;
    try {
      await plugin.setup({
        location: { directory: open },
        event: { subscribe: async function* () { for (;;) yield await new Promise((resolve) => { begin = (sessionID) => resolve({ type: "session.execution.started", data: { sessionID } }); }); } },
        session: {
          hook: async (name, run) => { if (name === "experimental.idle") idle = run; if (name === "context") context = run; },
          get: async ({ sessionID }) => sessions[sessionID],
          context: async () => [{ type: "assistant", content: [{ type: "reasoning", text: "Hm" }, { type: "text", text: "Done." }] }],
          synthetic: async (message) => { sent.push(message); },
        },
      });
      const request = () => ({ sessionID: "main", messages: [{ id: "u1", role: "user", content: [{ type: "text", text: "Hi" }] }] });
      const first = request();
      await context(first);
      must(first.messages.length === 2 && first.messages[0].role === "user" && first.messages[0].content[0].text.includes("orchestrating-factory") && first.messages[1].id === "u1", `opencode should get the setup message before the first request: ${JSON.stringify(first.messages)}`);
      const second = request();
      await context(second);
      must(second.messages.length === 2, "opencode should keep the setup message in each request of the session");
      await context(second);
      must(second.messages.length === 2, "opencode should add the setup message once to a list that it sees again");
      const child = { ...request(), sessionID: "child" };
      await context(child);
      must(child.messages.length === 1, "a child session should get no setup message");
      edit(open, "src/b.js", "2\n");
      await idle({ sessionID: "child", background: [] });
      await idle({ sessionID: "far", background: [] });
      await idle({ sessionID: "main", background: [{}] });
      must(sent.length === 0, `child sessions, other folders and waiting sessions should not get a nudge: ${JSON.stringify(sent)}`);
      await idle({ sessionID: "main", background: [] });
      must(sent.length === 1 && sent[0].sessionID === "main" && sent[0].text.includes("result block"), `opencode should get one message: ${JSON.stringify(sent)}`);
      edit(open, "src/b.js", "3\n");
      await idle({ sessionID: "main", background: [] });
      must(sent.length === 1, "the repair turn should end in opencode");
      edit(open, "src/b.js", "4\n");
      await idle({ sessionID: "main", background: [] });
      must(sent.length === 2, "a later change should get a new message in opencode");
      begin("main");
      await new Promise((resolve) => setTimeout(resolve, 50));
      edit(open, "src/b.js", "5\n");
      await idle({ sessionID: "main", background: [] });
      must(sent.length === 3, "a repair that the user stopped should not excuse the next turn");
    } finally {
      for (const [key, value] of [["FACTORY_HOME", saved.home], ["FACTORY_FINISH_GATE", saved.gate], ["FACTORY_GATE_TEST_ROOT", saved.temp]]) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }

    // The command line, as a harness calls it.
    const self = fileURLToPath(import.meta.url);
    const call = (mode, harness, input, more = {}) => spawnSync(process.execPath, [self, mode, harness], { encoding: "utf8", input: typeof input === "string" ? input : JSON.stringify(input), env: { ...env, ...more } });
    const cli = makeRepo("cli");
    const hook = { session_id: "c", cwd: cli, last_assistant_message: "Done.", stop_hook_active: false };
    must(call("--start", "claude", hook).stdout.trim() === "{}", "a start without a setup should print an empty object");
    const elsewhere = makeRepo("cli-elsewhere", false);
    must(call("--start", "claude", { session_id: "c", cwd: elsewhere }, { FACTORY_GATE_TEST_ROOT: path.join(temp, "other") }).stdout.trim() === "{}", "the test root should lift the temp rule only inside that folder");
    const shapes = { claude: (out) => out.hookSpecificOutput?.hookEventName === "SessionStart" && out.hookSpecificOutput.additionalContext, codex: (out) => out.hookSpecificOutput?.additionalContext, copilot: (out) => out.additionalContext, opencode: (out) => out.message, antigravity: (out) => out.injectSteps?.[0]?.systemMessage?.systemMessage };
    for (const [harness, read] of Object.entries(shapes)) {
      const fresh = makeRepo(`cli-${harness}`, false);
      const input = harness === "copilot" ? { sessionId: "c", cwd: fresh } : harness === "antigravity" ? { conversationId: "c", cwd: fresh } : { session_id: "c", cwd: fresh };
      const out = call("--start", harness, input, { FACTORY_GATE_TEST_ROOT: temp });
      let text = "";
      try { text = read(JSON.parse(out.stdout)) || ""; } catch { /* checked below */ }
      must(text.includes("orchestrating-factory"), `${harness} should get the setup message at the start: ${out.stdout} ${out.stderr}`);
    }
    const agStartQuiet = call("--start", "antigravity", { conversationId: "c", cwd: cli });
    must(agStartQuiet.status === 0 && agStartQuiet.stdout.trim() === "{}", `antigravity quiet start should print {}: ${agStartQuiet.stdout}`);
    edit(cli, "src/b.js", "2\n");
    const agOff = call("--end", "antigravity", { conversationId: "ag-c", cwd: cli }, { FACTORY_FINISH_GATE: "off" });
    must(agOff.status === 0 && JSON.parse(agOff.stdout || "{}").decision === "stop", `antigravity off should return stop decision: ${agOff.stdout}`);
    const agRepo = makeRepo("ag-cli");
    await start(agRepo, { session: "ag-c" });
    edit(agRepo, "src/b.js", "2\n");
    const agBadT = path.join(agDir, "bad-transcript.jsonl");
    fs.writeFileSync(agBadT, JSON.stringify({ step_index: 1, type: "PLANNER_RESPONSE", content: "Done." }) + "\n");
    const agEnd = call("--end", "antigravity", { conversationId: "ag-c", cwd: agRepo, transcriptPath: agBadT, continuationActive: false });
    const agEndJson = JSON.parse(agEnd.stdout || "{}");
    must(agEnd.status === 0 && agEndJson.decision === "continue" && String(agEndJson.reason || "").includes("result block"), `antigravity end should continue with reason: ${agEnd.stdout} ${agEnd.stderr}`);
    edit(agRepo, "src/b.js", "3\n");
    const agAllow = call("--end", "antigravity", { conversationId: "ag-c", cwd: agRepo, transcriptPath: agBadT, continuationActive: true });
    must(agAllow.status === 0 && JSON.parse(agAllow.stdout || "{}").decision === "stop", `antigravity end continuation should stop: ${agAllow.stdout}`);
    edit(cli, "src/b.js", "2\n");
    const off = call("--end", "claude", hook, { FACTORY_FINISH_GATE: "off" });
    must(off.status === 0 && off.stdout.trim() === "{}", "the gate should be silent when it is off");
    const blocked = call("--end", "claude", hook);
    const answer = JSON.parse(blocked.stdout || "{}");
    must(blocked.status === 0 && answer.decision === "block" && answer.reason.includes("result block"), `claude should get a block decision: ${blocked.stdout} ${blocked.stderr}`);
    const broken = call("--end", "claude", "not json");
    must(broken.status === 0 && broken.stdout.trim() === "{}", "bad input should let the agent finish");
    edit(cli, "src/b.js", "3\n");
    const started = Date.now();
    call("--end", "codex", hook);
    must(Date.now() - started < 1000, `the gate took ${Date.now() - started} ms`);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("finish-gate --check: FAIL " + problem);
    return 1;
  }
  console.log("finish-gate --check: ok - change detection, result block, stale pages, one nudge, simplify after an OpenCode commit, adoption, harness input and CLI fixtures pass");
  return 0;
}

// Each harness reads a message at session start from its own field.
function startAnswer(harness, message) {
  if (harness === "antigravity") return { injectSteps: [{ systemMessage: { systemMessage: message } }] };
  if (harness === "copilot") return { additionalContext: message };
  if (harness === "opencode") return { message };
  return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: message } };
}

async function main(argv) {
  const [mode, harness] = argv;
  if (mode === "--check") return runCheck();
  if (mode !== "--start" && mode !== "--end") {
    console.log("usage: node scripts/finish-gate.mjs --start HARNESS | --end HARNESS | --check");
    return 0;
  }
  let answer = mode === "--end" && harness === "antigravity" ? { decision: "stop" } : {};
  try {
    if (process.env.FACTORY_FINISH_GATE !== "off") {
      const input = readInput(harness, JSON.parse(fs.readFileSync(0, "utf8")));
      // For fixtures only: they live in the temp folder, which is never adopted.
      // The temp rule is lifted only inside the folder that the fixture names.
      const testRoot = process.env.FACTORY_GATE_TEST_ROOT;
      const options = testRoot && input.cwd && `${real(input.cwd)}/`.startsWith(`${real(testRoot)}/`) ? { neverAdopt: [] } : {};
      if (mode === "--start") {
        const { message } = await startTurn(input, options);
        if (message) answer = startAnswer(harness, message);
      } else {
        const { nudge } = await endTurn(input, options);
        if (nudge) answer = { decision: harness === "antigravity" ? "continue" : "block", reason: nudge };
      }
    }
  } catch (error) {
    // The gate must never hold a session.
    process.stderr.write(`finish-gate: skipped (${error.message})\n`);
  }
  console.log(JSON.stringify(answer));
  return 0;
}

if (process.argv[1]?.endsWith("finish-gate.mjs")) process.exitCode = await main(process.argv.slice(2));
