#!/usr/bin/env node
// Factory runner (MVP). Executes the loop the skills describe: intake ->
// triage -> brief -> build -> verify -> review -> report -> land (L1).
// The model proposes; the runner validates, runs the exit test itself,
// writes the trace, and lands the commit. Skills are injected by the
// runner; harness skill discovery is never trusted.
// Usage: factory.mjs run "<question>" | doctor | adopt <path> | eval | explain <runDir> | --check
import { readFileSync, existsSync, readdirSync, mkdirSync, writeFileSync, appendFileSync, rmSync, mkdtempSync, statSync, realpathSync, symlinkSync } from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";

const FACTORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS_DIR = join(FACTORY_ROOT, "skills");
const V2_FROM = "2026-12-10";

const loadJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
const TIERS = loadJson(join(FACTORY_ROOT, "scripts", "tiers.json")) || {};
const JOB_TYPES = loadJson(join(FACTORY_ROOT, "scripts", "job-types.json")) || {};
const TYPE_NAMES = new Set(Object.keys(JOB_TYPES).filter((k) => k !== "note"));

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{20,}/g, /\bgh[pousr]_[A-Za-z0-9]{20,}/g, /\bAKIA[0-9A-Z]{16}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, /\bxox[baprs]-[A-Za-z0-9-]{10,}/g,
  /(Authorization:\s*(Bearer|Basic)\s+)\S+/gi,
];
const redact = (text) => {
  let out = String(text ?? "");
  for (const re of SECRET_PATTERNS) out = out.replace(re, (m, p1) => (p1 ? p1 + "[redacted]" : "[redacted]"));
  return out;
};
const sha12 = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
const nowTs = () => new Date().toISOString().slice(0, 19) + "Z";
const slugify = (s) => (s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 5).join("-") || "run");
function parseBudget(text) {
  const t = String(text || "");
  const pick = (re) => { const m = t.match(re); return m ? Number(m[1]) : null; };
  const hours = pick(/(\d+(?:\.\d+)?)\s*(?:hours|hr)\b/i);
  const mins = pick(/(\d+(?:\.\d+)?)\s*(?:minutes|mins|min)\b/i);
  return {
    turns: pick(/(\d+)\s*(?:tool calls|turns|calls)\b/i),
    minutes: hours !== null ? hours * 60 : mins,
    costUsd: pick(/(?:\$|usd\s*)(\d+(?:\.\d+)?)/i),
  };
}
const runStamp = () => new Date().toISOString().slice(0, 10).replaceAll("-", "");

// ---------------------------------------------------------------- skills ---
function discoverSkills() {
  if (!existsSync(SKILLS_DIR)) return [];
  return readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
    .filter((e) => existsSync(join(SKILLS_DIR, e.name, "SKILL.md")))
    .map((e) => e.name)
    .sort();
}
function discoverCandidateSkills(runDir) {
  const base = join(runDir, "skills");
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .filter((e) => existsSync(join(base, e.name, "SKILL.md")))
    .map((e) => e.name)
    .sort();
}
function skillText(name, runDir = null) {
  let dir = join(SKILLS_DIR, name);
  if (!existsSync(join(dir, "SKILL.md")) && runDir) dir = join(runDir, "skills", name);
  if (!existsSync(join(dir, "SKILL.md"))) return "";
  let text = readFileSync(join(dir, "SKILL.md"), "utf8");
  const refs = join(dir, "references");
  if (existsSync(refs)) {
    for (const f of readdirSync(refs).filter((x) => x.endsWith(".md")).sort()) {
      text += "\n\n--- references/" + f + " ---\n" + readFileSync(join(refs, f), "utf8");
    }
  }
  return text.slice(0, 60000);
}
function routeTableText() {
  const p = join(SKILLS_DIR, "triaging-requests", "references", "route-table.md");
  return existsSync(p) ? readFileSync(p, "utf8") : "(route table unavailable: route by deliverable kind)";
}

// ----------------------------------------------------------------- trace ---
function normalizeUsage(u) {
  if (!u || typeof u !== "object") return { in: null, out: null, costUsd: "unmeasured" };
  const cost = typeof u.costUsd === "number" ? u.costUsd : (typeof u.cost === "number" ? u.cost : "unmeasured");
  return { in: typeof u.in === "number" ? u.in : null, out: typeof u.out === "number" ? u.out : null, costUsd: cost };
}
class Trace {
  constructor(runDir, file, actor, model, harness) {
    this.dir = join(runDir, "trace");
    mkdirSync(this.dir, { recursive: true });
    this.path = join(this.dir, file + ".jsonl");
    this.file = file; this.actor = actor; this.model = model; this.harness = harness;
    this.seq = existsSync(this.path) ? readFileSync(this.path, "utf8").split("\n").filter(Boolean).length : 0;
  }
  line({ phase, slice = null, event, summary, outcome = "info", failure_class = null, evidence = null, usage = null, extra = {} }) {
    const obj = {
      v: 1, ts: nowTs(), seq: ++this.seq, actor: this.actor, model: this.model, harness: this.harness,
      phase, slice, event, summary: redact(summary).slice(0, 200), outcome,
      ...(failure_class ? { failure_class } : {}),
      ...(evidence ? { evidence } : {}),
      usage: normalizeUsage(usage),
      ...extra,
    };
    appendFileSync(this.path, JSON.stringify(obj) + "\n");
    return obj;
  }
}
function captureEvidence(runDir, trace, { phase, slice, label, result }) {
  const evDir = join(runDir, "evidence");
  mkdirSync(evDir, { recursive: true });
  const name = `${phase}-s${slice ?? 0}-${Date.now()}.txt`;
  const body = redact((result.stdout || "") + (result.stderr || ""));
  writeFileSync(join(evDir, name), body);
  const evidence = { exit: result.status ?? -1, ms: result.ms ?? 0, out: `evidence/${name}`, sha: sha12(body) };
  trace.line({
    phase, slice, event: "command", summary: label,
    outcome: evidence.exit === 0 ? "pass" : "fail",
    ...(evidence.exit !== 0 ? { failure_class: "model-error" } : {}),
    evidence,
  });
  return evidence;
}
const spawnCapture = (cmd, args, opts = {}) => {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: opts.timeoutMs || 300000, maxBuffer: 10 * 1024 * 1024, cwd: opts.cwd, input: opts.input, env: opts.env });
  return { status: r.status ?? (r.error ? 126 : -1), stdout: r.stdout || "", stderr: (r.stderr || "") + (r.error ? String(r.error.message || r.error) : ""), ms: Date.now() - t0 };
};
function posixShell() {
  if (process.platform !== "win32") return { cmd: "sh", args: [] };
  const gitPath = spawnSync("git", ["--exec-path"], { encoding: "utf8", timeout: 20000 });
  const execPath = (gitPath.stdout || "").trim();
  const candidates = [
    execPath ? resolve(execPath, "..", "..", "..", "bin", "sh.exe") : null,
    process.env.ProgramFiles ? join(process.env.ProgramFiles, "Git", "bin", "sh.exe") : null,
  ].filter(Boolean);
  const shell = candidates.find((p) => existsSync(p));
  return shell ? { cmd: shell, args: [] } : { cmd: null, args: [] };
}
function runShellCommand(command, opts = {}) {
  const shell = posixShell();
  if (!shell.cmd) return { status: 126, stdout: "", stderr: "factory: Git for Windows sh.exe is unavailable; install Git for Windows", ms: 0 };
  return spawnCapture(shell.cmd, [...shell.args, "-c", command], opts);
}

// -------------------------------------------------------------- adapters ---
function levelArgs(name, level, worktree) {
  const lvl = level || "L1";
  switch (name) {
    case "opencode": return lvl === "L0" ? ["--agent", "plan"] : ["--auto"];
    case "claude": return lvl === "L0"
      ? ["--permission-mode", "plan", "--disallowedTools", "Edit,Write,NotebookEdit"]
      : ["--permission-mode", "acceptEdits"];
    case "copilot": return lvl === "L0"
      ? ["--add-dir", worktree, "--deny-tool", "write,edit,shell"]
      : ["--add-dir", worktree, "--allow-all-tools"];
    case "codex": return ["--sandbox", lvl === "L0" ? "read-only" : "workspace-write"];
    default: return [];
  }
}
function probeBinary(bin, neededFlags, probeArgs = ["--help"]) {
  const r = spawnSync(bin, probeArgs, { encoding: "utf8", timeout: 20000, maxBuffer: 1024 * 1024 });
  if (r.error || r.status === null || r.status === undefined) return { present: false, flags: false, versionLine: "" };
  const text = (r.stdout || "") + (r.stderr || "");
  return { present: true, flags: neededFlags.every((f) => text.includes(f)), versionLine: text.split("\n").find((l) => l.trim())?.trim().slice(0, 80) || "" };
}
function liveModels(name) {
  if (name !== "opencode") return null;
  const r = spawnSync("opencode", ["models"], { encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024 });
  if (r.status !== 0) return null;
  return new Set((r.stdout || "").split("\n").map((s) => s.trim()).filter((s) => /^\S+\/\S+$/.test(s)));
}
function verifiedModels(name) {
  const record = TIERS.verified?.[name];
  if (!record || !Array.isArray(record.models) || !record.checked || !record.method) return null;
  const models = new Set(record.models);
  const configured = Object.entries(TIERS[name] || {})
    .filter(([tier]) => /^T[123]$/.test(tier))
    .flatMap(([, values]) => Array.isArray(values) ? values : []);
  return configured.every((model) => models.has(model.split("#")[0])) ? models : null;
}
function knownModels(name) {
  return liveModels(name) || verifiedModels(name);
}
function makeRealAdapter(name, bin, neededFlags, probeArgs) {
  return {
    name,
    doctor() {
      const p = probeBinary(bin, neededFlags, probeArgs);
      const models = p.present ? knownModels(name) : null;
      return { present: p.present, flagsOk: p.flags, status: p.present && p.flags ? "ready" : p.present ? "degraded" : "missing", modelsLikely: models ? models.size : null, note: p.versionLine };
    },
    buildCommand(prompt, opts) {
      const lvl = levelArgs(name, opts.level || "L1", opts.worktree || ".");
      let args;
      switch (name) {
        case "opencode": args = ["run", "--model", opts.model, "--format", "json", ...lvl, prompt]; break;
        case "claude": args = ["-p", prompt, "--model", opts.model, "--output-format", "json", ...lvl]; break;
        case "copilot": args = [
          "--model", opts.model,
          ...(opts.reasoningEffort ? ["--reasoning-effort", opts.reasoningEffort] : []),
          ...(opts.context ? ["--context", opts.context] : []),
          ...lvl, "-p", prompt,
        ]; break;
        case "codex": args = ["exec", "--model", opts.model, ...lvl, prompt]; break;
        default: args = [prompt];
      }
      return { cmd: bin, args, display: `${bin} ${args.slice(0, 4).join(" ")} <prompt>` };
    },
    run(prompt, opts) {
      const c = this.buildCommand(prompt, opts);
      const r = spawnCapture(c.cmd, c.args, { cwd: opts.worktree, timeoutMs: opts.timeoutMs });
      return { text: extractText(name, r.stdout) || (r.stdout + r.stderr), usage: parseUsage(r.stdout, name), exitCode: r.status, model: opts.model, cmd: c };
    },
    capabilities: () => ({ shell: true, edit: true, network: true }),
  };
}
function extractText(name, stdout) {
  const raw = String(stdout || "");
  // OpenCode --format json: one event per line; the reply is the text parts.
  // Claude --output-format json: one object with a result string.
  const texts = [];
  let sawJson = false;
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      const o = JSON.parse(t);
      sawJson = true;
      if (name === "opencode" && o.type === "text" && o.part?.text) texts.push(o.part.text);
      if (name === "claude" && typeof o.result === "string") texts.push(o.result);
    } catch { /* not an event line */ }
  }
  if (texts.length) return texts.join("");
  if (sawJson && name === "claude") {
    try { const o = JSON.parse(raw.trim()); if (typeof o.result === "string") return o.result; } catch { /* fall through */ }
  }
  return null;
}
function parseUsage(stdout, adapterName = null) {
  try {
    for (const line of String(stdout).split("\n").reverse()) {
      const t = line.trim();
      if (!t.startsWith("{")) continue;
      const o = JSON.parse(t);
      // OpenCode step_finish events carry part.tokens and part.cost.
      if (adapterName === "opencode" && o.part?.tokens) {
        return { in: o.part.tokens.input ?? null, out: o.part.tokens.output ?? null, costUsd: o.part.cost ?? null };
      }
      const walk = (x) => {
        if (!x || typeof x !== "object") return null;
        if (x.usage && typeof x.usage === "object") return x.usage;
        for (const v of Object.values(x)) { const u = walk(v); if (u) return u; }
        return null;
      };
      const u = walk(o);
      if (u) {
        const input = u.input_tokens ?? u.prompt_tokens ?? u.input ?? null;
        const output = u.output_tokens ?? u.completion_tokens ?? u.output ?? null;
        if (input !== null || output !== null) return { in: input, out: output, costUsd: u.cost ?? u.costUsd ?? u.total_cost_usd ?? null };
      }
    }
  } catch { /* unmeasured */ }
  return null;
}
function makeStubAdapter(replies) {
  const queue = [...(replies || [])];
  return {
    name: "stub",
    calls: [],
    doctor: () => ({ present: true, flagsOk: true, status: "ready", modelsLikely: null, note: "stub adapter (tests)" }),
    models: () => null,
    buildCommand: () => ({ cmd: "stub", args: [], display: "stub" }),
    run(prompt, opts) {
      this.calls.push({ prompt: prompt.slice(0, 200), promptTail: prompt.slice(-3000), model: opts.model, tier: opts.tier, reasoningEffort: opts.reasoningEffort, context: opts.context });
      const r = queue.shift();
      if (!r) throw new Error("stub replies exhausted");
      if (r.writeFiles && opts.worktree) {
        for (const [rel, content] of Object.entries(r.writeFiles)) {
          const dest = join(opts.worktree, rel);
          mkdirSync(dirname(dest), { recursive: true });
          writeFileSync(dest, String(content));
        }
      }
      const reply = r.reply ?? (r.text !== undefined ? undefined : r);
      return { text: r.text ?? JSON.stringify(reply), usage: r.usage || null, exitCode: r.exitCode ?? 0, model: opts.model || "stub" };
    },
    capabilities: () => ({ shell: true, edit: true, network: true }),
  };
}
function makePromptFileAdapter() {
  return {
    name: "prompt-file",
    doctor: () => ({ present: true, flagsOk: true, status: "manual", modelsLikely: null, note: "writes prompt files for a manual start" }),
    models: () => null,
    buildCommand: () => ({ cmd: "prompt-file", args: [], display: "prompt-file" }),
    run(prompt, opts) {
      const dir = opts.runDir || ".";
      mkdirSync(dir, { recursive: true });
      const pf = join(dir, `prompt-${opts.slice ?? 0}.md`);
      writeFileSync(pf, prompt);
      const out = join(dir, `reply-${opts.slice ?? 0}.txt`);
      if (existsSync(out)) return { text: readFileSync(out, "utf8"), usage: null, exitCode: 0, model: opts.model || "manual" };
      return { text: "", usage: null, exitCode: 0, model: opts.model || "manual", pending: true };
    },
    capabilities: () => ({ shell: false, edit: false, network: false }),
  };
}
const ADAPTER_FACTORIES = {
  opencode: () => makeRealAdapter("opencode", "opencode", ["--model", "--worktree"], ["run", "--help"]),
  claude: () => makeRealAdapter("claude", "claude", ["--model", "-p"]),
  copilot: () => makeRealAdapter("copilot", "copilot", ["--model", "--prompt"]),
  codex: () => makeRealAdapter("codex", "codex", ["--model"], ["exec", "--help"]),
  "prompt-file": () => makePromptFileAdapter(),
};
function resolveTier(harness, tier, live) {
  const list = TIERS[harness]?.[tier] || TIERS[harness]?.T2 || [];
  if (!live) return [...list];
  return list.filter((m) => live.has(m.split("#")[0]));
}
function tierRunOptions(harness, tier) {
  const settings = TIERS.settings?.[harness]?.[tier];
  return settings && typeof settings === "object" ? { ...settings, tier } : { tier };
}
const NEXT_TIER = { T1: "T2", T2: "T3", T3: "T3" };

// -------------------------------------------------------------- triage -----
function parseJsonReply(text) {
  const t = String(text || "").replace(/```(?:json)?/gi, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}
function validateTriage(obj, skills) {
  const errors = [], warnings = [];
  if (!obj || typeof obj !== "object") return { errors: ["reply is not a JSON object"], warnings };
  if (!obj.goal || typeof obj.goal !== "string") errors.push("goal missing");
  if (!["answer", "artefact", "act"].includes(obj.kind)) errors.push("kind must be answer|artefact|act");
  const type = typeof obj.type === "string" && obj.type ? obj.type.toLowerCase() : "";
  if (!TYPE_NAMES.has(type)) warnings.push(`unknown type "${obj.type || ""}" treated as composed`);
  if (!Array.isArray(obj.chain) || !obj.chain.length) {
    const fallback = obj.kind === "answer" ? ["exploring-codebase"] : ["implementing-changes", "verifying-changes"];
    if (fallback.every((s) => skills.includes(s))) {
      warnings.push(`chain missing or empty; defaulted by kind to ${fallback.join(",")}`);
      obj = { ...obj, chain: fallback };
    } else errors.push("chain missing or empty");
  } else for (const s of obj.chain) if (!skills.includes(s)) errors.push(`unknown skill in chain: ${s}`);
  if (!/^T[123]$/.test(obj.tier || "")) errors.push("tier must be T1|T2|T3");
  if (obj.level !== undefined && !["L0", "L1", "L2"].includes(obj.level)) errors.push("level must be L0|L1|L2");
  if (obj.kind === "answer") {
    if (!obj.answer || typeof obj.answer !== "string" || obj.answer.length < 20) errors.push("answer text missing or too short");
    if (!Array.isArray(obj.evidence) || !obj.evidence.length) errors.push("answer needs evidence citations");
    else if (!obj.evidence.some((e) => /[\w./-]+\.[a-z]{1,5}:\d+|https?:\/\/\S+/.test(String(e)))) errors.push("answer evidence needs path:line or URL citations");
  } else if (obj.kind) {
    if (!obj.exitTest || typeof obj.exitTest !== "string") errors.push("exitTest missing for artefact/act");
    if (!obj.deliverable || typeof obj.deliverable !== "string") errors.push("deliverable missing for artefact/act");
  }
  return { errors, warnings, value: { ...obj, type: TYPE_NAMES.has(type) ? type : "composed", route: TYPE_NAMES.has(type) ? (obj.route === "composed" ? "composed" : "table") : "composed" } };
}
function extractIdentifiers(text) {
  const found = new Set();
  const patterns = [/`[^`]+`/g, /"[^"]+"/g, /[\w./-]+\.[a-z]{2,5}\b/g, /\b\d[\d,._]*\b/g, /\b[A-Z][a-zA-Z0-9]+\b/g];
  for (const re of patterns) for (const m of String(text).matchAll(re)) found.add(m[0]);
  return [...found];
}
function enrichPrompt(question) {
  return [
    "You prepare a request for triage. Reply with JSON only, no prose.",
    "Do not edit, create or run anything. This step is read-only.",
    "Restate the goal in one sentence. Name a deliverable guess. Copy every explicit",
    "constraint verbatim. List unknowns the request leaves open. Preserve every file",
    "path, identifier, number and quoted string from the original exactly. Add no scope.",
    "JSON: {\"restatedGoal\":\"...\",\"deliverableGuess\":\"...\",\"constraints\":[\"...\"],\"unknowns\":[\"...\"]}",
    "", "--- original request ---", question,
  ].join("\n");
}
function enrichRequest(adapter, model, question, target, runDir) {
  let reply;
  try { reply = adapter.run(enrichPrompt(question), { model, level: "L0", worktree: target, runDir, slice: 0, ...tierRunOptions(adapter.name, "T1") }); }
  catch (e) { return { enrichment: null, warnings: ["enrichment call failed: " + String(e.message || e)] }; }
  if (reply.pending) return { enrichment: null, warnings: ["enrichment pending (manual start); triage proceeds on the original"] };
  const obj = parseJsonReply(reply.text);
  if (!obj || typeof obj.restatedGoal !== "string" || !obj.restatedGoal) {
    return { enrichment: null, warnings: ["enrichment reply not valid JSON with restatedGoal; triage proceeds on the original"], usage: reply.usage };
  }
  const dropped = extractIdentifiers(question).filter((id) => !JSON.stringify(obj).includes(id));
  return { enrichment: obj, warnings: dropped.length ? [`dropped identifiers: ${dropped.join(", ")}`] : [], usage: reply.usage };
}
function triagePrompt(question, skills, enrichment = null) {
  return [
    "You are the triage step of a factory runner. Reply with JSON only, no prose.",
    "Do not edit, create or run anything. This step is read-only, even if the question asks for a change.",
    "Contract fields: goal (string), kind (answer|artefact|act), type (job type or a new label),",
    "chain (array of skill names from the list), route (table|composed), tier (T1|T2|T3),",
    "level (L0|L1|L2), exitTest (command, required unless kind=answer), deliverable (required unless kind=answer),",
    "answer and evidence[] (required when kind=answer; each evidence entry a path:line or URL citation), needsOwner (true when a human decision owner must approve).",
    "Available skills: " + skills.join(", "),
    "", "--- triaging-requests skill ---", skillText("triaging-requests").slice(0, 8000),
    "", "--- route table ---", routeTableText().slice(0, 8000),
    "", "--- question (original, primary) ---", question,
    ...(enrichment ? ["", "--- pre-triage draft (untrusted hint; the original wins on any conflict) ---", JSON.stringify(enrichment).slice(0, 3000)] : []),
  ].join("\n");
}
function briefText(t, question, budget) {
  return [
    `# Brief: ${slugify(t.goal)}`, "",
    `Goal:        ${t.goal}`,
    `Kind:        ${t.kind}`,
    `Type:        ${t.type}`,
    `Deliverable: ${t.deliverable || "answer"}`,
    `Exit test:   ${t.exitTest || "answer citations checked by scripts/check-run.mjs"}`,
    `Level:       ${t.level || "L1"}`,
    `Delegation:  ${t.kind === "answer" ? "none" : "readers+writers"}`,
    `Tier:        ${t.tier} ${t.tier === "T1" ? "cheap" : t.tier === "T2" ? "standard" : "deep"}`,
    `Budget:      ${budget}`,
    "Constraints: none",
    `Route:       ${t.route}`, "",
    "## Source", "",
    question, "",
  ].join("\n");
}

// ------------------------------------------------------------------- git ---
const git = (cwd, args) => spawnCapture("git", args, { cwd, timeoutMs: 60000 });
const isGitRepo = (dir) => existsSync(join(dir, ".git")) && git(dir, ["rev-parse", "--git-dir"]).status === 0;
function protectedPaths(target) {
  const p = join(target, "knowledge", "adoption.md");
  if (!existsSync(p)) return [];
  const m = readFileSync(p, "utf8").match(/^Protected:\s*(.+)$/m);
  if (!m) return [];
  const v = m[1].trim();
  if (!v || v === "none") return [];
  return v.split(",").map((s) => s.trim()).filter(Boolean);
}
const pathUnder = (path, root) => {
  const clean = String(root).replace(/\/+$/, "").replace(/\/\*$/, "");
  return clean === "." || path === clean || path.startsWith(clean + "/");
};
function protectionCheck(worktree, { allowed, target }) {
  if (!isGitRepo(worktree)) return { ok: true, changed: [], violations: [], note: "target is not a git worktree; no diff check possible" };
  const st = git(worktree, ["status", "--porcelain"]);
  if (st.status !== 0) return { ok: true, changed: [], violations: [], note: "git status failed; no diff check possible" };
  const changed = (st.stdout || "").split("\n").filter(Boolean).map((l) => l.slice(3).trim().replace(/^"|"$/g, ""));
  const allowList = String(allowed || ".").split(",").map((s) => s.trim()).filter(Boolean);
  const prot = protectedPaths(target);
  const violations = [];
  for (const p of changed) {
    if (p.startsWith("runs/")) continue;
    if (prot.some((pp) => pathUnder(p, pp))) violations.push(`${p} (protected)`);
    else if (!allowList.some((a) => pathUnder(p, a))) violations.push(`${p} (outside deliverable)`);
  }
  return { ok: violations.length === 0, changed, violations, note: null };
}
function targetWorktree(target, runDir, branch) {
  if (!isGitRepo(target)) return { dir: target, worktree: false };
  const wt = join(runDir, "wt");
  git(target, ["branch", "-D", branch]);
  const r = git(target, ["worktree", "add", "-b", branch, wt, "HEAD"]);
  return r.status === 0 ? { dir: wt, worktree: true, branch } : { dir: target, worktree: false };
}

// ------------------------------------------------------------- writers -----
function writeAnswerRun(runDir, t, question) {
  writeFileSync(join(runDir, "ANSWER.md"),
    `# Answer\n\n## Question\n\n${question}\n\n## Answer\n\n${t.answer}\n\n## Evidence\n\n${(t.evidence || []).map((e) => "- " + e).join("\n")}\n`);
}
function writeGatesRun(runDir, { slices, gates, reportOutcome, goal, type, level }) {
  const sliceRows = slices.map((s) =>
    `| ${s.n} | ${s.group} | ${s.role} | ${s.name} | ${s.files} | ${s.check} | ${s.status} | ${s.evidence} |`).join("\n");
  writeFileSync(join(runDir, "RUN.md"), [
    `# Run ${basename(runDir)}`, "", `Phase: report`, `Started: ${runStamp()} ${new Date().toISOString().slice(11, 16)}`,
    `Level:   ${level}`, "", "## Slices", "",
    "| # | Group | Role | Slice | Files | Check | Status | Evidence |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |", sliceRows, "",
    "## Gates", "", "| Gate | Result | Evidence |", "| --- | --- | --- |",
    ...gates.map((g) => `| ${g.gate} | ${g.result} | ${g.evidence} |`), "",
  ].join("\n"));
  const done = slices.filter((s) => s.status === "done").length;
  writeFileSync(join(runDir, "REPORT.md"), [
    `# Report: ${basename(runDir)}`, "",
    `Goal: ${goal}`, `Type: ${level ? type : type}`, `Level: ${level}`,
    `Slices: ${done}/${slices.length} -> ${reportOutcome}`,
    `Assumptions: ${gates.find((g) => g.gate === "plan")?.evidence || "none recorded"}`,
    `Cost: see trace usage fields`, "",
  ].join("\n"));
}

function blockedBriefText(question, budget, level) {
  return [
    "# Brief: blocked intake", "",
    `Goal:        ${question}`,
    "Kind:        unknown (blocked at intake)",
    "Type:        composed",
    "Deliverable: none (blocked at intake)",
    "Exit test:   none; blocked at intake",
    `Level:       ${level || "L1"}`,
    "Delegation:  none",
    "Tier:        T1",
    `Budget:      ${budget}`,
    "Constraints: blocked at intake", "",
    "## Source", "", question, "",
  ].join("\n");
}
function writeBlockedRun(runDir, { goal, type, level, reason, sliceName, detail }) {
  writeGatesRun(runDir, {
    goal, type: type || "composed", level: level || "L1", reportOutcome: "blocked",
    slices: [{ n: 1, group: "G1", role: "reader", name: sliceName || "intake", files: "-", check: "blocked record", status: "blocked", evidence: detail || reason }],
    gates: [
      { gate: "plan", result: "pass", evidence: "brief written; " + reason },
      { gate: "protection", result: "pass", evidence: "no writes made" },
      { gate: "evidence", result: "fail", evidence: "no verify run" },
      { gate: "second-opinion", result: "fail", evidence: "author: factory-intake, reviewer: none, verdict: block" },
      { gate: "report", result: "pass", evidence: "REPORT.md written (blocked)" },
    ],
  });
}
function writeGapRow(target, capability, evidence) {
  const dir = join(target, "knowledge");
  mkdirSync(dir, { recursive: true });
  const p = join(dir, "gaps.md");
  let text = existsSync(p) ? readFileSync(p, "utf8") : "# Gaps\n\nFormat: `G-<n> | capability | first seen | evidence | status`\n";
  const nums = [...text.matchAll(/^G-(\d+)\s*\|/gm)].map((m) => Number(m[1]));
  const id = `G-${(nums.length ? Math.max(...nums) : 0) + 1}`;
  if (!text.endsWith("\n")) text += "\n";
  text += `${id} | ${capability} | ${runStamp()} factory run | ${evidence} | candidate\n`;
  writeFileSync(p, text);
  return id;
}

// --------------------------------------------------------------- runJob ----
function runJob(opts) {
  const target = resolve(opts.target || process.cwd());
  const harnessName = opts.harness || "opencode";
  const adapter = opts.adapter || ADAPTER_FACTORIES[harnessName]?.() || makePromptFileAdapter();
  const skills = discoverSkills();
  const level = opts.level || "L1";
  const budget = opts.budget || "60 tool calls; 2 retries per gate";
  const live = opts.liveModels !== undefined ? opts.liveModels : knownModels(harnessName);
  const triageModel = opts.model || resolveTier(harnessName === "stub" ? "opencode" : harnessName, "T1", live)[0] || "stub";
  if (opts.tier && !/^T[123]$/.test(opts.tier)) throw new Error(`invalid tier "${opts.tier}"; expected T1, T2 or T3`);
  const slug = opts.slug || slugify(opts.question);
  const budgetCaps = parseBudget(budget);
  let callCount = 0, costSum = 0, budgetReason = null;
  const runStartMs = Date.now();
  const noteUsage = (u) => { callCount++; const n = normalizeUsage(u); if (typeof n.costUsd === "number") costSum += n.costUsd; };
  const overBudget = () => {
    if (budgetCaps.turns !== null && callCount >= budgetCaps.turns) return `turn cap ${budgetCaps.turns} reached`;
    if (budgetCaps.minutes !== null && (Date.now() - runStartMs) / 60000 >= budgetCaps.minutes) return `minute cap ${budgetCaps.minutes} reached`;
    if (budgetCaps.costUsd !== null && costSum >= budgetCaps.costUsd) return `cost cap $${budgetCaps.costUsd} reached`;
    return null;
  };
  let runId = `${runStamp()}-${slug}`;
  let runDir = join(target, "runs", runId);
  for (let n = 2; existsSync(runDir); n++) {
    const entries = readdirSync(runDir);
    if (entries.length === 1 && entries[0] === "skills") break;
    runId = `${runStamp()}-${slug}-${n}`;
    runDir = join(target, "runs", runId);
  }
  mkdirSync(join(runDir, "trace"), { recursive: true });
  mkdirSync(join(runDir, "evidence"), { recursive: true });
  for (const n of discoverCandidateSkills(runDir)) if (!skills.includes(n)) skills.push(n);
  skills.sort();
  const trace = new Trace(runDir, "run", "runner", triageModel, harnessName === "stub" ? "stub" : harnessName);
  trace.line({ phase: "intake", event: "start", summary: `run started (harness ${harnessName})`, outcome: "info", extra: { tier: "T1", route: "intake" } });

  // Stage 0 (opt-in): T1 enrichment. Advisory only; failure never blocks triage.
  let enrichment = null;
  if (opts.enrich) {
    const en = enrichRequest(adapter, triageModel, opts.question, target, runDir);
    enrichment = en.enrichment;
    noteUsage(en.usage);
    trace.line({
      phase: "intake", event: enrichment ? "assume" : "retry",
      summary: enrichment
        ? `enrichment: ${enrichment.restatedGoal}${en.warnings.length ? "; " + en.warnings.join("; ") : ""}`
        : `enrichment skipped: ${en.warnings.join("; ")}`,
      outcome: enrichment ? "info" : "fail",
      ...(enrichment ? {} : { failure_class: "spec" }),
      usage: en.usage || undefined,
    });
  }

  // Intake: triage with one retry.
  let triage = null, lastErrors = [], attempts = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    budgetReason = overBudget();
    if (budgetReason) break;
    const prompt = triagePrompt(opts.question, skills, enrichment) +
      (attempt === 2 ? `\n\nYour previous reply was invalid: ${lastErrors.join("; ")}. Return corrected JSON only.` : "");
    let reply;
    try { reply = adapter.run(prompt, { model: triageModel, level: "L0", worktree: target, runDir, slice: 0, ...tierRunOptions(harnessName, "T1") }); }
    catch (e) { lastErrors = [String(e.message || e)]; attempts.push({ attempt, errors: lastErrors, raw: "" }); continue; }
    noteUsage(reply.usage);
    if (reply.pending) {
      writeFileSync(join(runDir, "INTAKE.md"), `# Intake (manual start)\n\nPrompt written to prompt-0.md. Write reply-0.txt with the triage JSON, then re-run.\n`);
      writeFileSync(join(runDir, "BRIEF.md"), blockedBriefText(opts.question, budget, level));
      writeBlockedRun(runDir, { goal: opts.question, level, reason: "manual start pending at intake", sliceName: "intake", detail: "manual start pending; prompt-0.md written" });
      trace.line({ phase: "intake", event: "end", summary: "manual start: prompt file written, reply pending", outcome: "blocked", failure_class: "harness-limit" });
      return { outcome: "blocked", runDir, reason: "manual-start pending" };
    }
    const parsed = parseJsonReply(reply.text);
    const v = validateTriage(parsed, skills);
    attempts.push({ attempt, errors: v.errors, raw: redact(reply.text).slice(0, 2000), usage: reply.usage });
    trace.line({ phase: "intake", event: attempt === 1 ? "assume" : "retry", summary: `triage attempt ${attempt}` + (v.errors.length ? ": " + v.errors.join("; ") : " accepted"), outcome: v.errors.length ? "fail" : "pass", ...(v.errors.length ? { failure_class: "spec" } : {}), usage: reply.usage || undefined });
    if (!v.errors.length) { triage = v.value; triage._warnings = v.warnings; break; }
    lastErrors = v.errors;
  }
  if (!triage) {
    const unknownSkills = [...new Set(attempts.flatMap((a) => a.errors.flatMap((e) => [...String(e).matchAll(/unknown skill in chain: (\S+)/g)].map((m) => m[1]))))];
    const gapIds = unknownSkills.map((s) => writeGapRow(target, `skill ${s} requested by triage`, `runs/${runId}`));
    writeFileSync(join(runDir, "INTAKE.md"), `# Intake blocked\n\n## Question\n\n${opts.question}\n\n## Attempts\n\n` +
      attempts.map((a) => `### Attempt ${a.attempt}\nErrors: ${a.errors.join("; ")}\n\n\`\`\`\n${a.raw}\n\`\`\`\n`).join("\n") +
      (gapIds.length ? `\n## Gaps\n\n${gapIds.map((g) => `- ${g} (candidate)\n`).join("")}` : "") +
      (budgetReason ? `\n## Budget\n\nbudget cap: ${budgetReason}\n` : ""));
    writeFileSync(join(runDir, "BRIEF.md"), blockedBriefText(opts.question, budget, level));
    writeBlockedRun(runDir, { goal: opts.question, level, reason: budgetReason ? `budget cap at intake: ${budgetReason}` : "blocked at intake after 2 invalid triage replies", sliceName: "intake", detail: gapIds.length ? `gap ${gapIds.join(", ")} written` : (budgetReason ? `budget cap: ${budgetReason}` : "invalid triage reply after 2 attempts") });
    trace.line({ phase: "intake", event: "end", summary: "blocked at intake after 2 invalid triage replies" + (gapIds.length ? `; gaps ${gapIds.join(", ")}` : "") + (budgetReason ? `; budget cap: ${budgetReason}` : ""), outcome: "blocked", failure_class: "spec" });
    return { outcome: "blocked", runDir, reason: budgetReason ? `budget cap: ${budgetReason}` : "invalid triage reply", attempts };
  }
  if (opts.tier && opts.tier !== triage.tier) {
    trace.line({ phase: "intake", event: "assume", summary: `tier override ${triage.tier} -> ${opts.tier}`, outcome: "info", extra: { requestedTier: opts.tier } });
    triage = { ...triage, tier: opts.tier };
  }

  const effLevel = opts.level || triage.level || "L1";
  const briefPath = join(runDir, "BRIEF.md");
  writeFileSync(briefPath, briefText({ ...triage, level: effLevel }, opts.question, budget));
  trace.line({ phase: "intake", event: "assume", summary: `route ${triage.route}, tier ${triage.tier}, type ${triage.type}${triage._warnings.length ? "; " + triage._warnings.join("; ") : ""}`, outcome: "info", extra: { tier: triage.tier, route: triage.route, ...tierRunOptions(harnessName === "stub" ? "opencode" : harnessName, triage.tier) } });

  if (triage.needsOwner && !opts.allowOwnerDecision) {
    writeGatesRun(runDir, {
      goal: triage.goal, type: triage.type, level: effLevel, reportOutcome: "candidate",
      slices: [{ n: 1, group: "G1", role: "reader", name: "decision", files: "-", check: "owner approval", status: "blocked", evidence: "needsOwner: awaiting decision owner (knowledge/delegation.md)" }],
      gates: [
        { gate: "plan", result: "pass", evidence: "brief has exit test" },
        { gate: "protection", result: "pass", evidence: "no writes made at candidate stop" },
        { gate: "evidence", result: "pending", evidence: "-" },
        { gate: "second-opinion", result: "pending", evidence: "-" },
        { gate: "report", result: "pass", evidence: "REPORT.md written (candidate)" },
      ],
    });
    trace.line({ phase: "report", event: "end", summary: "candidate: decision owner approval required", outcome: "blocked", failure_class: "spec" });
    return { outcome: "candidate", runDir, triage };
  }

  if (triage.kind === "answer") {
    writeAnswerRun(runDir, triage, opts.question);
    trace.line({ phase: "report", event: "end", summary: "answer written with citations", outcome: "pass" });
    return { outcome: "done", runDir, triage, answer: true };
  }

  if (opts.triageOnly) {
    trace.line({ phase: "report", event: "end", summary: "brief written (triage-only mode)", outcome: "pass" });
    return { outcome: "brief", runDir, triage };
  }

  // Build -> verify -> review loop, max 3 attempts (retry twice, then block).
  const wt = targetWorktree(target, runDir, `factory/${runId}`);
  const worktree = wt.dir;
  const sliceTrace = new Trace(runDir, "s1", "runner", triageModel, harnessName);
  sliceTrace.line({ phase: "build", slice: 1, event: "start", summary: "slice 1 build started", outcome: "info" });
  const allowed = triage.deliverable && !/^[a-z ]+$/i.test(triage.deliverable) ? triage.deliverable : ".";
  const effHarness = harnessName === "stub" ? "opencode" : harnessName;
  const tierList = resolveTier(effHarness, triage.tier, live);
  const nextList = resolveTier(effHarness, NEXT_TIER[triage.tier], live);
  let outcome = "blocked", lastVerify = null, lastVerdict = "block", commitSha = null, attemptsUsed = 0, lastProtection = null, protNote = "", buildModelUsed = triageModel, reviewModelUsed = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    budgetReason = overBudget();
    if (budgetReason) {
      sliceTrace.line({ phase: "build", slice: 1, event: "block", summary: `budget cap: ${budgetReason}`, outcome: "blocked", failure_class: "spec" });
      break;
    }
    attemptsUsed = attempt;
    const buildTier = attempt === 3 ? NEXT_TIER[triage.tier] : triage.tier;
    const model = attempt === 3 ? (nextList[0] || tierList[0] || triageModel) : (tierList[0] || triageModel);
    buildModelUsed = model;
    const buildPrompt = [
      "# Factory slice", `Goal: ${triage.goal}`, `Deliverable: ${triage.deliverable}`,
      "Edit only these paths: " + allowed, `Level: ${effLevel}`,
      "Skill chain:", ...triage.chain.map((s) => "\n--- skill " + s + " ---\n" + skillText(s, runDir).slice(0, 20000)),
      attempt > 1 ? (protNote || "\nPrevious attempt failed. Fix the cause; do not repeat a failed approach.") : "",
    ].join("\n");
    sliceTrace.model = model;
    const built = adapter.run(buildPrompt, { model, level: effLevel, worktree, runDir, slice: 1, ...tierRunOptions(effHarness, buildTier) });
    noteUsage(built.usage);
    if (built.pending) {
      trace.line({ phase: "build", slice: 1, event: "block", summary: "manual start pending (prompt file)", outcome: "blocked", failure_class: "harness-limit" });
      writeBlockedRun(runDir, { goal: triage.goal, type: triage.type, level: effLevel, reason: "manual start pending at build", sliceName: slugify(triage.goal), detail: "manual start pending; prompt file written" });
      if (wt.worktree) git(target, ["worktree", "remove", "--force", worktree]);
      return { outcome: "blocked", runDir, triage, reason: "manual-start pending" };
    }
    sliceTrace.line({ phase: "build", slice: 1, event: "handoff", summary: `adapter call done (attempt ${attempt})`, outcome: built.exitCode === 0 ? "info" : "fail", ...(built.exitCode !== 0 ? { failure_class: "environment" } : {}), usage: built.usage || undefined, extra: tierRunOptions(effHarness, buildTier) });
    // Protection first: diff the worktree before any model-written command runs.
    const prot = protectionCheck(worktree, { allowed, target });
    lastProtection = prot;
    if (!prot.ok) {
      captureEvidence(runDir, sliceTrace, { phase: "verify", slice: 1, label: `protection check attempt ${attempt}`, result: { status: 1, stdout: "violations:\n" + prot.violations.join("\n") + "\n", stderr: "", ms: 0 } });
      sliceTrace.line({ phase: "verify", slice: 1, event: "block", summary: `protection gate failed (attempt ${attempt}): ${prot.violations.join("; ")}`, outcome: "fail", failure_class: "model-error" });
      protNote = `\nPrevious attempt violated the protection gate: ${prot.violations.join("; ")}. Revert those files; edit only: ${allowed}.`;
      continue;
    }
    protNote = "";
    // Verify: the runner runs the exit test itself, in a minimal environment.
    const verifyResult = runShellCommand(triage.exitTest, { cwd: worktree, env: { PATH: process.env.PATH || "", HOME: process.env.HOME || "", TMPDIR: process.env.TMPDIR || tmpdir(), LANG: process.env.LANG || "C" } });
    lastVerify = captureEvidence(runDir, sliceTrace, { phase: "verify", slice: 1, label: `exit test attempt ${attempt}: ${triage.exitTest}`, result: verifyResult });
    if (verifyResult.status !== 0) {
      sliceTrace.line({ phase: "verify", slice: 1, event: "retry", summary: `exit test failed (attempt ${attempt})`, outcome: "fail", failure_class: "model-error" });
      continue;
    }
    // Review: different model, JSON verdict.
    const diffRes = git(worktree, ["diff", "--stat", "HEAD"]);
    const diffText = redact((diffRes.stdout || "") + (git(worktree, ["diff", "HEAD"]).stdout || "")).slice(0, 12000);
    const reviewPrompt = ["# Review", `Goal: ${triage.goal}`, `Exit test evidence: ${redact((verifyResult.stdout || "") + (verifyResult.stderr || "")).slice(0, 3000)}`,
      "Diff (stat + patch):", diffText, "", "Reply JSON only: {\"verdict\":\"ship|ship with notes|block\",\"summary\":\"one sentence\"}"].join("\n");
    const reviewModel = [...nextList, ...tierList, triageModel].find((m) => m && m !== model) || model;
    reviewModelUsed = reviewModel;
    const reviewTier = triage.tier === "T3" ? "T3" : NEXT_TIER[triage.tier];
    const reviewed = adapter.run(reviewPrompt, { model: reviewModel, level: "L0", worktree, runDir, slice: 1, ...tierRunOptions(effHarness, reviewTier) });
    noteUsage(reviewed.usage);
    const rv = parseJsonReply(reviewed.text);
    lastVerdict = rv?.verdict === "ship" || rv?.verdict === "ship with notes" ? rv.verdict : "block";
    sliceTrace.model = reviewModel;
    sliceTrace.line({ phase: "review", slice: 1, event: "gate", summary: `review verdict ${lastVerdict} (attempt ${attempt})`, outcome: lastVerdict === "block" ? "fail" : "pass", usage: reviewed.usage || undefined, extra: { authorModel: model, reviewerModel: reviewModel, reviewerCallModel: reviewed.model || reviewModel } });
    sliceTrace.model = model;
    if (lastVerdict !== "block") { outcome = effLevel === "L0" ? "blocked" : "done"; break; }
  }

  // Landing at L1/L2: runner-made commit in the worktree.
  let landingNote = "no commit (outcome not done)";
  if (outcome === "done") {
    if (wt.worktree && isGitRepo(worktree)) {
      const landProt = protectionCheck(worktree, { allowed, target });
      lastProtection = landProt;
      const changed = landProt.changed.filter((p) => !p.startsWith("runs/"));
      if (!landProt.ok) {
        outcome = "blocked";
        landingNote = `protection gate failed at landing: ${landProt.violations.join("; ")}`;
      } else if (changed.length) {
        git(worktree, ["add", "--", ...changed]);
        const c = git(worktree, ["commit", "-m", `factory(${triage.type}): ${triage.goal.slice(0, 72)}`]);
        const head = git(worktree, ["rev-parse", "--short", "HEAD"]);
        commitSha = (head.stdout || "").trim() || null;
        landingNote = c.status === 0 ? `commit ${commitSha}` : `commit failed: ${redact(c.stderr).slice(0, 120)}`;
        if (c.status !== 0) outcome = "blocked";
        else {
          // Land: fast-forward the target branch to the runner branch.
          const m = git(target, ["merge", "--ff-only", wt.branch]);
          if (m.status !== 0) { outcome = "blocked"; landingNote += `; ff-merge failed: ${redact(m.stderr).slice(0, 120)}`; }
          else { git(target, ["branch", "-D", wt.branch]); landingNote += ` landed ff`; }
        }
      } else landingNote = "no changes to commit";
    } else if (!wt.worktree) landingNote = "target not a git repo; no landing commit";
  }

  const evText = lastVerify ? `verify -> exit:${lastVerify.exit} ${lastVerify.out}` : "no verify run";
  const sliceStatus = outcome === "done" ? "done" : "blocked";
  const sliceEvidence = outcome === "done" ? `${evText}; review verdict: ${lastVerdict}; ${landingNote}; budget: ${budget}` : `${evText}; review verdict: ${lastVerdict}; ${landingNote}; attempts: ${attemptsUsed}; budget: ${budget}${budgetReason ? `; budget cap: ${budgetReason}` : ""}`;
  writeGatesRun(runDir, {
    goal: triage.goal, type: triage.type, level: effLevel, reportOutcome: outcome,
    slices: [{ n: 1, group: "G1", role: "writer", name: slugify(triage.goal), files: allowed, check: triage.exitTest, status: sliceStatus, evidence: sliceEvidence }],
    gates: [
      { gate: "plan", result: "pass", evidence: "brief has exit test; one slice" },
      { gate: "protection", result: lastProtection && !lastProtection.ok ? "fail" : "pass", evidence: lastProtection ? (lastProtection.ok ? `diff checked: ${lastProtection.changed.length} changed, 0 violations${lastProtection.note ? "; " + lastProtection.note : ""}` : `violations: ${lastProtection.violations.join("; ")}`) : "worktree isolated; level " + effLevel },
      { gate: "evidence", result: lastVerify?.exit === 0 ? "pass" : "fail", evidence: evText },
      { gate: "second-opinion", result: outcome === "done" ? "pass" : "fail", evidence: `author: ${harnessName}:${buildModelUsed}, reviewer: ${harnessName}:${reviewModelUsed || buildModelUsed}, verdict: ${lastVerdict}` },
      { gate: "report", result: "pass", evidence: "REPORT.md written by runner" },
    ],
  });
  sliceTrace.line({ phase: "report", slice: 1, event: "end", summary: `slice 1 ${outcome} after ${attemptsUsed} attempt(s)`, outcome: outcome === "done" ? "pass" : "blocked", ...(outcome !== "done" ? { failure_class: "model-error" } : {}) });
  trace.line({ phase: "report", event: "end", summary: `run ${outcome} (attempts ${attemptsUsed}, ${landingNote})`, outcome: outcome === "done" ? "pass" : "blocked", ...(outcome !== "done" ? { failure_class: "model-error" } : {}) });
  if (wt.worktree) git(target, ["worktree", "remove", "--force", worktree]);
  return { outcome, runDir, triage, commitSha, attempts: attemptsUsed, verify: lastVerify, verdict: lastVerdict };
}

// --------------------------------------------------------------- doctor ----
function doctorAll(adapters) {
  const names = ["opencode", "claude", "copilot", "codex", "prompt-file", "stub"];
  const rows = names.map((n) => {
    const a = adapters?.[n] || ADAPTER_FACTORIES[n]?.() || (n === "stub" ? makeStubAdapter([]) : null);
    const d = a.doctor();
    const tiers = TIERS[n] ? Object.keys(TIERS[n]).filter((k) => /^T[123]$/.test(k)).map((t) => `${t}:${resolveTier(n, t, d.modelsLikely ? knownModels(n) : null).length || "?"}`).join(" ") : "-";
    const configs = ["opencode", "claude", "copilot"].includes(n) ? "" : "";
    const unverified = !d.modelsLikely && d.present && ["claude", "copilot", "codex"].includes(n);
    const verifiedAt = TIERS.verified?.[n]?.checked;
    const verificationNote = d.modelsLikely && verifiedAt ? `models verified ${verifiedAt}` : "";
    const note = unverified ? `${d.note} (models unverified)` : [d.note, verificationNote].filter(Boolean).join(" ");
    const settings = Object.keys(TIERS.settings?.[n] || {}).map((tier) => {
      const setting = tierRunOptions(n, tier);
      return `${tier}:${setting.reasoningEffort || "default"}/${setting.context || "default"}`;
    }).join(" ");
    return { name: n, status: d.status, present: d.present, flagsOk: d.flagsOk, models: d.modelsLikely, tiers, settings, note: note.trim() };
  });
  return rows;
}

// --------------------------------------------------------------- adopt -----
function adopt(target, verifyCmd) {
  const dir = resolve(target);
  if (existsSync(join(dir, "knowledge", "adoption.md"))) return { dir, baseline: "refused - adoption.md exists", verifyExit: 1, refused: true };
  mkdirSync(join(dir, "knowledge"), { recursive: true });
  const stackBits = [];
  if (existsSync(join(dir, "package.json"))) stackBits.push("Node (package.json present)");
  if (existsSync(join(dir, "pyproject.toml"))) stackBits.push("Python (pyproject.toml)");
  if (existsSync(join(dir, "go.mod"))) stackBits.push("Go (go.mod)");
  if (existsSync(join(dir, "Cargo.toml"))) stackBits.push("Rust (Cargo.toml)");
  const stack = stackBits.length ? stackBits.join("; ") : "unknown — fill in";
  const cmd = verifyCmd || "node --version";
  const r = runShellCommand(cmd, { cwd: dir, timeoutMs: 180000 });
  const baseline = r.status === 0 ? `pass - verify exit:0` : `red - verify exit:${r.status}`;
  const isGit = existsSync(join(dir, ".git"));
  const body = [
    `# Adoption: ${basename(dir)}`, "",
    `Stack:        ${stack}`,
    `Verify:       ${cmd}`,
    `Baseline:     ${baseline} on ${runStamp()}`,
    "Protected:    none",
    `Runner:       node ${join(FACTORY_ROOT, "scripts", "factory.mjs")} (factory repo)`,
    `Tiers:        ${join(FACTORY_ROOT, "scripts", "tiers.json")} (T1/T2/T3 per harness)`,
    "Knowledge:    hand-written, this folder",
    "Tickets:      none; the brief is runs/<id>/BRIEF.md",
    `VCS:          ${isGit ? "git" : "none"}`,
    `Checker:      node ${join(FACTORY_ROOT, "scripts", "check-run.mjs")} (factory repo)`,
    "Exclude:      none", "",
  ].join("\n");
  writeFileSync(join(dir, "knowledge", "adoption.md"), body);
  const delegationSrc = join(FACTORY_ROOT, "knowledge", "delegation.md");
  if (!existsSync(join(dir, "knowledge", "delegation.md")) && existsSync(delegationSrc)) {
    writeFileSync(join(dir, "knowledge", "delegation.md"), readFileSync(delegationSrc, "utf8"));
  }
  const agentsPath = join(dir, "AGENTS.md");
  const pointer = "\n\n## Factory runner\n\nUnattended runs use the factory runner and skills. The decision owner is named in `knowledge/delegation.md`.\n";
  if (!existsSync(agentsPath)) writeFileSync(agentsPath, "# Agents" + pointer);
  else if (!readFileSync(agentsPath, "utf8").includes("Factory runner")) appendFileSync(agentsPath, pointer);
  return { dir, baseline, verifyExit: r.status };
}

// --------------------------------------------------------------- explain ---
function explain(runDir) {
  const dir = resolve(runDir);
  const traceDir = join(dir, "trace");
  if (!existsSync(traceDir)) return { text: `no trace folder in ${dir}`, found: false };
  const lines = [];
  for (const f of readdirSync(traceDir).filter((x) => x.endsWith(".jsonl")).sort()) {
    for (const line of readFileSync(join(traceDir, f), "utf8").split("\n").filter(Boolean)) {
      try { lines.push({ file: f, ...JSON.parse(line) }); } catch { /* skip bad line */ }
    }
  }
  const idx = lines.findIndex((l) => l.outcome === "fail" || l.outcome === "blocked");
  if (idx < 0) return { text: `no failure in ${lines.length} trace line(s)`, found: false };
  const hit = lines[idx];
  const out = [
    `first failure: ${hit.file} seq ${hit.seq} [${hit.phase}/${hit.event}] ${hit.summary}`,
    `failure_class: ${hit.failure_class || "unclassified"}`,
    ...lines.slice(Math.max(0, idx - 2), idx).map((l) => `before: seq ${l.seq} ${l.event} ${l.summary}`),
  ];
  if (hit.evidence?.out) {
    const ev = join(dir, hit.evidence.out);
    out.push(existsSync(ev) ? `evidence ${hit.evidence.out} (exit ${hit.evidence.exit}):\n${readFileSync(ev, "utf8").slice(0, 1200)}` : `evidence ${hit.evidence.out}: not present (local file, not committed)`);
  }
  return { text: out.join("\n"), found: true };
}

// ----------------------------------------------------------------- eval ----
function traceUsage(runDir) {
  const p = join(runDir, "trace", "run.jsonl");
  if (!existsSync(p)) return { in: 0, out: 0, retries: 0, unmeasured: 0 };
  let inn = 0, out = 0, retries = 0, unmeasured = 0;
  for (const line of readFileSync(p, "utf8").split("\n").filter(Boolean)) {
    try {
      const o = JSON.parse(line);
      if (o.usage) { inn += o.usage.in || 0; out += o.usage.out || 0; if (o.usage.costUsd === "unmeasured") unmeasured++; }
      if (o.event === "retry") retries++;
    } catch { /* skip */ }
  }
  return { in: inn, out, retries, unmeasured };
}
function evalGolden(opts = {}) {
  const goldenPath = join(FACTORY_ROOT, "evals", "golden.json");
  const goldenAll = loadJson(goldenPath);
  if (!goldenAll) throw new Error("evals/golden.json missing");
  const golden = opts.only ? goldenAll.filter((e) => e.id === opts.only) : goldenAll;
  if (!golden.length) throw new Error(`eval: no golden entry with id ${opts.only}`);
  const harness = opts.live ? (opts.harness || "opencode") : "stub";
  const model = opts.live ? (opts.model || resolveTier(harness, "T1", knownModels(harness))[0] || null) : null;
  if (opts.live && !model) throw new Error(`eval: no T1 model resolved for harness ${harness} (run factory doctor)`);
  const results = [];
  for (const entry of golden) {
    const target = mkdtempSync(join(tmpdir(), "factory-eval-"));
    // Real runs happen in git repos; eval targets match that condition.
    spawnSync("git", ["init", "-q"], { cwd: target });
    spawnSync("git", ["config", "user.email", "fixture@example.invalid"], { cwd: target });
    spawnSync("git", ["config", "user.name", "Fixture"], { cwd: target });
    writeFileSync(join(target, "README.md"), "# eval fixture\n");
    spawnSync("git", ["add", "-A"], { cwd: target });
    spawnSync("git", ["commit", "-qm", "init"], { cwd: target });
    const startedMs = Date.now();
    try {
      let adapter, live = null;
      if (opts.live) {
        const base = ADAPTER_FACTORIES[harness]?.();
        if (!base) throw new Error(`eval: unknown harness ${harness}`);
        adapter = { ...base, run(prompt, o) { return base.run(prompt, { ...o, model }); } };
        live = knownModels(harness);
      } else {
        adapter = makeStubAdapter(entry.stubReply || []);
      }
      const r = runJob({ target, question: entry.question, adapter, harness, liveModels: live, model: model || undefined, triageOnly: true, enrich: !!opts.enrich, slug: entry.id });
      const t = r.triage || {};
      let fm = 0, ft = 0;
      for (const k of ["kind", "tier", "type"]) if (entry.expect[k] !== undefined) { ft++; if (t[k] === entry.expect[k]) fm++; }
      if (entry.expect.outcome !== undefined) { ft++; if (r.outcome === entry.expect.outcome) fm++; }
      const accepted = r.outcome === "brief" || r.outcome === "done" || r.outcome === "candidate";
      const pass = accepted && fm === ft;
      const u = traceUsage(r.runDir);
      results.push({ id: entry.id, pass, accepted, outcome: r.outcome, tier: t.tier || null, fields: `${fm}/${ft}`, in: u.in, out: u.out, retries: u.retries, unmeasured: u.unmeasured || 0, ms: Date.now() - startedMs, runDir: r.runDir });
      rmSync(target, { recursive: true, force: true });
    } catch (e) {
      results.push({ id: entry.id, pass: false, accepted: false, outcome: "error", tier: null, fields: "0/0", in: 0, out: 0, retries: 0, ms: Date.now() - startedMs, error: String(e.message || e) });
      rmSync(target, { recursive: true, force: true });
    }
  }
  const totals = {
    harness, model: model || "stub",
    accepted: results.filter((x) => x.accepted).length,
    pass: results.filter((x) => x.pass).length,
    total: results.length,
    in: results.reduce((a, x) => a + x.in, 0),
    out: results.reduce((a, x) => a + x.out, 0),
    retries: results.reduce((a, x) => a + x.retries, 0),
    unmeasured: results.reduce((a, x) => a + (x.unmeasured || 0), 0),
    ms: results.reduce((a, x) => a + x.ms, 0),
  };
  if (opts.reportDir) {
    mkdirSync(opts.reportDir, { recursive: true });
    writeFileSync(join(opts.reportDir, "eval-report.json"), JSON.stringify({ generated: nowTs(), totals, results: results.map(({ runDir, ...x }) => x) }, null, 2) + "\n");
  }
  return { results, totals, reportDir: opts.reportDir || null };
}

// ---------------------------------------------------------------- check ----
const fixtureDirs = [];
function tmpGitRepo() {
  const dir = mkdtempSync(join(tmpdir(), "factory-fixture-"));
  fixtureDirs.push(dir);
  spawnSync("git", ["init", "-q"], { cwd: dir });
  spawnSync("git", ["config", "user.email", "fixture@example.invalid"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "Fixture"], { cwd: dir });
  writeFileSync(join(dir, "README.md"), "# fixture\n");
  spawnSync("git", ["add", "-A"], { cwd: dir });
  spawnSync("git", ["commit", "-qm", "init"], { cwd: dir });
  return dir;
}
const TRIAGE_ARTEFACT = { goal: "add the marker file", kind: "artefact", type: "feature", chain: ["implementing-changes", "verifying-changes"], route: "table", tier: "T2", level: "L1", exitTest: "test -f marker.txt", deliverable: "marker.txt" };
const TRIAGE_ANSWER = { goal: "explain the trace format", kind: "answer", type: "docs", chain: ["exploring-codebase"], route: "table", tier: "T1", answer: "Each event is one JSON line with seq, phase, outcome and evidence hash. See the tracing skill for the full field list and rules.", evidence: ["skills/tracing-runs/SKILL.md:71"] };

function runFixtures() {
  const problems = [];
  const check = (label, cond, extra = "") => { if (!cond) { problems.push(label); console.error(`factory --check: FAIL ${label} ${extra}`); } };
  const root = mkdtempSync(join(tmpdir(), "factory-check-"));
  try {
    // S2a: valid artefact triage writes a brief (triage-only)
    let dir = join(root, "a"); mkdirSync(dir, { recursive: true });
    let r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: TRIAGE_ARTEFACT }]), harness: "stub", liveModels: null, triageOnly: true, slug: "a" });
    check("S2a valid triage writes brief", r.outcome === "brief" && existsSync(join(r.runDir, "BRIEF.md")), r.outcome);

    // S2b: invalid JSON twice blocks at intake
    dir = join(root, "b"); mkdirSync(dir, { recursive: true });
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ text: "not json" }, { text: "still not json" }]), harness: "stub", liveModels: null, slug: "b" });
    check("S2b invalid JSON blocks at intake", r.outcome === "blocked" && existsSync(join(r.runDir, "INTAKE.md")), r.outcome);

    // S2c: bad tier, then corrected reply passes on retry
    dir = join(root, "c"); mkdirSync(dir, { recursive: true });
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: { ...TRIAGE_ARTEFACT, tier: "T9" } }, { reply: TRIAGE_ARTEFACT }]), harness: "stub", liveModels: null, triageOnly: true, slug: "c" });
    check("S2c invalid field retries then passes", r.outcome === "brief", r.outcome);

    // S2d: answer without evidence blocks
    dir = join(root, "d"); mkdirSync(dir, { recursive: true });
    const noEvidence = { ...TRIAGE_ANSWER }; delete noEvidence.evidence;
    r = runJob({ target: dir, question: "explain trace", adapter: makeStubAdapter([{ reply: noEvidence }, { reply: noEvidence }]), harness: "stub", liveModels: null, slug: "d" });
    check("S2d answer without evidence blocks", r.outcome === "blocked", r.outcome);

    // S2e: answer with evidence writes ANSWER.md and passes check-run
    dir = join(root, "e"); mkdirSync(dir, { recursive: true });
    r = runJob({ target: dir, question: "explain trace", adapter: makeStubAdapter([{ reply: TRIAGE_ANSWER }]), harness: "stub", liveModels: null, slug: "e" });
    const cr = spawnSync(process.execPath, [join(FACTORY_ROOT, "scripts", "check-run.mjs"), r.runDir], { encoding: "utf8" });
    check("S2e answer run passes checker", r.outcome === "done" && cr.status === 0, `${r.outcome} checker:${cr.status} ${cr.stdout} ${cr.stderr}`);

    // S2f: empty chain is repaired by kind (live OpenCode triage returned [])
    dir = join(root, "f"); mkdirSync(dir, { recursive: true });
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: { ...TRIAGE_ARTEFACT, chain: [] } }]), harness: "stub", liveModels: null, triageOnly: true, slug: "f" });
    check("S2f empty chain defaults by kind", r.outcome === "brief" && r.triage.chain[0] === "implementing-changes", r.outcome);

    // S2g: answer evidence in prose (no path:line) blocks
    dir = join(root, "g2"); mkdirSync(dir, { recursive: true });
    const proseEvidence = { ...TRIAGE_ANSWER, evidence: ["read the marker file, line one matched"] };
    r = runJob({ target: dir, question: "explain trace", adapter: makeStubAdapter([{ reply: proseEvidence }, { reply: proseEvidence }]), harness: "stub", liveModels: null, slug: "g2" });
    check("S2g prose evidence blocks", r.outcome === "blocked", r.outcome);

    // S2h: enrichment draft reaches triage and lands in the trace
    dir = join(root, "h"); mkdirSync(dir, { recursive: true });
    const enrichReply = { restatedGoal: "create marker.txt with the line ok", deliverableGuess: "marker.txt", constraints: ["single line ok"], unknowns: [] };
    const stubH = makeStubAdapter([{ reply: enrichReply }, { reply: TRIAGE_ARTEFACT }]);
    r = runJob({ target: dir, question: "add marker.txt with ok inside", adapter: stubH, harness: "stub", liveModels: null, triageOnly: true, enrich: true, slug: "h" });
    const traceH = readFileSync(join(r.runDir, "trace", "run.jsonl"), "utf8");
    check("S2h enrichment feeds triage", r.outcome === "brief" && stubH.calls.length === 2 && stubH.calls[1].promptTail.includes("pre-triage draft") && traceH.includes("enrichment:"), r.outcome);

    // S2i: invalid enrichment never blocks; triage proceeds on the original
    dir = join(root, "i"); mkdirSync(dir, { recursive: true });
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ text: "not json" }, { reply: TRIAGE_ARTEFACT }]), harness: "stub", liveModels: null, triageOnly: true, enrich: true, slug: "i" });
    check("S2i invalid enrichment proceeds on original", r.outcome === "brief", r.outcome);

    // S3: adapter command construction contains the resolved model
    for (const [name, model] of [["opencode", "opencode-go/glm-5.3-flash#low"], ["claude", "haiku"], ["copilot", "gpt-6-luna"]]) {
      const a = ADAPTER_FACTORIES[name]();
      const c = a.buildCommand("prompt", { model, level: "L1", worktree: root });
      check(`S3 ${name} command carries model`, c.args.join(" ").includes(model) && c.cmd.length > 0, c.display);
    }
    const shell = posixShell();
    check("S3 platform shell resolves", !!shell.cmd, JSON.stringify(shell));
    const shellCheck = runShellCommand("test -f scripts/tiers.json", { cwd: FACTORY_ROOT });
    check("S3 platform shell runs POSIX exit test", shellCheck.status === 0, shellCheck.stderr || `exit ${shellCheck.status}`);
    check("S3 prompt-file adapter is manual", makePromptFileAdapter().doctor().status === "manual");
    dir = join(root, "tier-override"); mkdirSync(dir, { recursive: true });
    const tierOverride = { ...TRIAGE_ARTEFACT, tier: "T1" };
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: tierOverride }]), harness: "stub", liveModels: null, triageOnly: true, tier: "T3", slug: "tier-override" });
    check("S3 explicit tier overrides triage", r.outcome === "brief" && r.triage.tier === "T3" && readFileSync(join(r.runDir, "BRIEF.md"), "utf8").includes("Tier:        T3 deep"), r.outcome);

    // S3E: CLI main runs when invoked through a symlinked path (tmp dirs and
    // harness skill links resolve through symlinks on macOS and Windows)
    const linkPath = join(root, "factory-link.mjs");
    try { symlinkSync(join(FACTORY_ROOT, "scripts", "factory.mjs"), linkPath); } catch { /* platform without symlink rights: skip */ }
    if (existsSync(linkPath)) {
      const viaLink = spawnSync(process.execPath, [linkPath, "doctor"], { encoding: "utf8", timeout: 120000 });
      check("S3E main runs via symlinked path", viaLink.status === 0 && (viaLink.stdout || "").includes("doctor:"), String(viaLink.status));
    }

    // S4g: full loop pass -> done, commit exists, checker passes
    dir = tmpGitRepo();
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: TRIAGE_ARTEFACT }, { reply: { done: true }, writeFiles: { "marker.txt": "ok\n" } }, { reply: { verdict: "ship", summary: "marker present" } }]), harness: "stub", liveModels: null, slug: "g" });
    const log = spawnSync("git", ["log", "--oneline"], { cwd: dir, encoding: "utf8" });
    const crg = spawnSync(process.execPath, [join(FACTORY_ROOT, "scripts", "check-run.mjs"), r.runDir], { encoding: "utf8" });
    check("S4g full loop done with commit", r.outcome === "done" && !!r.commitSha && (log.stdout || "").includes("factory(feature)"), `${r.outcome} ${r.commitSha}`);
    check("S4g produced run passes checker", crg.status === 0, crg.stdout + crg.stderr);
    check("S4g explain finds no failure", explain(r.runDir).found === false);

    // S4h: failing exit test -> 3 attempts -> blocked; explain names the class
    dir = tmpGitRepo();
    const failTriage = { ...TRIAGE_ARTEFACT, exitTest: "test -f never.txt" };
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: failTriage }, { reply: {} }, { reply: {} }, { reply: {} }]), harness: "stub", liveModels: null, slug: "h" });
    const ex = explain(r.runDir);
    check("S4h failing loop blocks after retries", r.outcome === "blocked" && r.attempts === 3, `${r.outcome} attempts=${r.attempts}`);
    check("S4h explain shows model-error", ex.found && ex.text.includes("model-error"), ex.text.slice(0, 200));

    // S3L: level flags per harness (L0 read-only, L1 edit-local)
    const levelCases = [
      ["claude", "L0", (a) => a.includes("--permission-mode") && a.includes("plan") && a.includes("--disallowedTools")],
      ["claude", "L1", (a) => a.includes("--permission-mode") && a.includes("acceptEdits")],
      ["copilot", "L0", (a) => a.includes("--deny-tool") && !a.includes("--allow-all-tools")],
      ["copilot", "L1", (a) => a.includes("--allow-all-tools")],
      ["codex", "L0", (a) => a.includes("read-only")],
      ["opencode", "L0", (a) => a.includes("--agent") && a.includes("plan")],
    ];
    for (const [name, lvl, ok] of levelCases) {
      const a = ADAPTER_FACTORIES[name]();
      const c = a.buildCommand("prompt", { model: "m", level: lvl, worktree: root });
      check(`S3L ${name} ${lvl} level flags`, ok(c.args.join(" ")), c.args.join(" "));
    }

    // S4i: build writes outside the deliverable and onto a protected path ->
    // protection gate fails, exit test never runs, nothing lands.
    dir = tmpGitRepo();
    mkdirSync(join(dir, "knowledge"), { recursive: true });
    writeFileSync(join(dir, "knowledge", "adoption.md"), "# Adoption\n\nStack: test\nProtected:    secrets.txt\n");
    spawnSync("git", ["add", "-A"], { cwd: dir });
    spawnSync("git", ["commit", "-qm", "adoption"], { cwd: dir });
    const badWrite = { reply: {}, writeFiles: { "marker.txt": "ok\n", "secrets.txt": "x\n", "other.txt": "y\n" } };
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: { ...TRIAGE_ARTEFACT, exitTest: "test -f marker.txt" } }, badWrite, badWrite, badWrite]), harness: "stub", liveModels: null, slug: "prot" });
    const runMd = readFileSync(join(r.runDir, "RUN.md"), "utf8");
    const sliceTraceText = readFileSync(join(r.runDir, "trace", "s1.jsonl"), "utf8");
    check("S4i protection violation blocks run", r.outcome === "blocked" && !r.commitSha, `${r.outcome} commit=${r.commitSha}`);
    check("S4i protection gate fails in RUN.md", /\| protection \| fail \|/.test(runMd) && runMd.includes("secrets.txt"), runMd.split("\n").find((l) => l.includes("protection")) || "");
    check("S4i exit test never ran", !sliceTraceText.includes("exit test attempt"), "");
    check("S4i nothing landed in target", !existsSync(join(dir, "marker.txt")) && !existsSync(join(dir, "secrets.txt")), "");

    // S4j: attempt 3 escalates to the NEXT tier first model
    dir = tmpGitRepo();
    const stubJ = makeStubAdapter([{ reply: { ...TRIAGE_ARTEFACT, tier: "T1", exitTest: "test -f never.txt" } }, { reply: {} }, { reply: {} }, { reply: {} }]);
    r = runJob({ target: dir, question: "add marker", adapter: stubJ, harness: "stub", liveModels: null, slug: "esc" });
    check("S4j attempt 3 uses next tier model", r.outcome === "blocked" && stubJ.calls[3]?.model === resolveTier("opencode", "T2", null)[0], JSON.stringify(stubJ.calls.map((c) => c.model)));

    // S4k: turn budget cap stops the run before the build call
    dir = tmpGitRepo();
    const stubK = makeStubAdapter([{ reply: TRIAGE_ARTEFACT }, { reply: { done: true }, writeFiles: { "marker.txt": "ok\n" } }, { reply: { verdict: "ship" } }]);
    r = runJob({ target: dir, question: "add marker", adapter: stubK, harness: "stub", liveModels: null, budget: "1 tool calls", slug: "bud" });
    check("S4k budget cap blocks before build", r.outcome === "blocked" && stubK.calls.length === 1 && readFileSync(join(r.runDir, "RUN.md"), "utf8").includes("budget cap"), `${r.outcome} calls=${stubK.calls.length}`);

    // S4l: candidate skill discovered from runs/<id>/skills; unknown skill writes a gap row
    dir = join(root, "cand"); mkdirSync(dir, { recursive: true });
    const candRunDir = join(dir, "runs", `${runStamp()}-cand`);
    mkdirSync(join(candRunDir, "skills", "my-skill"), { recursive: true });
    writeFileSync(join(candRunDir, "skills", "my-skill", "SKILL.md"), "---\nname: my-skill\ndescription: Candidate proof skill. Use when a fixture needs it.\n---\n# my-skill\n");
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: { ...TRIAGE_ARTEFACT, chain: ["my-skill", "verifying-changes"] } }]), harness: "stub", liveModels: null, triageOnly: true, slug: "cand" });
    check("S4l candidate skill accepted", r.outcome === "brief", r.outcome);
    dir = join(root, "gapx"); mkdirSync(dir, { recursive: true });
    const gapTriage = { ...TRIAGE_ARTEFACT, chain: ["nope-skill", "verifying-changes"] };
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: gapTriage }, { reply: gapTriage }]), harness: "stub", liveModels: null, slug: "gapx" });
    const gapsText = existsSync(join(dir, "knowledge", "gaps.md")) ? readFileSync(join(dir, "knowledge", "gaps.md"), "utf8") : "";
    check("S4l unknown skill writes candidate gap", r.outcome === "blocked" && gapsText.includes("nope-skill") && gapsText.includes("candidate"), gapsText.slice(0, 200));

    // S4m: blocked intake and manual paths write checker-valid records
    dir = join(root, "blk"); mkdirSync(dir, { recursive: true });
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ text: "x" }, { text: "y" }]), harness: "stub", liveModels: null, slug: "blk" });
    const crm = spawnSync(process.execPath, [join(FACTORY_ROOT, "scripts", "check-run.mjs"), r.runDir], { encoding: "utf8" });
    check("S4m intake-blocked passes checker", r.outcome === "blocked" && crm.status === 0 && existsSync(join(r.runDir, "BRIEF.md")) && existsSync(join(r.runDir, "RUN.md")) && existsSync(join(r.runDir, "REPORT.md")), `${r.outcome} checker:${crm.status} ${crm.stdout} ${crm.stderr}`);
    dir = join(root, "man"); mkdirSync(dir, { recursive: true });
    r = runJob({ target: dir, question: "add marker", adapter: makePromptFileAdapter(), harness: "prompt-file", liveModels: null, slug: "man" });
    const crman = spawnSync(process.execPath, [join(FACTORY_ROOT, "scripts", "check-run.mjs"), r.runDir], { encoding: "utf8" });
    check("S4m manual-pending passes checker", r.outcome === "blocked" && crman.status === 0 && existsSync(join(r.runDir, "BRIEF.md")), `${r.outcome} checker:${crman.status} ${crman.stdout} ${crman.stderr}`);

    // S4n: usage reads unmeasured; reviewer model differs from build model, real IDs recorded
    dir = tmpGitRepo();
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: TRIAGE_ARTEFACT }, { reply: { done: true }, writeFiles: { "marker.txt": "ok\n" } }, { reply: { verdict: "ship", summary: "ok" } }]), harness: "stub", liveModels: null, slug: "ids" });
    const traceLines = readFileSync(join(r.runDir, "trace", "run.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const opLine = readFileSync(join(r.runDir, "RUN.md"), "utf8").split("\n").find((l) => l.includes("second-opinion")) || "";
    const buildModel = resolveTier("opencode", "T2", null)[0], reviewModelExp = resolveTier("opencode", "T3", null)[0];
    check("S4n usage unmeasured in trace", traceLines.every((l) => l.usage && l.usage.costUsd === "unmeasured"), JSON.stringify(traceLines[0]?.usage));
    check("S4n reviewer differs and IDs recorded", opLine.includes(`author: stub:${buildModel}`) && opLine.includes(`reviewer: stub:${reviewModelExp}`) && buildModel !== reviewModelExp, opLine);

    // S3C: Copilot flags precede -p <prompt>; Claude prompt sits right after -p
    const cop = ADAPTER_FACTORIES.copilot().buildCommand("prompt", { model: "m", level: "L1", worktree: root, reasoningEffort: "max", context: "long_context" });
    check("S3C copilot arg order", cop.args[cop.args.length - 2] === "-p" && cop.args[cop.args.length - 1] === "prompt" && cop.args.indexOf("--add-dir") < cop.args.indexOf("-p"), cop.args.join(" "));
    check("S3C copilot tier settings", cop.args.includes("--reasoning-effort") && cop.args.includes("max") && cop.args.includes("--context") && cop.args.includes("long_context"), cop.args.join(" "));
    const cla = ADAPTER_FACTORIES.claude().buildCommand("prompt", { model: "m", level: "L1", worktree: root });
    check("S3C claude prompt after -p", cla.args[cla.args.indexOf("-p") + 1] === "prompt", cla.args.join(" "));

    // S4o: existing run folder is never reused
    dir = join(root, "dup"); mkdirSync(dir, { recursive: true });
    const dupDir = join(dir, "runs", `${runStamp()}-dup`);
    mkdirSync(dupDir, { recursive: true }); writeFileSync(join(dupDir, "sentinel.txt"), "keep\n");
    r = runJob({ target: dir, question: "add marker", adapter: makeStubAdapter([{ reply: TRIAGE_ARTEFACT }]), harness: "stub", liveModels: null, triageOnly: true, slug: "dup" });
    check("S4o run id unique, sentinel kept", r.runDir !== dupDir && readFileSync(join(dupDir, "sentinel.txt"), "utf8") === "keep\n", r.runDir);

    // Recorded Copilot probes cover every configured tier; doctor still marks
    // harnesses without a live or verified list as unverified.
    const copilotModels = verifiedModels("copilot");
    const configuredCopilot = ["T1", "T2", "T3"].flatMap((tier) => TIERS.copilot[tier]);
    check("S3D Copilot tier IDs are verified", copilotModels && configuredCopilot.every((m) => copilotModels.has(m)), [...configuredCopilot].join(" "));
    const docRow = doctorAll().find((x) => x.name === "claude");
    check("S3D doctor marks claude unverified", docRow.note.includes("unverified") || docRow.status === "missing", docRow.note);
    dir = join(root, "adopt2"); mkdirSync(dir, { recursive: true });
    adopt(dir, "node --version");
    appendFileSync(join(dir, "knowledge", "adoption.md"), "\nSENTINEL\n");
    const ad2 = adopt(dir, "node --version");
    check("S5b adopt refuses overwrite", ad2.refused === true && readFileSync(join(dir, "knowledge", "adoption.md"), "utf8").includes("SENTINEL"), JSON.stringify(ad2));
    const evRep = evalGolden({ reportDir: join(root, "evalrep") });
    check("S6r eval report lands in evidence", evRep.totals.total >= 10 && existsSync(join(root, "evalrep", "eval-report.json")), "");

    // S5: adopt writes adoption + delegation + pointer, baseline recorded
    dir = join(root, "adopt"); mkdirSync(dir, { recursive: true });
    const ad = adopt(dir, "node --version");
    check("S5 adopt writes files with baseline", ad.verifyExit === 0 && existsSync(join(dir, "knowledge", "adoption.md")) && existsSync(join(dir, "knowledge", "delegation.md")) && existsSync(join(dir, "AGENTS.md")), ad.baseline);
    check("S5 adopt records absolute factory paths", readFileSync(join(dir, "knowledge", "adoption.md"), "utf8").includes(join(FACTORY_ROOT, "scripts", "factory.mjs")), "");

    // S6: golden eval, stub mode
    const ev = evalGolden();
    check("S6 golden eval all pass", ev.results.every((x) => x.pass) && ev.results.length >= 10, JSON.stringify(ev.results.filter((x) => !x.pass)));

    // S8: needsOwner ends candidate, checker accepts the candidate report
    dir = tmpGitRepo();
    const designTriage = { goal: "choose the database", kind: "artefact", type: "composed", chain: ["designing-architecture"], route: "composed", tier: "T3", level: "L1", exitTest: "true", deliverable: "docs/design.md", needsOwner: true };
    r = runJob({ target: dir, question: "which database should we use?", adapter: makeStubAdapter([{ reply: designTriage }]), harness: "stub", liveModels: null, slug: "k" });
    const crk = spawnSync(process.execPath, [join(FACTORY_ROOT, "scripts", "check-run.mjs"), r.runDir], { encoding: "utf8" });
    check("S8 needsOwner ends candidate", r.outcome === "candidate" && crk.status === 0, `${r.outcome} checker:${crk.status} ${crk.stdout} ${crk.stderr}`);
  } catch (e) {
    problems.push("exception: " + (e.stack || e));
    console.error("factory --check: FAIL exception", e);
  } finally {
    rmSync(root, { recursive: true, force: true });
    for (const d of fixtureDirs.splice(0)) rmSync(d, { recursive: true, force: true });
  }
  if (!problems.length) console.log("factory --check: ok - S2/S3/S4/S5/S6/S8 fixtures pass");
  return problems.length ? 1 : 0;
}

// ----------------------------------------------------------------- main ----
function main(argv) {
  const cmd = argv[0];
  const rest = argv.slice(1);
  const flag = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
  if (cmd === "--check") return runFixtures();
  if (cmd === "doctor") {
    const rows = doctorAll();
    for (const r of rows) console.log(`${r.name.padEnd(12)} ${r.status.padEnd(8)} present=${r.present} flags=${r.flagsOk} models=${r.models ?? "?"} tiers[${r.tiers}]${r.settings ? ` settings[${r.settings}]` : ""} ${r.note}`.slice(0, 240));
    const configFiles = [".github/muse-instructions.md", ".github/agents/factory-t1.md", ".github/agents/factory-t2.md", ".github/agents/factory-t3.md", ".claude/settings.json", ".codex/config.toml", "opencode.jsonc", "scripts/tiers.json", "scripts/job-types.json"];
    const missing = configFiles.filter((f) => !existsSync(join(FACTORY_ROOT, f)));
    console.log(missing.length ? `configs: MISSING ${missing.join(", ")}` : `configs: ${configFiles.length}/${configFiles.length} present in factory repo`);
    const anyReady = rows.some((r) => r.status === "ready" || r.status === "manual");
    console.log(anyReady ? "doctor: ok - at least one harness usable" : "doctor: no usable harness (install opencode, claude or copilot)");
    return anyReady ? 0 : 1;
  }
  if (cmd === "adopt") {
    const target = rest.find((a) => !a.startsWith("--")) || ".";
    const r = adopt(target, flag("--verify"));
    console.log(`adopt: ${r.dir} baseline=${r.baseline}`);
    return r.verifyExit === 0 ? 0 : 1;
  }
  if (cmd === "explain") {
    const dir = rest.find((a) => !a.startsWith("--"));
    if (!dir) { console.error("usage: factory.mjs explain <runDir>"); return 2; }
    const r = explain(dir);
    console.log(r.text);
    return 0;
  }
  if (cmd === "eval") {
    const live = rest.includes("--live");
    const harness = flag("--harness") || (live ? "opencode" : "stub");
    const model = flag("--model");
    const only = flag("--only");
    if (!live && harness !== "stub") { console.error("eval: live harness eval needs --live (spends model quota); stub is the CI default"); return 2; }
    if (live) {
      const a = ADAPTER_FACTORIES[harness]?.();
      if (!a) { console.error(`eval: unknown harness ${harness}`); return 2; }
      const d = a.doctor();
      if (d.status === "missing") { console.error(`eval: harness CLI missing or unusable: ${harness} (run factory doctor)`); return 1; }
    }
    let out;
    let reportDir = join(FACTORY_ROOT, "runs", `${runStamp()}-eval-${harness}`, "evidence");
    for (let n = 2; existsSync(reportDir); n++) reportDir = join(FACTORY_ROOT, "runs", `${runStamp()}-eval-${harness}-${n}`, "evidence");
    try { out = evalGolden({ live, harness, model, only, enrich: rest.includes("--enrich"), reportDir }); }
    catch (e) { console.error("eval: " + e.message); return 1; }
    if (rest.includes("--json")) {
      console.log(JSON.stringify({ totals: out.totals, results: out.results.map(({ runDir, ...x }) => x) }, null, 2));
    } else {
      for (const x of out.results) console.log(`${x.pass ? "pass" : "FAIL"} ${x.id} outcome=${x.outcome} tier=${x.tier ?? "-"} fields=${x.fields} in=${x.in} out=${x.out} retries=${x.retries} ${(x.ms / 1000).toFixed(1)}s${x.error ? " error=" + x.error : ""}`);
      console.log(`eval: ${out.totals.pass}/${out.totals.total} full pass, ${out.totals.accepted}/${out.totals.total} accepted, model=${out.totals.model}, in=${out.totals.in} out=${out.totals.out} retries=${out.totals.retries} wall=${(out.totals.ms / 1000).toFixed(0)}s`);
    }
    return out.results.every((x) => x.accepted) ? 0 : 1;
  }
  if (cmd === "run") {
    const questionParts = rest.filter((a, i) => !a.startsWith("--") && !(i > 0 && rest[i - 1].startsWith("--")));
    const question = questionParts.join(" ").trim();
    if (!question) { console.error("usage: factory.mjs run \"<question>\" [--harness H] [--tier T] [--level L] [--budget B] [--triage-only] [--slug S]"); return 2; }
    const harness = flag("--harness") || "opencode";
    const tier = flag("--tier");
    if (tier && !/^T[123]$/.test(tier)) {
      console.error(`run: invalid tier "${tier}"; expected T1, T2 or T3`);
      return 2;
    }
    let adapter = null;
    const stubFile = flag("--stub-file");
    if (harness === "stub") {
      const replies = stubFile ? JSON.parse(readFileSync(resolve(stubFile), "utf8")) : [];
      adapter = makeStubAdapter(replies);
    }
    const r = runJob({
      target: process.cwd(), question, harness, adapter: adapter || undefined,
      level: flag("--level"), budget: flag("--budget"), slug: flag("--slug"),
      tier,
      triageOnly: rest.includes("--triage-only"),
      enrich: rest.includes("--enrich"),
      allowOwnerDecision: rest.includes("--allow-owner"),
    });
    console.log(`run: ${r.outcome} ${r.runDir}${r.reason ? " (" + r.reason + ")" : ""}`);
    return r.outcome === "done" || r.outcome === "brief" || r.outcome === "candidate" ? 0 : 1;
  }
  console.error("usage: factory.mjs run|doctor|adopt|eval|explain|--check");
  return 2;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL((() => { try { return realpathSync(resolve(process.argv[1])); } catch { return resolve(process.argv[1]); } })()).href;
if (isMain) process.exit(main(process.argv.slice(2)));
export { runJob, doctorAll, adopt, explain, evalGolden, makeStubAdapter, validateTriage, parseJsonReply, resolveTier, ADAPTER_FACTORIES };
