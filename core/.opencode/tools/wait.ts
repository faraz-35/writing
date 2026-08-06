// wait.ts — the keep-alive. Idle costs ~zero: while this tool blocks on the
// server's long-poll, the model is not invoked. The agent owns the cadence by
// calling this whenever it has no active intervention.
//
// The server holds doc state + mode. wait() long-polls the server; the server
// responds once something happens (doc changed after debounce, mode switched,
// context attached) or after a max poll window with "no change".
import { tool } from "@opencode-ai/plugin";

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";
const POLL_MS = 5 * 60 * 1000; // server cuts this short on any real event

export default tool({
  description:
    "Block until the document changes (debounced ~10s), the writer switches " +
    "mode (passive/unstick/hard), or context is attached. Call this whenever " +
    "you have no active intervention. NEVER end a turn without calling wait(). " +
    "Returns: { phase, mode, changed, contextAttached? }.",
  args: {},
  async execute(_, ctx) {
    const sid = ctx.sessionID;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), POLL_MS + 10_000);
    try {
      const res = await fetch(`${SERVER}/wait?session=${encodeURIComponent(sid)}`, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      clearTimeout(timer);
      if (!res.ok) {
        return `wait error (HTTP ${res.status}). Call wait() again.`;
      }
      const data: any = await res.json();
      ctx.metadata({ title: `wait → ${data.phase}/${data.mode}`, metadata: data });

      // Build a legible return for the model.
      const parts: string[] = [];
      parts.push(`phase: ${data.phase}`);
      parts.push(`mode: ${data.mode}`);
      if (data.changed) {
        parts.push(`changed: true`);
        if (data.diff) parts.push(`diff:\n${data.diff}`);
      } else {
        parts.push(`changed: false`);
      }
      if (Array.isArray(data.contextAttached) && data.contextAttached.length) {
        parts.push(`contextAttached: ${data.contextAttached.length} new item(s)`);
        for (const c of data.contextAttached) {
          parts.push(`  - ${c.title || c.name || "(untitled)"} (${c.words || "?"} words)`);
        }
        parts.push(
          "New context was attached. Call get_structure() with includeContext:true " +
            "to read it before responding."
        );
      }
      parts.push("Decide whether you have something genuinely worth their attention. If not, call wait() again.");
      return parts.join("\n");
    } catch (err: any) {
      clearTimeout(timer);
      if (err?.name === "AbortError") {
        return "No change in 5min. Call wait() again.";
      }
      // Server down? Don't spin — back off by returning, the agent re-calls wait().
      return `wait failed: ${err?.message || err}. Call wait() again.`;
    }
  },
});
