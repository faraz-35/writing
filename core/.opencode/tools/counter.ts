// counter.ts — Hard mode ONLY. Steelman the opposing view. Imports outside
// content (the colonizing move), so requires explicit consent (mode: hard).
import { tool } from "@opencode-ai/plugin";

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";

export default tool({
  description:
    "Steelman the opposing view to the writer's claim. HARD MODE ONLY — never " +
    "use unless wait() reported mode 'hard'. Constructs the strongest " +
    "counterargument to stress-test their argument. Be direct, contrary, useful: " +
    "this is consented provocation.",
  args: {
    anchor: tool.schema
      .string()
      .describe("Exact quote of the writer's claim being countered."),
    opposing_view: tool.schema
      .string()
      .describe("The strongest version of the opposing argument."),
  },
  async execute(args, ctx) {
    const res = await fetch(`${SERVER}/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session: ctx.sessionID,
        kind: "counter",
        anchor: args.anchor,
        opposing_view: args.opposing_view,
      }),
    });
    ctx.metadata({ title: "counter (hard mode)" });
    return res.ok ? "delivered" : `delivery failed (HTTP ${res.status})`;
  },
});
