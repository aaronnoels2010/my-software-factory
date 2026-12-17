// OpenCode plugin for the finish gate. The installer loads it from
// ~/.config/opencode/plugins/. OpenCode calls "experimental.idle" just before
// a session stops; a synthetic message there makes the agent continue.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const GATE = fileURLToPath(new URL("./finish-gate.mjs", import.meta.url));

// A child process, because the gate would block the OpenCode server.
function gate(mode, input) {
  return new Promise((resolve) => {
    const run = spawn("node", [GATE, mode, "opencode"], { stdio: ["pipe", "pipe", "ignore"], timeout: 10000 });
    let out = "";
    run.stdout.on("data", (chunk) => { out += chunk; });
    run.stdin.on("error", () => {});
    run.on("error", () => resolve({}));
    run.on("close", () => {
      try { resolve(JSON.parse(out)); } catch { resolve({}); }
    });
    run.stdin.end(JSON.stringify(input));
  });
}

async function setup(ctx) {
  const started = new Set();
  const nudged = new Set();
  // OpenCode loads the plugin once per folder, and a subagent is a child session.
  const isOwn = async (sessionID) => {
    const session = await ctx.session.get({ sessionID });
    return !session.parentID && session.location.directory === ctx.location.directory;
  };
  const input = (sessionID) => ({ session_id: sessionID, cwd: ctx.location.directory });

  await ctx.session.hook("experimental.idle", async ({ sessionID, background }) => {
    try {
      if (background.length || !(await isOwn(sessionID))) return;
      const messages = await ctx.session.context({ sessionID });
      const reply = messages.findLast(({ type }) => type === "assistant")?.content.filter(({ type }) => type === "text").map(({ text }) => text).join("\n");
      const { reason } = await gate("--end", { ...input(sessionID), last_assistant_message: reply, stop_hook_active: nudged.delete(sessionID) });
      if (!reason) return;
      nudged.add(sessionID);
      await ctx.session.synthetic({ sessionID, text: reason });
    } catch { /* the gate must never hold a session */ }
  });

  (async () => {
    for await (const { data } of ctx.event.subscribe({ types: ["session.execution.started"] })) {
      try {
        nudged.delete(data.sessionID);
        if (started.has(data.sessionID) || !(await isOwn(data.sessionID))) continue;
        started.add(data.sessionID);
        await gate("--start", input(data.sessionID));
      } catch { /* the first end of a turn saves the state instead */ }
    }
  })().catch(() => {});
}

export default { id: "factory-finish-gate", setup };
