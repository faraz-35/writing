// cite.ts — Hard mode ONLY. Bring in an external finding/source. Imports
// outside content, requires explicit consent (mode: hard).
import { tool } from "@opencode-ai/plugin";

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";

export default tool({
  description:
    "Bring in an external finding/source bearing on the writer's claim. HARD " +
    "MODE ONLY — never use unless wait() reported mode 'hard'. The source must " +
    "bear on a claim the writer actually made; do not introduce new claims via " +
    "the citation.",
  args: {
    anchor: tool.schema
      .string()
      .describe("Exact quote of the writer's claim this source bears on."),
    source: tool.schema.string().describe("The source (title, author, where to find it)."),
    finding: tool.schema.string().describe("The finding from that source, stated plainly."),
  },
  async execute(args, ctx) {
    const res = await fetch(`${SERVER}/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session: ctx.sessionID,
        kind: "cite",
        anchor: args.anchor,
        source: args.source,
        finding: args.finding,
      }),
    });
    ctx.metadata({ title: "cite (hard mode)" });
    return res.ok ? "delivered" : `delivery failed (HTTP ${res.status})`;
  },
});
