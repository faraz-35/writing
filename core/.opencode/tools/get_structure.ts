// get_structure.ts — gives the agent a cheap view of the doc + attached
// context without re-deriving it. The agent already holds the doc in session
// context, but a paragraph map with stable anchors is required for accurate
// anchoring (every intervention must point at specific words). Also exposes
// attached context on demand (DESIGN §11 open question — resolved: yes, build
// it for v1).
import { tool } from "@opencode-ai/plugin";

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";

export default tool({
  description:
    "Get the current document's paragraph map (index, anchor id, first line, " +
    "word count) and optionally the full list of attached context items with " +
    "their text. Use this to anchor interventions accurately and to read " +
    "newly-attached context. Call once to orient at session start, and again " +
    "whenever wait() reports contextAttached.",
  args: {
    includeContext: tool.schema
      .boolean()
      .optional()
      .describe("If true, return the full text of all attached context items."),
  },
  async execute(args, ctx) {
    const sid = ctx.sessionID;
    const url = new URL(`${SERVER}/structure`);
    url.searchParams.set("session", sid);
    if (args.includeContext) url.searchParams.set("includeContext", "true");
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return `get_structure error (HTTP ${res.status}).`;
    const data: any = await res.json();
    ctx.metadata({ title: "get_structure", metadata: { paras: data.paragraphs?.length } });

    const out: string[] = ["DOCUMENT STRUCTURE"];
    if (data.title) out.push(`title: ${data.title}`);
    out.push(`words: ${data.words}`);
    out.push(`phase: ${data.phase}`);
    out.push("");
    out.push("PARAGRAPHS:");
    for (const p of data.paragraphs || []) {
      out.push(
        `[${p.index}] anchor=${p.anchor} words=${p.words}\n    ${p.firstLine}`
      );
    }
    if (args.includeContext && Array.isArray(data.context) && data.context.length) {
      out.push("");
      out.push("ATTACHED CONTEXT:");
      for (const c of data.context) {
        out.push(`=== ${c.title || c.name || "(untitled)"} (${c.words} words) ===`);
        out.push(c.text || "");
        out.push("");
      }
    }
    return out.join("\n");
  },
});
