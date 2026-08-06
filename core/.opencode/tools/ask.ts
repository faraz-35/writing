// ask.ts — Tier 2 / Unstick: a Socratic question. Use when intent is unclear,
// or in unstick mode to draw the writer toward their own next step. Never
// supply the answer.
import { tool } from "@opencode-ai/plugin";

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";

export default tool({
  description:
    "Ask a Socratic question. Use when the writer's intent is unclear (Tier 2) " +
    "or in unstick mode to draw them toward their own next step. Never supply " +
    "the answer — the question itself is the intervention. At most one quiet " +
    "ask() if you suspect they're stuck; do not launch a Socratic sequence " +
    "unless mode is 'unstick'.",
  args: {
    question: tool.schema.string().describe("A single Socratic question."),
    anchor: tool.schema
      .string()
      .optional()
      .describe("Exact quote + paragraph index this points at, if applicable."),
  },
  async execute(args, ctx) {
    const res = await fetch(`${SERVER}/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session: ctx.sessionID,
        kind: "ask",
        question: args.question,
        anchor: args.anchor,
      }),
    });
    ctx.metadata({ title: "ask" });
    return res.ok ? "delivered" : `delivery failed (HTTP ${res.status})`;
  },
});
