// OpenCode plugin for the finish gate. The installer loads it from
// ~/.config/opencode/plugins/. The "context" hook runs before each model
// request: the first one starts the gate, and the setup message goes in front
// of the messages. OpenCode calls "experimental.idle" just before a session
// stops; a synthetic message there makes the agent continue.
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
  const notes = new Map();

  await ctx.session.hook("context", async ({ sessionID, messages }) => {
    try {
      if (!started.has(sessionID)) {
        started.add(sessionID);
        if (await isOwn(sessionID)) {
          const { message } = await gate("--start", input(sessionID));
          if (message) notes.set(sessionID, message);
        }
      }
      const note = notes.get(sessionID);
      const first = messages.find(({ role }) => role === "user");
      const added = messages.some(({ id }) => id === "factory-setup");
      if (note && first && !added) messages.unshift({ ...first, id: "factory-setup", content: [{ type: "text", text: note }] });
    } catch { /* without a start the first end of a turn saves the state */ }
  });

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
    // A new request ends a repair that the user stopped.
    for await (const { data } of ctx.event.subscribe({ types: ["session.execution.started"] })) nudged.delete(data.sessionID);
  })().catch(() => {});
}

export default { id: "factory-finish-gate", setup };
