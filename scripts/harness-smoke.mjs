#!/usr/bin/env node
// Noninteractive conformance smoke through installed CLI harnesses. It runs
// one prompt per harness, checks the result envelope and expected skill route,
// probes the MCP server and session priming, and writes a run report.
//
//   node scripts/harness-smoke.mjs [--harness claude,opencode,copilot]
//        [--timeout SECONDS] [--out DIR] [--no-save] [--json]
//   node scripts/harness-smoke.mjs --list | --dry-run | --check
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { check as checkReport } from "./check-report.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = process.env.FACTORY_ROOT ? path.resolve(process.env.FACTORY_ROOT) : path.resolve(HERE, "..");
const PROMPT = "Calculate the mean and median of 4, 8, 15, 16, 23, 42. Show the arithmetic and the result.";
const EXPECTED = { chain: ["analyzing-data"], outcome: "answered" };
const VALID_REPLY = [
  "The mean is 18 and the median is 15.5: (4+8+15+16+23+42)/6 = 108/6 = 18; (15+16)/2 = 15.5.",
  "",
  "Outcome:       answered",
  "Chain:         triaging-requests -> analyzing-data",
  "Tiers used:    T1/factory-t1",
  "Evidence:      prompt: 4, 8, 15, 16, 23, 42 -> mean 18, median 15.5",
  "Changed:       none",
  "Docs impact:   none, this is a question",
  "Assumed:       none",
  "Blocked:       none",
  "Not verified:  none",
  "Learned:       none",
].join("\n");

export const HARNESSES = [
  { name: "claude", bin: "claude", versionArgs: ["--version"], args: (prompt, opts = {}) => [...(opts.extraArgs || []), "-p", prompt] },
  { name: "opencode", bin: "opencode", versionArgs: ["--version"], args: (prompt) => ["run", prompt] },
  { name: "copilot", bin: "copilot", versionArgs: ["--version"], args: (prompt) => ["-p", prompt, "--allow-all"] },
];

function clip(text, max) {
  const value = String(text ?? "");
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 3)) + "...";
}
function flag(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
function has(argv, name) {
  return argv.includes(name);
}
function fieldsOf(text) {
  const fields = {};
  for (const line of String(text).replace(/\r\n/g, "\n").split("\n")) {
    const m = line.match(/^\s*([A-Z][A-Za-z ]*):\s*(.*)$/);
    if (m && !(m[1] in fields)) fields[m[1]] = m[2].trim();
  }
  return fields;
}

// The door skills start every chain, so a score ignores them.
export function withoutDoor(chain) {
  const rest = [...chain];
  while (["orchestrating-factory", "triaging-requests"].includes(rest[0])) rest.shift();
  return rest;
}

export function scoreReply(text, opts = {}) {
  const root = opts.root || REPO_ROOT;
  const schema = JSON.parse(fs.readFileSync(path.join(root, "scripts", "report-schema.json"), "utf8"));
  const problems = checkReport(text, schema, root).map((problem) => `envelope: ${problem}`);
  const fields = fieldsOf(text);
  const rawChain = fields.Chain ? fields.Chain.split(" -> ").map((s) => s.trim()).filter(Boolean) : [];
  const chain = withoutDoor(rawChain);
  const outcome = fields.Outcome || "";
  const expectedChain = opts.expectedChain || EXPECTED.chain;
  const expectedOutcome = opts.expectedOutcome || EXPECTED.outcome;
  if (outcome !== expectedOutcome) problems.push(`outcome "${outcome}" is not "${expectedOutcome}"`);
  if (JSON.stringify(chain) !== JSON.stringify(expectedChain)) {
    problems.push(`chain ${JSON.stringify(chain)} is not ${JSON.stringify(expectedChain)}`);
  }
  return { ok: problems.length === 0, problems, fields, chain, outcome };
}

export function detectHarnesses(definitions = HARNESSES) {
  return definitions.map((def) => {
    const versionArgs = typeof def.versionArgs === "function" ? def.versionArgs() : def.versionArgs || ["--version"];
    const run = spawnSync(def.bin, versionArgs, { encoding: "utf8", timeout: 15000 });
    const available = run.status === 0;
    const firstLine = (run.stdout || run.stderr || "").trim().split(/\r?\n/)[0] || "";
    return {
      ...def,
      available,
      version: available ? firstLine : "",
      reason: available ? "" : run.error ? run.error.code || run.error.message : `exit ${run.status}`,
    };
  });
}

export function runPrompt(def, prompt, opts = {}) {
  const ownsProject = !opts.cwd;
  const project = opts.cwd || fs.mkdtempSync(path.join(os.tmpdir(), `factory-smoke-${def.name}-`));
  const started = Date.now();
  try {
    const run = spawnSync(def.bin, def.args(prompt, opts), {
      cwd: project,
      encoding: "utf8",
      timeout: (opts.timeout || 180) * 1000,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      env: opts.env ? { ...process.env, ...opts.env } : process.env,
    });
    const stdout = (run.stdout || "").trim();
    const stderr = (run.stderr || "").trim();
    return {
      stdout,
      stderr,
      output: [stdout, stderr ? `--- stderr ---\n${stderr}` : ""].filter(Boolean).join("\n") || "(no output)",
      status: run.status,
      signal: run.signal || null,
      error: run.error || null,
      elapsedMs: Date.now() - started,
    };
  } finally {
    if (ownsProject) fs.rmSync(project, { recursive: true, force: true });
  }
}

export function runHarness(def, opts = {}) {
  const run = runPrompt(def, PROMPT, { timeout: opts.timeout });
  // Score the harness reply only; tool logs on stderr can quote envelope fields.
  const score = scoreReply(run.stdout, { root: opts.root });
  const problems = [];
  if (run.error) problems.push(`process: ${run.error.code || run.error.message}`);
  if (run.status !== 0) problems.push(`exit ${run.status}${run.signal ? ` (${run.signal})` : ""}`);
  problems.push(...score.problems);
  return {
    name: def.name,
    ok: problems.length === 0,
    status: run.status,
    signal: run.signal,
    elapsedMs: run.elapsedMs,
    version: opts.version || "",
    chain: score.chain,
    outcome: score.outcome,
    problems,
    output: clip(run.output, 8000),
  };
}

export function probePriming() {
  const script = path.join(REPO_ROOT, "scripts", "memory-prime.mjs");
  if (!fs.existsSync(script)) return { ok: false, problems: [`missing ${script}`] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-smoke-prime-"));
  const problems = [];
  try {
    const projectDir = path.join(dir, "project");
    const memDir = path.join(dir, "memory");
    const todoDir = path.join(dir, "todo");
    const goalDir = path.join(dir, "goal");
    for (const folder of [projectDir, memDir, todoDir, goalDir]) fs.mkdirSync(folder, { recursive: true });
    const project = fs.realpathSync(projectDir);
    const now = new Date().toISOString();
    fs.writeFileSync(
      path.join(memDir, "memory.jsonl"),
      JSON.stringify({ id: "m-smoke", scope: "global", kind: "preference", text: "Prefer smoke checked deliverables", createdAt: now }) + "\n"
    );
    fs.writeFileSync(path.join(todoDir, "todos.jsonl"), JSON.stringify({ id: "t-smoke", title: "Smoke todo item", status: "in_progress", project, createdAt: now, updatedAt: now }) + "\n");
    fs.writeFileSync(path.join(goalDir, "goals.jsonl"), JSON.stringify({ id: "g-smoke", objective: "Smoke goal objective", exitTest: "smoke exits 0", status: "active", project, createdAt: now, updatedAt: now }) + "\n");
    const run = spawnSync(process.execPath, [script], {
      cwd: project,
      encoding: "utf8",
      timeout: 20000,
      maxBuffer: 1024 * 1024,
      env: {
        ...process.env,
        FACTORY_MEMORY_DIR: memDir,
        FACTORY_CONTEXT_DIR: path.join(dir, "context"),
        FACTORY_TODO_DIR: todoDir,
        FACTORY_GOAL_DIR: goalDir,
      },
    });
    if (run.status !== 0) problems.push(`exit ${run.status}: ${clip((run.stderr || "").trim(), 400)}`);
    let parsed = null;
    try {
      parsed = JSON.parse(run.stdout || "{}");
    } catch {
      problems.push("memory-prime did not print JSON");
    }
    const hook = parsed && parsed.hookSpecificOutput;
    const context = hook && hook.additionalContext ? hook.additionalContext : "";
    if (!hook || hook.hookEventName !== "SessionStart") problems.push("missing SessionStart hook output");
    if (!context.includes("Prefer smoke checked deliverables")) problems.push("digest memory was not primed");
    if (!context.includes("Smoke goal objective")) problems.push("open goal was not primed");
    if (!context.includes("Smoke todo item")) problems.push("open todo was not primed");
    if (!fs.existsSync(path.join(memDir, "digest.md"))) problems.push("digest.md was not refreshed");
    return { ok: problems.length === 0, problems };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function probeMcp() {
  const server = path.join(REPO_ROOT, "scripts", "knowledge-mcp.mjs");
  if (!fs.existsSync(server)) return { ok: false, tools: 0, toolNames: [], problems: [`missing ${server}`] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-smoke-mcp-"));
  const problems = [];
  try {
    const env = {
      ...process.env,
      FACTORY_MEMORY_DIR: path.join(dir, "memory"),
      FACTORY_CONTEXT_DIR: path.join(dir, "context"),
      FACTORY_TODO_DIR: path.join(dir, "todo"),
      FACTORY_GOAL_DIR: path.join(dir, "goal"),
    };
    const requests = [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "factory-harness-smoke", version: "1.0.0" } },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "status", arguments: { includeInstall: false, includeKnowledge: false } },
      },
    ]
      .map((request) => JSON.stringify(request))
      .join("\n") + "\n";
    const run = spawnSync(process.execPath, [server], {
      cwd: REPO_ROOT,
      input: requests,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 4 * 1024 * 1024,
      env,
    });
    if (run.status !== 0) problems.push(`exit ${run.status}: ${clip((run.stderr || "").trim(), 400)}`);
    const byId = new Map();
    for (const line of (run.stdout || "").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const message = JSON.parse(line);
        if (message && message.id !== undefined) byId.set(message.id, message);
      } catch {
        // Ignore non-JSON noise.
      }
    }
    const init = byId.get(1) && byId.get(1).result;
    if (!init || !init.serverInfo || init.serverInfo.name !== "factory-knowledge") problems.push("initialize did not return factory-knowledge");
    const names = ((byId.get(2) && byId.get(2).result && byId.get(2).result.tools) || []).map((tool) => tool.name).sort();
    const required = ["map", "search", "status", "remember", "recall", "context_add", "context_search", "context_get", "todo_add", "todo_list", "todo_update", "todo_remove", "goal_add", "goal_list", "goal_update", "goal_done", "goal_remove", "evidence_add", "evidence_list", "evidence_rollup", "evidence_advice", "context_index_build", "context_index_status", "context_index_search", "context_pack", "context_impact"];
    for (const tool of required) {
      if (!names.includes(tool)) problems.push(`missing tool: ${tool}`);
    }
    const statusReply = byId.get(3) && byId.get(3).result;
    if (!statusReply || statusReply.isError) problems.push("status tool call failed");
    else {
      const text = (statusReply.content && statusReply.content[0] && statusReply.content[0].text) || "";
      try {
        const parsed = JSON.parse(text);
        if (!parsed || !Array.isArray(parsed.goals) || !Array.isArray(parsed.todos) || parsed.install !== null) {
          problems.push("status tool returned unexpected data");
        }
      } catch {
        if (!text.includes("Goals") && !text.includes("Todos")) problems.push("status tool returned no status text");
      }
    }
    return { ok: problems.length === 0, tools: names.length, toolNames: names, problems };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function selectDefinitions(names, definitions) {
  if (!names || !names.length) return definitions;
  for (const name of names) {
    if (!definitions.some((def) => def.name === name)) {
      throw new Error(`unknown harness: ${name} (available: ${definitions.map((def) => def.name).join(", ")})`);
    }
  }
  return definitions.filter((def) => names.includes(def.name));
}

export function runHarnessSmoke(opts = {}) {
  const definitions = selectDefinitions(opts.harnesses, opts.definitions || HARNESSES);
  const detected = detectHarnesses(definitions);
  const unavailable = detected.filter((def) => !def.available).map((def) => ({ name: def.name, reason: def.reason || "unavailable" }));
  const available = detected.filter((def) => def.available);
  const priming = opts.includeProbes === false ? null : probePriming();
  const mcp = opts.includeProbes === false ? null : probeMcp();
  const results = available.map((def) => runHarness(def, { timeout: opts.timeout, version: def.version, root: opts.root }));
  const ok = results.every((result) => result.ok) && (!priming || priming.ok) && (!mcp || mcp.ok);
  return {
    generatedAt: new Date().toISOString(),
    root: REPO_ROOT,
    prompt: PROMPT,
    expected: EXPECTED,
    unavailable,
    results,
    priming,
    mcp,
    ok,
  };
}

export function formatReport(result) {
  const lines = [
    "# Harness smoke report",
    "",
    `Generated: ${result.generatedAt}`,
    `Factory root: \`${result.root}\``,
    "",
    `Prompt: ${result.prompt}`,
    "",
    `Expected: Chain \`${result.expected.chain.join(" -> ")}\`; Outcome \`${result.expected.outcome}\``,
    "",
    "## Summary",
    "",
    "| Check | Result | Detail |",
    "| --- | --- | --- |",
  ];
  const cell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const row = (name, ok, detail) => `| ${cell(name)} | ${ok ? "PASS" : "FAIL"} | ${cell(detail)} |`;
  if (result.priming) {
    lines.push(row("Session priming", result.priming.ok, result.priming.ok ? "digest, goal and todo context" : result.priming.problems.join("; ")));
  }
  if (result.mcp) {
    lines.push(row("MCP server", result.mcp.ok, result.mcp.ok ? `${result.mcp.tools} tools, status call ok` : result.mcp.problems.join("; ")));
  }
  for (const result2 of result.results) {
    const name = result2.version ? `${result2.name} (${result2.version})` : result2.name;
    const detail = result2.ok
      ? `${result2.outcome}; ${result2.chain.join(" -> ")}; ${Math.round(result2.elapsedMs / 1000)}s`
      : result2.problems.join("; ");
    lines.push(row(name, result2.ok, detail));
  }
  for (const item of result.unavailable) lines.push(`| ${cell(item.name)} | SKIP | ${cell(item.reason)} |`);
  lines.push("", `Overall: ${result.ok ? "PASS" : "FAIL"}`, "");
  for (const result2 of result.results) {
    lines.push(
      `## ${result2.name}`,
      "",
      `- Result: ${result2.ok ? "PASS" : "FAIL"}`,
      `- Exit: ${result2.status === null ? "none" : result2.status}${result2.signal ? ` (${result2.signal})` : ""}`,
      `- Time: ${(result2.elapsedMs / 1000).toFixed(1)}s`,
      `- Chain: ${result2.chain.join(" -> ") || "(none)"}`,
      `- Outcome: ${result2.outcome || "(none)"}`,
      ""
    );
    if (result2.problems.length) {
      lines.push("Problems:", ...result2.problems.map((problem) => `- ${problem}`), "");
    }
    lines.push("Output:", "", "~~~text", result2.output, "~~~", "");
  }
  if (result.priming && !result.priming.ok) lines.push("## Session priming problems", "", ...result.priming.problems.map((problem) => `- ${problem}`), "");
  if (result.mcp && !result.mcp.ok) lines.push("## MCP problems", "", ...result.mcp.problems.map((problem) => `- ${problem}`), "");
  return lines.join("\n");
}

export function saveReport(result, opts = {}) {
  const dir = opts.out || path.join(REPO_ROOT, "runs", `${result.generatedAt.slice(0, 10)}-harness-smoke`);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "REPORT.md");
  fs.writeFileSync(file, formatReport(result) + "\n");
  return file;
}

function runCheck() {
  const problems = [];
  const must = (ok, message) => {
    if (!ok) problems.push(message);
  };
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "factory-smoke-check-"));
  try {
    const makeMock = (name, body) => {
      const file = path.join(temp, `${name}.mjs`);
      fs.writeFileSync(file, body);
      return file;
    };
    const mockValid = makeMock(
      "mock-valid",
      `if (process.argv.includes("--version")) { console.log("mock 1.0.0"); process.exit(0); }\nconsole.log(${JSON.stringify(VALID_REPLY)});\n`
    );
    const mockInvalid = makeMock(
      "mock-invalid",
      `if (process.argv.includes("--version")) { console.log("mock 1.0.0"); process.exit(0); }\nconsole.log("The mean is 18.");\n`
    );
    const definitions = [
      { name: "mock-valid", bin: process.execPath, versionArgs: [mockValid, "--version"], args: () => [mockValid] },
      { name: "mock-invalid", bin: process.execPath, versionArgs: [mockInvalid, "--version"], args: () => [mockInvalid] },
    ];
    const detected = detectHarnesses(definitions);
    must(detected.length === 2 && detected.every((def) => def.available && def.version === "mock 1.0.0"), "detect: mock harnesses must be available");
    const okRun = runHarness(definitions[0], { timeout: 10, version: "mock 1.0.0" });
    must(okRun.ok && okRun.chain.join(" -> ") === "analyzing-data" && okRun.outcome === "answered", `valid mock failed: ${okRun.problems.join("; ")}`);
    const badRun = runHarness(definitions[1], { timeout: 10 });
    must(!badRun.ok && badRun.problems.some((problem) => problem.startsWith("envelope:")), "invalid mock must fail scoring");
    const door = scoreReply(VALID_REPLY.replace(/^Chain:.*$/m, "Chain: orchestrating-factory -> triaging-requests -> analyzing-data"));
    must(door.ok, `a chain that starts at the door should pass: ${door.problems.join("; ")}`);
    const direct = scoreReply(VALID_REPLY.replace(/^Chain:.*$/m, "Chain: analyzing-data"));
    must(direct.ok, "a direct analyzing-data chain must pass");
    const promptDir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-prompt-cwd-"));
    const prompted = runPrompt(definitions[0], "test prompt", { timeout: 10, cwd: promptDir });
    must(prompted.status === 0 && prompted.stdout.includes("Outcome:") && fs.existsSync(promptDir), "runPrompt with cwd failed");
    fs.rmSync(promptDir, { recursive: true, force: true });
    const smoke = runHarnessSmoke({ definitions, timeout: 10, includeProbes: false });
    must(smoke.results.length === 2 && smoke.results[0].ok && !smoke.results[1].ok && !smoke.ok, "smoke must aggregate mock results");
    const report = formatReport(smoke);
    must(report.includes("# Harness smoke report") && report.includes("mock-valid") && report.includes("Overall: FAIL"), "report formatting failed");
    let threw = false;
    try {
      runHarnessSmoke({ definitions, harnesses: ["nope"], includeProbes: false });
    } catch (error) {
      threw = /unknown harness/.test(error.message);
    }
    must(threw, "an unknown harness must throw");
    const priming = probePriming();
    must(priming.ok, `priming probe failed: ${priming.problems.join("; ")}`);
    const mcp = probeMcp();
    must(mcp.ok && mcp.tools >= 26, `mcp probe failed: ${mcp.problems.join("; ")}`);
    const list = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--list"], { encoding: "utf8", timeout: 30000 });
    must(list.status === 0 && list.stdout.includes("claude") && list.stdout.includes("opencode") && list.stdout.includes("copilot"), `--list failed: ${list.stdout} ${list.stderr}`);
    const dry = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--dry-run", "--harness", "claude"], { encoding: "utf8", timeout: 30000 });
    must(dry.status === 0 && dry.stdout.includes("claude") && dry.stdout.includes("expected:"), `--dry-run failed: ${dry.stdout} ${dry.stderr}`);
  } catch (error) {
    problems.push("exception: " + (error.stack || error));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const problem of problems) console.error("harness-smoke --check: FAIL " + problem);
    return 1;
  }
  console.log("harness-smoke --check: ok - mock harness, scoring, report, priming, MCP and CLI fixtures pass");
  return 0;
}

function usage() {
  console.log(
    "usage: node scripts/harness-smoke.mjs [--harness claude,opencode,copilot] [--timeout SECONDS] [--out DIR] [--no-save] [--json] [--list] [--dry-run] | --check"
  );
}

function main(argv) {
  if (has(argv, "--check")) return runCheck();
  if (has(argv, "--help") || has(argv, "-h")) {
    usage();
    return 0;
  }
  const raw = flag(argv, "--harness");
  const selected = raw ? raw.split(",").map((name) => name.trim()).filter(Boolean) : undefined;
  if (has(argv, "--list")) {
    const definitions = selectDefinitions(selected, HARNESSES);
    for (const def of detectHarnesses(definitions)) {
      console.log(`${def.name}\t${def.available ? "available" : "unavailable"}\t${def.available ? def.version : def.reason}`);
    }
    return 0;
  }
  if (has(argv, "--dry-run")) {
    const definitions = selectDefinitions(selected, HARNESSES);
    console.log("Harness smoke dry run");
    console.log(`prompt: ${PROMPT}`);
    console.log(`expected: Chain ${EXPECTED.chain.join(" -> ")}; Outcome ${EXPECTED.outcome}`);
    for (const def of detectHarnesses(definitions)) {
      console.log(`- ${def.name}: ${def.available ? `would run (${def.version})` : `unavailable (${def.reason})`}`);
    }
    console.log("probes: session priming and MCP status");
    return 0;
  }
  const timeout = flag(argv, "--timeout") === undefined ? 180 : Number(flag(argv, "--timeout"));
  if (!Number.isFinite(timeout) || timeout <= 0) throw new Error("--timeout must be a positive number of seconds");
  const opts = {
    harnesses: selected,
    timeout,
    out: has(argv, "--no-save") ? false : flag(argv, "--out"),
  };
  const result = runHarnessSmoke(opts);
  if (opts.out !== false) {
    result.report = saveReport(result, { out: opts.out });
  }
  if (has(argv, "--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Harness smoke: ${result.ok ? "PASS" : "FAIL"}`);
    if (result.priming) console.log(`- priming: ${result.priming.ok ? "PASS" : "FAIL"}${result.priming.ok ? "" : ` (${result.priming.problems.join("; ")})`}`);
    if (result.mcp) console.log(`- mcp: ${result.mcp.ok ? "PASS" : "FAIL"} (${result.mcp.tools} tools)${result.mcp.ok ? "" : ` (${result.mcp.problems.join("; ")})`}`);
    for (const item of result.results) {
      console.log(`- ${item.name}: ${item.ok ? "PASS" : "FAIL"} (exit ${item.status}; chain ${item.chain.join(" -> ") || "none"}; outcome ${item.outcome || "none"})${item.ok ? "" : ` [${item.problems.join("; ")}]`}`);
    }
    for (const item of result.unavailable) console.log(`- ${item.name}: SKIP (${item.reason})`);
    console.log(`report: ${result.report || "not saved"}`);
  }
  return result.ok ? 0 : 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain || process.argv[1]?.endsWith("harness-smoke.mjs")) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error("harness-smoke: " + error.message);
    process.exitCode = 1;
  }
}
