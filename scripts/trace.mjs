#!/usr/bin/env node
// Writes and checks the trace of a factory run: one JSON line per event.
// Usage:
//   node scripts/trace.mjs start  <runDir> --file <name> --actor A --model M --harness H [--phase P] [--slice N] [--summary S] [--session S] [--transcript T]
//   node scripts/trace.mjs event  <runDir> --file <name> --phase P --event E --summary S [--slice N] [--outcome O] [--failure-class C]
//   node scripts/trace.mjs run    <runDir> --file <name> --phase P [--slice N] [--failure-class C] -- <command> [args]
//   node scripts/trace.mjs verify <runDir>
//   node scripts/trace.mjs --check
// Design: runs/20261210-tracing-runs/DESIGN.md
import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants as osConstants, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PHASES = ["adopt", "intake", "scope", "discover", "plan", "explore", "build", "verify", "review", "report", "curate"];
const EVENTS = ["start", "assume", "command", "gate", "retry", "block", "handoff", "end"];
const OUTCOMES = ["pass", "fail", "blocked", "info"];
const CLASSES = ["skill-gap", "harness-limit", "model-error", "environment", "spec", "unclassified"];
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MAX_SUMMARY = 200;
const MAX_OUTPUT = 1_000_000;

// <impl>
class UsageError extends Error {}

// Exit codes of the tool itself. A wrapped command keeps its own exit code.
const EXIT_USAGE = 64;
const EXIT_INTERNAL = 70;

const EVIDENCE_RE = /^evidence\/[A-Za-z0-9][A-Za-z0-9._-]*\.txt$/;

// A private key block spans lines, so it runs on the whole text. Its cost is linear.
const BLOCK_RULE = [/-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, "[redacted]"];

// Every other rule runs on one line at a time, in this order: the specific rules
// before the generic key=value rule. Output can hold a 1 MB line, so every repeat
// is bounded or starts on a literal, and the self test times random hostile text.
const LINE_RULES = [
  [/(\b[a-z][a-z0-9+.-]{0,20}:\/\/[^/\s:@]{1,200}:)[^\s/]{1,200}@/gi, "$1[redacted]@"],
  [/(authorization["']?\s*[:=]\s*["']?)(?:[A-Za-z][\w-]{0,30}\s+)?[^\s"']+/gi, "$1[redacted]"],
  [/((?:set-)?cookie["']?\s*:\s*)[^\r\n]+/gi, "$1[redacted]"],
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]"],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, "[redacted]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[redacted]"],
  [/\bgithub_pat_\w{20,}/g, "[redacted]"],
  [/\bglpat-[\w-]{20,}/g, "[redacted]"],
  [/\bnpm_[A-Za-z0-9]{30,}/g, "[redacted]"],
  [/(\s(?:-u|--user)[\s=]+[^\s:]{1,100}:)\S+/g, "$1[redacted]"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/g, "[redacted]"],
  [/\beyJ[\w-]{5,200}\.[\w-]{5,2000}\.[\w-]{5,2000}/g, "[redacted]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[redacted]"],
  [/(--[\w-]{0,30}(?:password|passwd|token|secret|key)\s+)(?!-)\S+/gi, "$1[redacted]"],
  [/((?:key|token|secret|password|passwd|authorization|bearer|signature|session[_-]?id)(?:\\?["'])?\s*[:=]\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\\"[^"\\]*\\"|\S+)/gi, "$1[redacted]"],
];

const MAX_LINE = 8192;

// Best effort. It cuts the common secret shapes, not every secret.
// It filters the summary and the saved output. The live echo of a wrapped command is not filtered.
// A line over MAX_LINE characters is cut and marked, so no line can make a rule slow.
function redact(text) {
  const [blockRe, blockTo] = BLOCK_RULE;
  return String(text)
    .replace(blockRe, blockTo)
    .split("\n")
    .map((line) => {
      const cutLine = line.length > MAX_LINE;
      const head = LINE_RULES.reduce((out, [re, to]) => out.replace(re, to), cutLine ? line.slice(0, MAX_LINE) : line);
      return cutLine ? `${head} [line cut: ${line.length} characters]` : head;
    })
    .join("\n");
}

const sha12 = (data) => createHash("sha256").update(data).digest("hex").slice(0, 12);
const cut = (text) => redact(text).replace(/\s+/g, " ").trim().slice(0, MAX_SUMMARY);

function traceFile(runDir, name) {
  if (!existsSync(runDir) || !statSync(runDir).isDirectory()) {
    throw new UsageError(`run folder not found: ${runDir}`);
  }
  if (typeof name !== "string" || !NAME_RE.test(name)) {
    throw new UsageError(`--file must be a plain name such as run or s2, got "${name}"`);
  }
  return join(runDir, "trace", `${name}.jsonl`);
}

const readLines = (file) => readFileSync(file, "utf8").split("\n").filter((l) => l !== "");

// The rows of a trace file, counting a blank row. append and verify both use this.
function rowsOf(text) {
  const rows = text.split("\n");
  if (rows[rows.length - 1] === "") rows.pop();
  return rows;
}

function oneOf(value, list, label) {
  if (!list.includes(value)) throw new UsageError(`unknown ${label} "${value}"; use one of ${list.join(", ")}`);
  return value;
}

function sliceOf(value) {
  if (value === undefined || value === null || value === "") return null;
  if (!/^\d+$/.test(String(value))) throw new UsageError(`--slice must be a whole number, got "${value}"`);
  return Number(value);
}

function failureClass(flags, outcome) {
  const given = flags["failure-class"];
  if (given !== undefined) oneOf(given, CLASSES, "failure-class");
  if ((outcome === "fail" || outcome === "blocked") && given === undefined) {
    throw new UsageError(`--failure-class is required when the outcome is ${outcome}; use unclassified if unsure`);
  }
  return given;
}

// Two processes may write one file, so the seq is read and used under a lock.
// mkdir is atomic. A lock older than 5 seconds is a leftover of a crash.
function withLock(file, fn) {
  const lock = `${file}.lock`;
  const token = `${process.pid}-${Date.now()}-${Math.random()}`;
  const giveUp = Date.now() + 10_000;
  for (;;) {
    try {
      mkdirSync(lock);
      writeFileSync(join(lock, "owner"), token);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try {
        if (Date.now() - statSync(lock).mtimeMs > 5_000) {
          // Rename first: only one process wins the rename. Then look again, in case the lock was renewed.
          const old = `${lock}.stale-${process.pid}-${Date.now()}`;
          renameSync(lock, old);
          if (Date.now() - statSync(old).mtimeMs > 5_000) rmSync(old, { recursive: true, force: true });
          else renameSync(old, lock);
        }
      } catch {
        // another process took it first
      }
      if (Date.now() > giveUp) throw new Error(`trace file is locked: ${lock}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try {
    return fn();
  } finally {
    // Remove the lock only while it is still ours: another writer may have broken it as stale.
    try {
      if (readFileSync(join(lock, "owner"), "utf8") === token) rmSync(lock, { recursive: true, force: true });
    } catch {
      // already gone
    }
  }
}

// build(seq) returns { fields, extra }. It may write evidence named from the seq.
function append(file, runDir, build) {
  mkdirSync(join(runDir, "trace"), { recursive: true });
  return withLock(file, () => {
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const seq = rowsOf(text).length + 1;
    const { fields, extra = {} } = build(seq);
    const line = {
      v: 1,
      ts: new Date().toISOString().slice(0, 19) + "Z",
      seq,
      actor: fields.actor,
      model: fields.model,
      harness: fields.harness,
      phase: fields.phase,
      slice: fields.slice,
      event: fields.event,
      summary: fields.summary,
      outcome: fields.outcome,
      ...(fields.failure_class ? { failure_class: fields.failure_class } : {}),
      ...extra,
    };
    const gap = text !== "" && !text.endsWith("\n") ? "\n" : "";
    appendFileSync(file, gap + JSON.stringify(line) + "\n");
    return line;
  });
}

function start(runDir, flags) {
  const file = traceFile(runDir, flags.file);
  for (const key of ["actor", "model", "harness"]) {
    if (!flags[key]) throw new UsageError(`start needs --${key}; write "unknown" if it is not known`);
  }
  const phase = oneOf(flags.phase ?? "intake", PHASES, "phase");
  const slice = sliceOf(flags.slice);
  const link = {};
  if (flags.session) link.session = String(flags.session);
  if (flags.transcript) link.transcript = String(flags.transcript);
  return append(file, runDir, (seq) => {
    if (seq !== 1) throw new UsageError(`trace file already exists: ${flags.file}`);
    return {
      fields: {
        actor: flags.actor, model: flags.model, harness: flags.harness, phase, slice,
        event: "start", outcome: "info",
        summary: cut(flags.summary ?? "") || `start of ${flags.file}`,
      },
      extra: link,
    };
  });
}

// Reads the first line of a started file, so a later call repeats nothing.
function identity(file, name, flags) {
  if (!existsSync(file)) throw new UsageError(`no trace file "${name}": run the start command first`);
  let head;
  try {
    head = JSON.parse(readLines(file)[0]);
  } catch {
    throw new UsageError(`trace file "${name}" has no valid start line; fix or remove it, then run the start command`);
  }
  const who = {
    actor: flags.actor ?? head?.actor,
    model: flags.model ?? head?.model,
    harness: flags.harness ?? head?.harness,
  };
  for (const [key, value] of Object.entries(who)) {
    if (typeof value !== "string" || value === "") {
      throw new UsageError(`trace file "${name}" has no valid start line (no ${key}); fix or remove it, then run the start command`);
    }
  }
  return who;
}

function event(runDir, flags) {
  const file = traceFile(runDir, flags.file);
  const who = identity(file, flags.file, flags);
  const name = oneOf(flags.event, EVENTS, "event");
  if (name === "start") throw new UsageError("use the start command to write a start event");
  if (name === "command") throw new UsageError("use the run command to write a command line, so that it carries evidence");
  const outcome = oneOf(flags.outcome ?? "info", OUTCOMES, "outcome");
  const fields = {
    ...who,
    phase: oneOf(flags.phase, PHASES, "phase"),
    slice: sliceOf(flags.slice),
    event: name,
    outcome,
    failure_class: failureClass(flags, outcome),
    summary: cut(flags.summary ?? ""),
  };
  if (!fields.summary) throw new UsageError("--summary is required and must not be empty");
  return append(file, runDir, () => ({ fields }));
}

async function runCommand(runDir, flags, argv, echo = true) {
  const file = traceFile(runDir, flags.file);
  const who = identity(file, flags.file, flags);
  const phase = oneOf(flags.phase, PHASES, "phase");
  const slice = sliceOf(flags.slice);
  if (flags["failure-class"] !== undefined) oneOf(flags["failure-class"], CLASSES, "failure-class");
  if (!argv.length) throw new UsageError("run needs a command after --");

  const began = Date.now();
  const chunks = [];
  let kept = 0;
  let truncated = false;
  let note = "";
  const status = await new Promise((done) => {
    const child = spawn(argv[0], argv.slice(1), { stdio: ["inherit", "pipe", "pipe"] });
    // A signal for the wrapper goes to the command, so the trace still gets its line.
    const relay = ["SIGINT", "SIGTERM", "SIGHUP"].map((sig) => {
      const handler = () => child.kill(sig);
      process.on(sig, handler);
      return [sig, handler];
    });
    const sinks = [process.stdout, process.stderr];
    let echoing = echo;
    const sinkError = () => {
      // A closed reader, for example `| head`, must not stop the trace or block the command.
      echoing = false;
      child.stdout.resume();
      child.stderr.resume();
    };
    if (echo) for (const sink of sinks) sink.on("error", sinkError);
    let settled = false;
    let exitCode = null;
    let grace;
    let deadline = Infinity;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(grace);
      for (const [sig, handler] of relay) process.off(sig, handler);
      for (const sink of sinks) sink.off("error", sinkError);
      done(code);
    };
    // After the command exits, a descendant may still hold the pipes. Wait while output
    // flows, give up after 200 ms of quiet, and never wait past 2 s in all. A paused
    // stream is a slow reader: keep waiting for it.
    const armGrace = () => {
      clearTimeout(grace);
      grace = setTimeout(() => {
        if (echoing && (child.stdout.isPaused() || child.stderr.isPaused())) return armGrace();
        child.stdout.destroy();
        child.stderr.destroy();
        finish(exitCode);
      }, Math.max(20, Math.min(200, deadline - Date.now())));
    };
    const take = (stream, sink) => (chunk) => {
      if (kept < MAX_OUTPUT) {
        chunks.push(chunk);
        kept += chunk.length;
      } else {
        truncated = true;
      }
      if (echoing && !sink.write(chunk)) {
        stream.pause();
        sink.once("drain", () => stream.resume());
      }
      if (exitCode !== null && Date.now() < deadline) armGrace();
    };
    child.stdout.on("data", take(child.stdout, process.stdout));
    child.stderr.on("data", take(child.stderr, process.stderr));
    child.on("error", (e) => {
      note = `\nspawn error: ${e.message}`;
      finish(e.code === "EACCES" ? 126 : 127);
    });
    child.on("exit", (code, signal) => {
      if (signal) note = `\nkilled by ${signal}`;
      exitCode = signal ? 128 + (osConstants.signals[signal] ?? 1) : (code ?? 1);
      deadline = Date.now() + 2_000;
      armGrace();
    });
    child.on("close", () => finish(exitCode ?? 1));
  });
  const ms = Date.now() - began;

  let text = redact(Buffer.concat(chunks).toString("utf8") + note);
  if (truncated || text.length > MAX_OUTPUT) text = text.slice(0, MAX_OUTPUT) + "\n[truncated]";
  const outcome = status === 0 ? "pass" : "fail";
  let line;
  try {
    line = append(file, runDir, (seq) => {
    const out = `evidence/${flags.file}-${seq}.txt`;
    mkdirSync(join(runDir, "evidence"), { recursive: true });
    writeFileSync(join(runDir, out), text);
    return {
      fields: {
        ...who, phase, slice, event: "command", outcome,
        failure_class: outcome === "fail" ? (flags["failure-class"] ?? "unclassified") : undefined,
        summary: cut(argv.join(" ")) || "command",
      },
      extra: { evidence: { exit: status, ms, out, sha: sha12(Buffer.from(text)) } },
    };
    });
  } catch (e) {
    // The command ran. Its exit code is the result, so a failed trace write must not replace it.
    console.error(`trace: the command exited ${status}, but its trace line was not written: ${e.message}`);
    return { status, line: null };
  }
  return { status, line };
}

function lineProblems(obj, index) {
  const p = [];
  const bad = (msg) => p.push(msg);
  const text = (v) => typeof v === "string" && v !== "";
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return ["line is not a JSON object"];
  if (obj.v !== 1) bad(`v must be 1, got ${JSON.stringify(obj.v)}`);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(obj.ts ?? "")) bad("ts must be UTC ISO 8601 to the second");
  if (obj.seq !== index + 1) bad(`seq is ${JSON.stringify(obj.seq)}, expected ${index + 1}`);
  for (const key of ["actor", "model", "harness"]) if (!text(obj[key])) bad(`${key} must be a non-empty string`);
  if (!PHASES.includes(obj.phase)) bad(`unknown phase ${JSON.stringify(obj.phase)}`);
  if (obj.slice !== null && !(Number.isInteger(obj.slice) && obj.slice >= 0)) bad("slice must be null or a whole number");
  if (!EVENTS.includes(obj.event)) bad(`unknown event ${JSON.stringify(obj.event)}`);
  if (index === 0 && obj.event !== "start") bad("the first line must be a start event");
  if (index > 0 && obj.event === "start") bad("a start event may only be the first line");
  if (!text(obj.summary) || obj.summary.length > MAX_SUMMARY) bad(`summary must be 1 to ${MAX_SUMMARY} characters`);
  if (!OUTCOMES.includes(obj.outcome)) bad(`unknown outcome ${JSON.stringify(obj.outcome)}`);
  const failed = obj.outcome === "fail" || obj.outcome === "blocked";
  if (failed && obj.failure_class === undefined) bad(`failure_class is required when outcome is ${obj.outcome}`);
  if (obj.failure_class !== undefined && !CLASSES.includes(obj.failure_class)) {
    bad(`unknown failure_class ${JSON.stringify(obj.failure_class)}`);
  }
  return p;
}

function evidenceProblems(runDir, ev) {
  if (ev === undefined) return [];
  if (ev === null || typeof ev !== "object") return ["evidence must be an object"];
  const p = [];
  if (!Number.isInteger(ev.exit)) p.push("evidence.exit must be a whole number");
  if (typeof ev.ms !== "number") p.push("evidence.ms must be a number");
  if (typeof ev.out !== "string" || !EVIDENCE_RE.test(ev.out)) {
    p.push("evidence.out must be evidence/<name>.txt with a plain name");
  } else if (!/^[0-9a-f]{12}$/.test(ev.sha ?? "")) {
    p.push("evidence.sha must be 12 hex characters");
  } else {
    let info;
    try {
      info = lstatSync(join(runDir, ev.out));
    } catch {
      return p; // not committed: a fresh clone does not hold it
    }
    if (!info.isFile()) {
      p.push(`${ev.out} is not a regular file`);
    } else {
      try {
        if (sha12(readFileSync(join(runDir, ev.out))) !== ev.sha) p.push(`evidence.sha does not match ${ev.out}`);
      } catch (e) {
        p.push(`${ev.out}: cannot read (${e.code ?? e.message})`);
      }
    }
  }
  return p;
}

function verify(runDir) {
  const dir = join(runDir, "trace");
  let info;
  try {
    info = lstatSync(dir);
  } catch {
    return [`no trace: ${dir} does not exist`];
  }
  if (!info.isDirectory()) return [`no trace: ${dir} is not a folder`];
  const files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort();
  if (!files.length) return [`no trace: ${dir} holds no .jsonl file`];
  const problems = [];
  for (const name of files) {
    let rows;
    try {
      if (!lstatSync(join(dir, name)).isFile()) {
        problems.push(`${name}: not a regular file`);
        continue;
      }
      rows = rowsOf(readFileSync(join(dir, name), "utf8"));
    } catch (e) {
      problems.push(`${name}: cannot read (${e.code ?? e.message})`);
      continue;
    }
    if (!rows.length) {
      problems.push(`${name}: empty trace file`);
      continue;
    }
    rows.forEach((row, i) => {
      const at = `${name}:${i + 1}`;
      if (row === "") {
        problems.push(`${at}: blank line`);
        return;
      }
      let obj;
      try {
        obj = JSON.parse(row);
      } catch {
        problems.push(`${at}: invalid JSON`);
        return;
      }
      for (const msg of [...lineProblems(obj, i), ...evidenceProblems(runDir, obj?.evidence)]) {
        problems.push(`${at}: ${msg}`);
      }
    });
  }
  return problems;
}

const FLAGS = new Set([
  "file", "actor", "model", "harness", "phase", "slice", "event", "summary",
  "outcome", "failure-class", "session", "transcript",
]);

function parseFlags(opts) {
  const flags = {};
  for (let i = 0; i < opts.length; i += 2) {
    const key = opts[i]?.startsWith("--") ? opts[i].slice(2) : undefined;
    if (!key || !FLAGS.has(key)) throw new UsageError(`unknown flag "${opts[i]}"`);
    if (opts[i + 1] === undefined) throw new UsageError(`--${key} needs a value`);
    flags[key] = opts[i + 1];
  }
  return flags;
}

// Flags come in name and value pairs after the verb and the run folder. The first "--"
// in a name position starts the command. A "--" in a value position is a value.
function splitArgs(argv) {
  let i = 2;
  while (i < argv.length && argv[i] !== "--") i += 2;
  return i < argv.length ? [argv.slice(0, i), argv.slice(i + 1)] : [argv, []];
}

async function main(argv) {
  const [head, command] = splitArgs(argv);
  const [verb, runArg, ...opts] = head;
  try {
    if (!["start", "event", "run", "verify"].includes(verb) || !runArg) {
      throw new UsageError("usage: trace.mjs start|event|run|verify <runDir> [--flag value] [-- command]");
    }
    const runDir = resolve(runArg);
    if (verb === "verify") {
      const problems = verify(runDir);
      if (!problems.length) {
        console.log("trace verify: ok");
        return 0;
      }
      console.error(`trace verify: ${problems.length} problem(s)`);
      for (const p of problems) console.error("  " + p);
      return 1;
    }
    const flags = parseFlags(opts);
    if (verb === "run") {
      const { status, line } = await runCommand(runDir, flags, command);
      if (line) console.error(`trace: ${flags.file} #${line.seq} exit ${status} ${line.evidence.out}`);
      return status;
    }
    const line = verb === "start" ? start(runDir, flags) : event(runDir, flags);
    console.log(`trace: ${flags.file} #${line.seq} ${line.event}`);
    return 0;
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(`trace: ${e.message}`);
      return EXIT_USAGE;
    }
    console.error(`trace: internal error: ${e.message}`);
    return EXIT_INTERNAL;
  }
}
// </impl>

async function check() {
  // Exit codes 126/137/143, SIGTERM relay, chmod, symlinks and sh pipes behave differently on Windows.
  const posix = process.platform !== "win32";
  const tmp = mkdtempSync(join(tmpdir(), "trace-check-"));
  const must = (cond, msg) => {
    if (!cond) throw new Error(msg);
  };
  const throws = (fn, re, msg) => {
    try {
      fn();
    } catch (e) {
      must(re.test(e.message), `${msg}: wrong error "${e.message}"`);
      return;
    }
    throw new Error(`${msg}: expected an error`);
  };
  const lines = (dir, file) =>
    readFileSync(join(dir, "trace", `${file}.jsonl`), "utf8").trim().split("\n");
  try {
    // redaction
    const secrets = [
      ["Authorization: Bearer abcdef1234567890", "abcdef1234567890"],
      ["token=abc123", "abc123"],
      ['{"password": "hunter2"}', "hunter2"],
      ["api_key=xyz987", "xyz987"],
      ["sk-abcdefghijklmnopqrstuv", "abcdefghijklmnopqrstuv"],
      ["ghp_abcdefghijklmnopqrstuvwxyz0123456789", "ghp_abcdefghijklmnopqrstuvwxyz0123456789"],
      ["AKIAABCDEFGHIJKLMNOP", "AKIAABCDEFGHIJKLMNOP"],
      ["Authorization: Basic dXNlcjpwYXNzd29yZA==", "dXNlcjpwYXNzd29yZA=="],
      ["https://bob:s3cr3tpw@example.com/x", "s3cr3tpw"],
      ["curl --password hunter2 host", "hunter2"],
      ["-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----", "MIIabc"],
      ["DATABASE_URL=postgres://u:pw9@h/db", "pw9"],
      ["xoxb-123456789012-abcdefghij", "abcdefghij"],
      ["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123_-xyz", "eyJzdWIiOiIxMjM0NTY3ODkwIn0"],
      ["github_pat_11ABCDEFG0abcdefghijklmnopqrstuv", "abcdefghijklmnopqrstuv"],
      ["glpat-abcdefghijklmnopqrstu", "abcdefghijklmnopqrstu"],
      ["Cookie: session=abc123def", "abc123def"],
      ['{"Authorization": "Bearer abcSECRET123 tail"}', "abcSECRET123"],
      ["Authorization: 'Bearer abcSECRET123'", "abcSECRET123"],
      ['"authorization":"Bearer abcSECRET123"', "abcSECRET123"],
      ['{"password":"a\\"bc123SECRET"}', "bc123SECRET"],
      ['log: password\\": \\"abc123SECRET\\" ok', "abc123SECRET"],
      ["curl -u user:abc123SECRET host", "abc123SECRET"],
      ["npm_abcdefghijklmnopqrstuvwxyz0123456789", "abcdefghijklmnopqrstuvwxyz0123456789"],
      ["-----BEGIN PGP PRIVATE KEY BLOCK-----\nQWERTYsecret\n-----END PGP PRIVATE KEY BLOCK-----", "QWERTYsecret"],
      ["session_id=abc123SESSION", "abc123SESSION"],
      ["x-amz-signature=abc123SIG", "abc123SIG"],
      ['"bearer": "abc123BEARER"', "abc123BEARER"],
      ["curl --user admin:s3cr3tUSER host", "s3cr3tUSER"],
      ["Authorization: Negotiate abc.defNEG", "abc.defNEG"],
      ["postgres://user:p@ssPW@h/db", "ssPW"],
    ];
    for (const [input, secret] of secrets) {
      const out = redact(`before ${input} after`);
      must(!out.includes(secret), `redact: "${secret}" survived`);
      must(out.includes("[redacted]"), `redact: no marker for "${input}"`);
    }
    must(redact("built 3 tokens in 12ms") === "built 3 tokens in 12ms", "redact: changed plain text");
    // a long line of word characters must not take quadratic time
    const shapes = [
      "x".repeat(1_000_000), "a.".repeat(500_000), "token".repeat(200_000), "--".repeat(300_000), "a-".repeat(500_000),
      "a://x:".repeat(166_666), "a://".repeat(250_000), "Authorization: ".repeat(66_000), 'key="'.repeat(200_000),
      "Bearer ".repeat(140_000), "-----BEGIN ".repeat(90_000), "eyJaaaaa-".repeat(111_000), "sk-".repeat(300_000),
      "password: ".repeat(100_000), "https://u:".repeat(100_000), "Cookie: ".repeat(120_000),
      // many lines just under the line cut: each rule must stay cheap on every one of them
      ("a://x:".repeat(1360) + "\n").repeat(500), ("eyJaaaaa-".repeat(900) + "\n").repeat(500),
      ("a://".repeat(2040) + "\n").repeat(500), ("sk-".repeat(2700) + "\n").repeat(500),
      ('password=\\"'.repeat(800) + "\n").repeat(500), ('password="a\\"'.repeat(700) + "\n").repeat(500),
      (" -u a:".repeat(1300) + "\n").repeat(500),
    ];
    for (const shape of shapes) {
      const t = Date.now();
      redact(shape);
      must(Date.now() - t < 1500, `redact: ${Date.now() - t} ms on a hostile line starting ${JSON.stringify(shape.slice(0, 16))}`);
    }
    // random text from the building blocks of the rules: any slow shape shows up as a slow run
    const parts = ["a", "-", ".", ":", "=", "/", " ", '"', "'", "key", "token", "Bearer ", "://", "eyJ", "sk-", "BEGIN ", "PRIVATE KEY", "\n", "--", "@", "Authorization", "cookie"];
    let seed = 12345;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let round = 0; round < 24; round++) {
      let text = "";
      const weights = parts.map(() => rand());
      while (text.length < 300_000) {
        let pick = 0;
        for (let i = 1; i < parts.length; i++) if (rand() * weights[i] > rand() * weights[pick]) pick = i;
        text += parts[pick].repeat(1 + Math.floor(rand() * 4));
      }
      const t = Date.now();
      redact(text);
      must(Date.now() - t < 1500, `redact: ${Date.now() - t} ms on random round ${round}`);
    }
    must(redact("a".repeat(20_000)).length < 9_000 && redact("a".repeat(20_000)).includes("line cut"), "redact: a very long line must be cut and marked");
    must(redact("short\npassword=hunter2\nlast") === "short\npassword=[redacted]\nlast", "redact: lines must keep their order");
    must(!redact("-----BEGIN PRIVATE KEY-----\nabcdef\nghijkl\n-----END PRIVATE KEY-----").includes("ghijkl"), "redact: a key block over lines");
    for (const plain of ["run --key-file x.pem", "Basic usage of the tool", "see https://example.com/a?b=c", "the signature of the function", "ls -u dir"]) {
      must(redact(plain) === plain, `redact: changed plain text "${plain}"`);
    }

    // start and event
    const runDir = join(tmp, "runs", "20260101-x");
    mkdirSync(runDir, { recursive: true });
    const l1 = start(runDir, {
      file: "run", actor: "orchestrator", model: "m1", harness: "codex", session: "s-1", transcript: "/t/x.jsonl",
    });
    must(l1.v === 1 && l1.seq === 1 && l1.event === "start" && l1.outcome === "info", "start: wrong first line");
    must(l1.session === "s-1" && l1.transcript === "/t/x.jsonl", "start: session link lost");
    must(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(l1.ts), "start: ts is not UTC ISO to the second");
    must(lines(runDir, "run").length === 1, "start: wrote more than one line");
    throws(() => start(runDir, { file: "run", actor: "a", model: "m", harness: "h" }), /exists|already/i, "start twice");

    const l2 = event(runDir, { file: "run", phase: "plan", event: "assume", summary: "x".repeat(300) });
    must(l2.seq === 2 && l2.actor === "orchestrator" && l2.model === "m1" && l2.harness === "codex", "event: did not inherit");
    must(l2.slice === null && l2.outcome === "info", "event: wrong defaults");
    must(l2.summary.length === MAX_SUMMARY, "event: summary not cut to 200");
    const l2b = event(runDir, { file: "run", phase: "build", slice: "2", event: "gate", outcome: "pass", summary: "plan gate" });
    must(l2b.slice === 2 && l2b.seq === 3, "event: slice from a flag string must become a number");

    const before = lines(runDir, "run").length;
    throws(() => event(runDir, { file: "run", phase: "build", event: "block", outcome: "blocked", summary: "s" }), /failure.class/i, "blocked needs a class");
    throws(() => event(runDir, { file: "run", phase: "build", event: "nope", summary: "s" }), /event/i, "unknown event");
    throws(() => event(runDir, { file: "run", phase: "nope", event: "assume", summary: "s" }), /phase/i, "unknown phase");
    throws(() => event(runDir, { file: "run", phase: "build", event: "assume", outcome: "nope", summary: "s" }), /outcome/i, "unknown outcome");
    throws(() => event(runDir, { file: "run", phase: "build", event: "assume", outcome: "fail", "failure-class": "nope", summary: "s" }), /failure.class/i, "unknown class");
    throws(() => event(runDir, { file: "run", phase: "build", event: "start", summary: "s" }), /start/i, "start through event");
    throws(() => event(runDir, { file: "run", phase: "build", event: "assume" }), /summary/i, "event with no summary");
    throws(() => event(runDir, { file: "run", phase: "build", event: "command", summary: "s" }), /run command/i, "a command line without the wrapper");
    for (const bad of ["1e3", "0x10", " 5 ", "-1", "1.5"]) {
      throws(() => event(runDir, { file: "run", phase: "build", event: "assume", summary: "s", slice: bad }), /slice/i, `slice "${bad}"`);
    }
    throws(() => start(runDir, { file: "../x", actor: "a", model: "m", harness: "h" }), /plain name/i, "path in file name");
    must(!existsSync(join(tmp, "runs", "x.jsonl")) && !existsSync(join(runDir, "x.jsonl")), "a path in --file wrote outside trace/");
    throws(() => event(runDir, { file: "s2", phase: "build", event: "assume", summary: "s" }), /start/i, "event before start");
    throws(() => start(join(tmp, "missing"), { file: "run", actor: "a", model: "m", harness: "h" }), /run folder/i, "missing run folder");
    must(lines(runDir, "run").length === before, "a rejected event changed the file");

    // run wrapper
    const node = process.execPath;
    const r1 = await runCommand(runDir, { file: "run", phase: "verify", slice: "2" }, [node, "-e", "process.stdout.write('hello')"], false);
    must(r1.status === 0, "run: exit code not passed on");
    must(r1.line.event === "command" && r1.line.outcome === "pass" && r1.line.evidence.exit === 0, "run: wrong pass line");
    must(/^evidence\/run-\d+\.txt$/.test(r1.line.evidence.out), "run: evidence path");
    must(readFileSync(join(runDir, r1.line.evidence.out), "utf8") === "hello", "run: output not saved");
    must(r1.line.evidence.sha === createHash("sha256").update("hello").digest("hex").slice(0, 12), "run: wrong hash");
    must(typeof r1.line.evidence.ms === "number", "run: no duration");

    const r2 = await runCommand(runDir, { file: "run", phase: "verify" }, [node, "-e", "console.error('boom');process.exit(3)"], false);
    must(r2.status === 3 && r2.line.outcome === "fail" && r2.line.failure_class === "unclassified", "run: wrong fail line");
    const r2b = await runCommand(runDir, { file: "run", phase: "verify", "failure-class": "environment" }, [node, "-e", "process.exit(1)"], false);
    must(r2b.line.failure_class === "environment", "run: failure class flag ignored");

    const r3 = await runCommand(runDir, { file: "run", phase: "verify" }, [node, "-e", "console.log('token=abc123secret')"], false);
    const saved = readFileSync(join(runDir, r3.line.evidence.out), "utf8");
    must(!saved.includes("abc123secret") && saved.includes("[redacted]"), "run: secret reached the evidence file");

    const r4 = await runCommand(runDir, { file: "run", phase: "verify" }, ["definitely-not-a-command-xyz"], false);
    must(r4.status !== 0 && r4.line.outcome === "fail", "run: a missing program must fail the line");
    let noCommand = false;
    await runCommand(runDir, { file: "run", phase: "verify" }, [], false).catch(() => (noCommand = true));
    must(noCommand, "run: an empty command must be rejected");

    // verify
    must(verify(runDir).length === 0, `verify: clean run reported ${JSON.stringify(verify(runDir))}`);
    start(runDir, { file: "s2", actor: "writer-2", model: "m2", harness: "codex" });
    event(runDir, { file: "s2", phase: "build", slice: "2", event: "assume", summary: "second writer file" });
    must(verify(runDir).length === 0, "verify: two files must pass");

    let n = 0;
    const corrupt = (mutate, re, msg) => {
      const copy = join(tmp, `copy${n++}`);
      cpSync(runDir, copy, { recursive: true });
      mutate(copy);
      const problems = verify(copy);
      must(problems.some((p) => re.test(p)), `verify: ${msg}; got ${JSON.stringify(problems)}`);
    };
    const edit = (file, fn) => (dir) => {
      const p = join(dir, "trace", `${file}.jsonl`);
      writeFileSync(p, fn(readFileSync(p, "utf8").trim().split("\n")).join("\n") + "\n");
    };
    corrupt(edit("run", (l) => [...l, "{bad"]), /json/i, "bad JSON");
    corrupt(edit("run", (l) => l.map((x, i) => (i === 1 ? x.replace('"seq":2', '"seq":9') : x))), /seq/i, "seq gap");
    corrupt(edit("run", (l) => l.slice(1)), /start/i, "first line is not start");
    corrupt(edit("run", (l) => l.map((x, i) => (i === 1 ? x.replace('"event":"assume"', '"event":"bogus"') : x))), /event/i, "unknown event");
    corrupt(edit("run", (l) => l.map((x) => x.replace('"outcome":"fail","failure_class":"unclassified"', '"outcome":"fail"'))), /failure_class/i, "fail with no class");
    corrupt((dir) => writeFileSync(join(dir, r1.line.evidence.out), "tampered"), /sha/i, "tampered evidence");
    const gone = join(tmp, "gone");
    cpSync(runDir, gone, { recursive: true });
    rmSync(join(gone, "evidence"), { recursive: true, force: true });
    must(verify(gone).length === 0, "verify: a missing evidence folder must pass (not committed)");
    mkdirSync(join(tmp, "empty"));
    must(verify(join(tmp, "empty")).some((p) => /no trace/i.test(p)), "verify: no trace must be a problem");

    // command line
    const self = fileURLToPath(import.meta.url);
    const run2 = join(tmp, "runs", "20260102-y");
    mkdirSync(run2, { recursive: true });
    const cli = (...args) => spawnSync(node, [self, ...args], { encoding: "utf8" });
    must(cli("start", run2, "--file", "run", "--actor", "a", "--model", "m", "--harness", "h").status === 0, "cli: start failed");
    const hijack = cli("run", run2, "--file", "run", "--phase", "verify", "--", node, "-e", "console.log('ran');process.exit(5)", "--", "--check");
    must(hijack.status === 5 && hijack.stdout.includes("ran") && !hijack.stdout.includes("check-trace"), "cli: --check inside the wrapped command must not start the self test");
    const c2 = cli("run", run2, "--file", "run", "--phase", "verify", "--", node, "-e", "console.log('visible');process.exit(4)");
    must(c2.status === 4 && c2.stdout.includes("visible"), "cli: run must pass on the exit code and the output");
    must(cli("verify", run2).status === 0, "cli: verify failed on a clean run");
    appendFileSync(join(run2, "trace", "run.jsonl"), "{bad\n");
    must(cli("verify", run2).status === 1, "cli: verify must exit 1 on a problem");
    must(cli().status === 64, "cli: no arguments must exit 64");
    must(cli("event", run2, "--file", "run", "--bogus", "x").status === 64, "cli: unknown flag must exit 64");
    const broken = join(tmp, "runs", "20260104-broken");
    mkdirSync(join(broken, "trace"), { recursive: true });
    writeFileSync(join(broken, "trace", "run.jsonl"), "");
    const crash = cli("event", broken, "--file", "run", "--phase", "plan", "--event", "assume", "--summary", "x");
    must(crash.status === 64 && /start/i.test(crash.stderr) && !/SyntaxError/.test(crash.stderr), "cli: an empty trace file must give a usage error, not a stack trace");

    // exit codes of the wrapped command
    if (posix) {
      const noexec = join(tmp, "noexec");
      writeFileSync(noexec, "#!/bin/sh\n", { mode: 0o644 });
      must((await runCommand(runDir, { file: "run", phase: "verify" }, [noexec], false)).status === 126, "run: a file that cannot be executed must give 126");
      const killed = await runCommand(runDir, { file: "run", phase: "verify" }, [node, "-e", "process.kill(process.pid,'SIGKILL')"], false);
      must(killed.status === 128 + osConstants.signals.SIGKILL, `run: a killed command must give 128+signal, got ${killed.status}`);
    }

    // big output stays bounded
    const big = await runCommand(runDir, { file: "run", phase: "verify" }, [node, "-e", "process.stdout.write('x'.repeat(3_000_000))"], false);
    const bigText = readFileSync(join(runDir, big.line.evidence.out), "utf8");
    must(bigText.length < MAX_OUTPUT + 50 && bigText.endsWith("[truncated]"), "run: output over the cap must be cut and marked");

    // a file name with two dots is legal and must verify
    const dots = join(tmp, "runs", "20260105-dots");
    mkdirSync(dots, { recursive: true });
    start(dots, { file: "a..b", actor: "a", model: "m", harness: "h" });
    await runCommand(dots, { file: "a..b", phase: "build" }, [node, "-e", "1"], false);
    must(verify(dots).length === 0, `verify: a..b must pass, got ${JSON.stringify(verify(dots))}`);

    // verify must report hostile input, never throw
    const hostile = (setup, re, msg) => {
      const d = join(tmp, `hostile${n++}`);
      mkdirSync(join(d, "trace"), { recursive: true });
      setup(d);
      let problems;
      try {
        problems = verify(d);
      } catch (e) {
        throw new Error(`verify: threw on ${msg}: ${e.message}`);
      }
      must(problems.some((x) => re.test(x)), `verify: ${msg}; got ${JSON.stringify(problems)}`);
    };
    const goodLine = (extra) => JSON.stringify({ v: 1, ts: "2026-01-01T00:00:00Z", seq: 1, actor: "a", model: "m", harness: "h", phase: "intake", slice: null, event: "start", summary: "s", outcome: "info", ...extra }) + "\n";
    hostile((d) => writeFileSync(join(d, "trace", "x.jsonl"), ""), /empty/i, "an empty file");
    hostile((d) => mkdirSync(join(d, "trace", "x.jsonl")), /regular file/i, "a directory named x.jsonl");
    hostile((d) => { rmSync(join(d, "trace"), { recursive: true }); writeFileSync(join(d, "trace"), "x"); }, /not a folder/i, "trace as a file");
    hostile((d) => { mkdirSync(join(d, "evidence")); writeFileSync(join(d, "trace", "x.jsonl"), goodLine({ evidence: { exit: 0, ms: 1, out: "evidence/", sha: "0".repeat(12) } })); }, /evidence\.out/i, "evidence.out naming a folder");
    hostile((d) => { writeFileSync(join(d, "trace", "x.jsonl"), goodLine({ evidence: { exit: 0, ms: 1, out: "evidence/../../x.txt", sha: "0".repeat(12) } })); }, /evidence\.out/i, "evidence.out with ..");
    if (posix) hostile((d) => { mkdirSync(join(d, "evidence")); writeFileSync(join(d, "secret.txt"), "x"); symlinkSync(join(d, "secret.txt"), join(d, "evidence", "l.txt")); writeFileSync(join(d, "trace", "x.jsonl"), goodLine({ evidence: { exit: 0, ms: 1, out: "evidence/l.txt", sha: "0".repeat(12) } })); }, /regular file/i, "evidence that is a symlink");

    // a trace file with no final newline still takes the next line on its own line
    const nonl = join(tmp, "runs", "20260106-nonl");
    mkdirSync(nonl, { recursive: true });
    start(nonl, { file: "run", actor: "a", model: "m", harness: "h" });
    const nonlFile = join(nonl, "trace", "run.jsonl");
    writeFileSync(nonlFile, readFileSync(nonlFile, "utf8").trimEnd());
    event(nonl, { file: "run", phase: "plan", event: "assume", summary: "after a crash" });
    must(verify(nonl).length === 0 && lines(nonl, "run").length === 2, "event: a missing final newline must not merge two lines");

    // parallel writers on one file keep seq unique
    const cliAsync = (...args) =>
      new Promise((done) => {
        const c = spawn(node, [self, ...args], { stdio: ["ignore", "pipe", "pipe"] });
        let err = "";
        c.stderr.on("data", (d) => (err += d));
        c.on("close", (status) => done({ status, err }));
      });
    const par = join(tmp, "runs", "20260107-par");
    mkdirSync(par, { recursive: true });
    must(cli("start", par, "--file", "run", "--actor", "a", "--model", "m", "--harness", "h").status === 0, "parallel: start failed");
    const evs = await Promise.all(Array.from({ length: 8 }, (_, i) => cliAsync("event", par, "--file", "run", "--phase", "plan", "--event", "assume", "--summary", `p${i}`)));
    const cmds = await Promise.all(Array.from({ length: 4 }, (_, i) => cliAsync("run", par, "--file", "run", "--phase", "verify", "--", node, "-e", `console.log(${i})`)));
    must([...evs, ...cmds].every((r) => r.status === 0), `parallel: a call failed: ${JSON.stringify([...evs, ...cmds].filter((r) => r.status !== 0))}`);
    must(verify(par).length === 0 && lines(par, "run").length === 13, `parallel: seq collided: ${JSON.stringify(verify(par))}`);
    must(readdirSync(join(par, "evidence")).length === 4, "parallel: two runs shared one evidence file");
    const twoStarts = await Promise.all([1, 2, 3].map(() => cliAsync("start", join(tmp, "runs", "20260107-par"), "--file", "again", "--actor", "a", "--model", "m", "--harness", "h")));
    must(twoStarts.filter((r) => r.status === 0).length === 1, "parallel: only one start may win");

    // a signal reaches the wrapped command, and the trace still gets its line
    if (posix) {
      const sig = spawn(node, [self, "run", par, "--file", "run", "--phase", "verify", "--", node, "-e", "console.log('ready');setInterval(()=>{},1000)"], { stdio: ["ignore", "pipe", "pipe"] });
      const within = (promise, what) =>
        Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error(`signal: ${what} took over 10 s`)), 10_000).unref())]);
      let sigCode;
      try {
        await within(new Promise((ready) => sig.stdout.on("data", (d) => String(d).includes("ready") && ready())), "the command never became ready");
        sig.kill("SIGTERM");
        sigCode = await within(new Promise((done) => sig.on("close", (code) => done(code))), "the wrapper stop");
      } finally {
        sig.kill("SIGKILL");
      }
      const lastLine = JSON.parse(lines(par, "run").at(-1));
      must(sigCode === 143 && lastLine.evidence?.exit === 143, `signal: wrapper exit ${sigCode}, line ${JSON.stringify(lastLine.evidence)}`);
    }

    // a descendant that keeps the pipes open must not hold the wrapper
    const held = Date.now();
    const grand = cli("run", par, "--file", "run", "--phase", "verify", "--", node, "-e",
      "require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},2500)'],{stdio:['ignore','inherit','inherit']}).unref();console.log('hi')");
    must(grand.status === 0 && grand.stdout.includes("hi") && Date.now() - held < 2000, `pipes: wrapper waited ${Date.now() - held} ms for a descendant`);

    // a reader that closes early (| head -1) must not hang the wrapper, and the line is still written
    if (posix) {
      const before1 = lines(par, "run").length;
      const closed = spawnSync(
        "sh",
        ["-c", '"$0" "$1" run "$2" --file run --phase verify -- "$0" -e "$SCRIPT" 2>/dev/null | head -1', node, self, par],
        { encoding: "utf8", timeout: 15_000, env: { ...process.env, SCRIPT: "for(let i=0;i<200000;i++)console.log('line '+i)" } }
      );
      must(!closed.error && closed.stdout.trim() === "line 0", `echo: a closed reader hung the wrapper: ${closed.error?.message ?? closed.stdout.slice(0, 40)}`);
      const closedLine = JSON.parse(lines(par, "run").at(-1));
      must(lines(par, "run").length === before1 + 1 && closedLine.event === "command" && closedLine.evidence.exit === 0, "echo: the trace line is missing after a closed reader");
    }

    // a descendant that keeps writing must not hold the wrapper past a hard deadline
    const chatty = Date.now();
    const chat = cli("run", par, "--file", "run", "--phase", "verify", "--", node, "-e",
      "require('child_process').spawn(process.execPath,['-e','setInterval(()=>console.log(1),50);setTimeout(()=>process.exit(),5000)'],{stdio:['ignore','inherit','inherit']}).unref();process.exit(3)");
    must(chat.status === 3 && Date.now() - chatty < 3500, `pipes: a chatty descendant held the wrapper for ${Date.now() - chatty} ms`);

    // a descendant that writes faster than the quiet timer must still be cut off at the deadline
    const fast = Date.now();
    const quick = cli("run", par, "--file", "run", "--phase", "verify", "--", node, "-e",
      "require('child_process').spawn(process.execPath,['-e','setInterval(()=>console.log(1),1);setTimeout(()=>process.exit(),6000)'],{stdio:['ignore','inherit','inherit']}).unref();process.exit(3)");
    must(quick.status === 3 && Date.now() - fast < 3500, `pipes: a fast descendant held the wrapper for ${Date.now() - fast} ms`);

    // a slow reader on a shell pipe must still receive all the output
    if (posix) {
      const piped = spawnSync(
        "sh",
        ["-c", '"$0" "$1" run "$2" --file run --phase verify -- "$0" -e "$SCRIPT" 2>/dev/null | (sleep 1; wc -c)', node, self, par],
        { encoding: "utf8", env: { ...process.env, SCRIPT: "const b='x'.repeat(1<<20);for(let i=0;i<8;i++)process.stdout.write(b)" } }
      );
      must(Number(piped.stdout.trim()) === 8 * (1 << 20), `echo: a slow reader on a pipe got ${piped.stdout.trim()} of ${8 * (1 << 20)} bytes`);
    }

    // "--" as the value of a flag is a value, not the start of the command
    const dashes = cli("event", par, "--file", "run", "--summary", "--", "--phase", "plan", "--event", "assume");
    must(dashes.status === 0, `cli: "--" as a flag value failed: ${dashes.stderr}`);
    must(JSON.parse(lines(par, "run").at(-1)).summary === "--", "cli: the summary must be the two dashes");

    // a blank line is one row for seq and for verify
    const blank = join(tmp, "runs", "20260108-blank");
    mkdirSync(blank, { recursive: true });
    start(blank, { file: "run", actor: "a", model: "m", harness: "h" });
    appendFileSync(join(blank, "trace", "run.jsonl"), "\n");
    event(blank, { file: "run", phase: "plan", event: "assume", summary: "after a blank line" });
    const blankProblems = verify(blank);
    must(blankProblems.some((x) => /blank/i.test(x)) && !blankProblems.some((x) => /seq/i.test(x)), `verify: a blank line must be named and seq must stay in step, got ${JSON.stringify(blankProblems)}`);

    // a stale lock from a crash does not block the next write
    const stale = join(tmp, "runs", "20260109-stale");
    mkdirSync(stale, { recursive: true });
    start(stale, { file: "run", actor: "a", model: "m", harness: "h" });
    const lock = join(stale, "trace", "run.jsonl.lock");
    mkdirSync(lock);
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    event(stale, { file: "run", phase: "plan", event: "assume", summary: "after a stale lock" });
    must(!existsSync(lock) && verify(stale).length === 0, "lock: a stale lock must be cleared");

    // a start line without an identity must be refused by the writer
    const noid = join(tmp, "runs", "20260111-noid");
    mkdirSync(join(noid, "trace"), { recursive: true });
    writeFileSync(join(noid, "trace", "run.jsonl"), "{}\n");
    throws(() => event(noid, { file: "run", phase: "plan", event: "assume", summary: "s" }), /start line/i, "start line without actor");

    // a lock that another writer took over is not removed by the old holder
    const lockFile = join(tmp, "lk.jsonl");
    withLock(lockFile, () => {
      rmSync(`${lockFile}.lock`, { recursive: true });
      mkdirSync(`${lockFile}.lock`);
      writeFileSync(join(`${lockFile}.lock`, "owner"), "someone-else");
    });
    must(existsSync(`${lockFile}.lock`) && readFileSync(join(`${lockFile}.lock`, "owner"), "utf8") === "someone-else", "lock: the old holder removed a lock it no longer owns");
    rmSync(`${lockFile}.lock`, { recursive: true, force: true });

    // verify must list an unreadable evidence file as a problem
    if (posix && process.getuid?.() !== 0) {
      const unread = join(tmp, "runs", "20260112-unread");
      mkdirSync(unread, { recursive: true });
      start(unread, { file: "run", actor: "a", model: "m", harness: "h" });
      const done = await runCommand(unread, { file: "run", phase: "build" }, [node, "-e", "1"], false);
      chmodSync(join(unread, done.line.evidence.out), 0o000);
      let listed;
      try {
        listed = verify(unread);
      } catch (e) {
        throw new Error(`verify: threw on an unreadable evidence file: ${e.message}`);
      }
      chmodSync(join(unread, done.line.evidence.out), 0o644);
      must(listed.some((x) => /cannot read/i.test(x)), `verify: an unreadable evidence file must be a problem, got ${JSON.stringify(listed)}`);
    }

    // the exit code of the command survives a failed trace write
    if (posix && process.getuid?.() !== 0) {
      const ro = join(tmp, "runs", "20260110-ro");
      mkdirSync(ro, { recursive: true });
      start(ro, { file: "run", actor: "a", model: "m", harness: "h" });
      chmodSync(join(ro, "trace", "run.jsonl"), 0o444);
      const lost = cli("run", ro, "--file", "run", "--phase", "verify", "--", node, "-e", "process.exit(5)");
      must(lost.status === 5 && /not written/i.test(lost.stderr), `run: a failed trace write must keep the command's exit code, got ${lost.status}: ${lost.stderr}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[2] === "--check") {
  check().then(
    () => console.log("check-trace: ok"),
    (e) => {
      console.error(`check-trace: FAIL - ${e.message}`);
      process.exit(1);
    }
  );
} else {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(`trace: internal error: ${e.message}`);
      process.exit(EXIT_INTERNAL);
    }
  );
}
