// reflect.ts — Tier 2: mirrors a tension in the writer's own argument. NO fix
// offered. Place their statements side by side; let them notice. Non-
// transactional — there is no accept button (that would imply a fix exists).
import { tool } from "@opencode-ai/plugin";

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";

export default tool({
  description:
    "Mirror a tension in the writer's own argument. Tier 2 thinking feedback. " +
    "NO fix offered. Technique: place two of their own statements side by side " +
    "and let them notice — don't diagnose, don't resolve. Use for tensions, " +
    "unsupported claims, gaps, structural issues. Prioritize the load-bearing " +
    "whisper: only flag when the claim is load-bearing AND being built on AND " +
    "inverting it would undo downstream reasoning. Frame as a path concern, " +
    "never a verdict.",
  args: {
    anchor: tool.schema
      .string()
      .describe("Exact quote of the writer's words this points at, with paragraph index."),
    observation: tool.schema
      .string()
      .describe("The mirror. Place their statements side by side; do not diagnose or resolve."),
    type: tool.schema.enum(["tension", "unsupported", "gap", "structural"]),
  },
  async execute(args, ctx) {
    const res = await fetch(`${SERVER}/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session: ctx.sessionID,
        kind: "reflect",
        anchor: args.anchor,
        observation: args.observation,
        type: args.type,
      }),
    });
    ctx.metadata({ title: `reflect (${args.type})` });
    return res.ok ? "delivered" : `delivery failed (HTTP ${res.status})`;
  },
});
