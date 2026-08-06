// set_mode.ts — used by the agent to read the writer's current mode intent.
// Modes (passive/unstick/hard) are set by the WRITER via gestures (/stuck,
// /challenge, selection+invoke), surfaced through wait(). The agent never sets
// the mode itself. This tool is a read-only probe the agent may use if it
// wants to re-check the current mode between waits without consuming a wait
// cycle. (Kept minimal — wait() already carries mode.)
import { tool } from "@opencode-ai/plugin";

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";

export default tool({
  description:
    "Read the writer's current relationship mode. Returns 'passive' | " +
    "'unstick' | 'hard'. Modes are set by the writer via gestures, never by " +
    "you. Prefer reading the mode from wait() — only call this if you need to " +
    "re-check between wait cycles.",
  args: {},
  async execute(_, ctx) {
    const res = await fetch(
      `${SERVER}/mode?session=${encodeURIComponent(ctx.sessionID)}`,
      { headers: { Accept: "application/json" } }
    );
    if (!res.ok) return `set_mode error (HTTP ${res.status}).`;
    const data: any = await res.json();
    return `mode: ${data.mode}`;
  },
});
