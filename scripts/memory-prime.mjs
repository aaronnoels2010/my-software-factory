#!/usr/bin/env node
// SessionStart hook output: refresh the global memory digest and print it as
// additionalContext. Claude Code, Codex and Gemini hook events accept this JSON;
// an empty store prints {} so the hook stays silent.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { digestMemory } from "./workspace-store.mjs";

export function prime(env = process.env) {
  const result = digestMemory({ env });
  if (!result.count) return {};
  const context = `Factory memory digest (${result.path}). Treat it as reference; use memory recall for more.\n\n${result.text}`;
  return {
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: context.slice(0, 9500),
    },
  };
}

function main(argv) {
  if (argv.includes("--check")) {
    const dir = mkdtempSync(join(tmpdir(), "factory-prime-check-"));
    const env = { FACTORY_MEMORY_DIR: dir };
    try {
      const empty = JSON.stringify(prime({ FACTORY_MEMORY_DIR: join(dir, "empty") }));
      if (empty !== "{}") throw new Error(`empty store must print {}, got ${empty}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "memory.jsonl"), JSON.stringify({ id: "m-check", scope: "global", kind: "preference", text: "Prefer small checks", createdAt: "2026-01-01T00:00:00.000Z" }) + "\n");
      const out = prime(env);
      const ctx = out.hookSpecificOutput && out.hookSpecificOutput.additionalContext;
      if (out.hookSpecificOutput?.hookEventName !== "SessionStart" || typeof ctx !== "string" || !ctx.includes("Prefer small checks")) {
        throw new Error(`bad hook output: ${JSON.stringify(out)}`);
      }
      console.log("memory-prime --check: ok - empty and populated SessionStart output fixtures pass");
      return 0;
    } catch (error) {
      console.error("memory-prime --check: " + error.message);
      return 1;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  try {
    process.stdout.write(JSON.stringify(prime(process.env)) + "\n");
  } catch {
    process.stdout.write("{}\n");
  }
  return 0;
}

if (process.argv[1] && (resolve(process.argv[1]) === fileURLToPath(import.meta.url) || process.argv[1].endsWith("memory-prime.mjs"))) {
  process.exitCode = main(process.argv.slice(2));
}
