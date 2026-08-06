// fix.ts — Tier 1: mechanical, directive. Comes WITH the correction. Inline
// (accept/dismiss), cheap to clear, like spellcheck. Only objectively wrong
// things, only when text is stable.
import { tool } from "@opencode-ai/plugin";

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";

export default tool({
  description:
    "Surface a mechanical fix (Tier 1). Grammar, typos, formatting, factual " +
    "claims. Comes WITH the corrected text. Be direct. ONLY when text is " +
    "stable (phase 'stable') — never during churn. ONLY objectively wrong " +
    "things: if a second editor would agree it's wrong without reading the " +
    "writer's mind, it's mechanical; if it needs their intent, it's Tier 2 " +
    "(use reflect/ask instead).",
  args: {
    anchor: tool.schema.string().describe("Exact quote of the text being fixed."),
    problem: tool.schema.string().describe("What's objectively wrong."),
    corrected: tool.schema.string().describe("The corrected text."),
    type: tool.schema.enum(["grammar", "typo", "formatting", "fact"]),
  },
  async execute(args, ctx) {
    const res = await fetch(`${SERVER}/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session: ctx.sessionID,
        kind: "fix",
        anchor: args.anchor,
        problem: args.problem,
        corrected: args.corrected,
        type: args.type,
      }),
    });
    ctx.metadata({ title: `fix (${args.type})` });
    return res.ok ? "delivered" : `delivery failed (HTTP ${res.status})`;
  },
});
