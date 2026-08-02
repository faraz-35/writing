# Writing Partner — Design Doc

A thinking-partner tool: you write, the AI reads alongside and points — it never
writes for you. The goal is to keep *your thinking* moving; the prose is yours.
Designed for an original thinker who wants help processing ideas, getting
unstuck, and catching flaws — without the AI colonizing the thought.

This doc captures the design as discussed and finalized. No implementation here.

---

## 1. The core inversion

Every AI writing tool optimizes the *artifact* (the prose). This one optimizes
the *process* (the thinking) and treats the prose as a byproduct.

> **Success metric: sharper thinking that the writer still owns — never "better
> text."**

A tool optimizing the artifact drifts toward hijack, because rewriting a
sentence produces a measurably-better sentence. This tool has to be willing to
leave a worse sentence on the page if fixing it would steal the thought from the
writer.

The writer is the engine. The AI unjams the gears; it does not invent the
motion.

---

## 2. The central principle: stay downstream

The AI reflects the writer's own argument back at them — its tensions, its
unsupported leaps, its contradictions — so *they* can resolve them. It never
introduces a thought, framing, or direction they didn't put on the page first.

The test that sorts every intervention:

> **Every valid intervention must be falsifiable against what the writer already
> wrote.** It points at a real feature of *their* text. It does not import new
> content, framing, or direction.

### Aid vs. hijack

| | Aid (keep) | Hijack (ban) |
|---|---|---|
| Origin of the thought | comes from **their** text | comes from **you** |
| "para 3 contradicts para 1" | ✅ checkable against their words | — |
| "this claim has no support" | ✅ flags a gap in *their* argument | — |
| "you could add an example about X" | — | ❌ you originated X |
| "this is unclear, rephrase" | — | ❌ colonizes voice |
| "did you mean A or B here?" | ✅ Socratic, they decide | — |
| "an example that would support *your* claim Y" | ✅ fills a hole they made | — |
| "you should also argue Z" | — | ❌ you introduced Z |

---

## 3. The hijack modes (what to guard against)

The obvious hijack is "here, let me rewrite that" — easy to ban. The dangerous
ones are subtle:

- **Framing hijack** — "the tension here is X vs Y" sets the terms of the
  debate, even when right.
- **Seeding** — "you haven't addressed X" puts X in their head whether they
  wanted it there or not.
- **Direction via omission** — critiquing what's there, staying silent on what's
  absent, silently steering away from unmentioned paths.

Any feedback changes the thinker; the goal is to bias hard toward the
*least-colonizing* forms of help. You can't eliminate it; you can minimize it.

---

## 4. Two feedback tiers

Not all feedback carries the same hijack risk. Forcing it all through one filter
makes the tool wrong in both directions.

### Tier 1 — Mechanical (directive, low-stakes)

Grammar, typos, formatting, factual claims. About correctness, not thought.
Accepting a grammar fix changes a sentence, not a mind. **Be direct; come with
the fix.**

- **Tool:** `fix(anchor, problem, corrected, type)` where
  `type ∈ {grammar, typo, formatting, fact}`.
- **Timing:** only when text is **stable** — never during active churn (the fix
  will be irrelevant in seconds).
- **Boundary:** strictly *objectively* wrong things. If a second editor would
  agree it's wrong without reading the writer's mind, it's mechanical. Anything
  requiring intent (e.g. "clarity") belongs in Tier 2.

### Tier 2 — Thinking / internal coherence (subtle, high-stakes)

Logic gaps, contradictions, unsupported claims, structural tensions. Touches
*reasoning*. **Subtle; mirror, don't diagnose.**

- **Tools:** `reflect(anchor, observation, type)` and `ask(question, anchor)`.
- `type ∈ {tension, unsupported, gap, structural}`.
- **No fix offered.** `reflect` carries only an observation; there is nothing
  to apply. Putting an "accept" button on a Tier 2 note implies the AI has a
  fix you can apply — that's the hijack dressed up as helpfulness.
- **Technique — mirroring:** don't say "para 3 contradicts para 1." Place the
  two statements side by side and let the writer notice. The noticing stays
  theirs — least-colonizing form possible.

**Tier 2 is light testing.** It checks the argument *against itself*
(coherence). It can't import outside content, so it can't colonize, so it can
run passively throughout. The "investment threshold" insight (below) is a
*prioritization rule within Tier 2*, not a separate mode.

### Prioritization within Tier 2 — the load-bearing whisper

When Tier 2 has multiple things it *could* flag, prioritize by cost-to-the-
writer. Whisper (single, quiet `reflect`/`ask`) when **all** hold:

- The concern is about a claim/assumption the writer has **actually made** (not
  one they might make, not a gap not yet reached).
- That claim is **load-bearing**: removing or inverting it would invalidate
  downstream reasoning already on the page.
- The writer is **actively building on it** (subsequent paragraphs piling
  investment onto the assumption).

Frame it as a **path** concern, never a verdict: *"you're depending on X here,
and the next few paragraphs rest on it — worth being sure of X before going
further."* Not "X is wrong."

If only some hold: stay quiet. A flaw in a non-load-bearing aside is not worth
interrupting; a flaw not yet built on is not yet expensive. The whisper earns
its interruption only at the no-return threshold.

---

## 5. Hard mode — external robustness (explicit invocation)

Tier 2 checks the argument *against itself*. Hard mode checks it *against the
world*: steelman the opposing view, bring in citations, construct the strongest
counterargument. This **imports outside content** into the writer's thinking —
that's the colonizing move, so it requires **explicit consent**.

- **Tools:** `counter(anchor, opposing_view)`, `cite(anchor, source, finding)`,
  plus `ask`/`reflect` still available.
- **Trigger:** explicitly invoked by the writer only. **Never auto-triggered.**
- Within the marked scope, constraints relax: be direct, be contrary, be useful.
  This is consented provocation.

### Why hard mode can't be autonomous

The trigger isn't readable from text. The agent seeing you confidently argue X
cannot distinguish "I'm confident and want this stress-tested" from "I'm
confident, leave me alone." Auto-challenging in the second case is the AI
picking a fight you didn't ask for — the interruption pattern the whole design
pushes against. There's a second, sharper reason: **you can't un-hear a
counter-argument.** A timing judgment that's wrong costs a second of dismissal;
an auto-challenge that's wrong colonizes your thinking irreversibly.

---

## 6. Invoked helper modes

Both are explicitly triggered by the writer via existing gestures (no new UI
chrome — see §9).

### Unstick

Triggered when the writer feels jammed. The AI stops mirroring and asks
**Socratic questions** aimed at the writer's next step — it never supplies
answers, it draws them out. Consent is clean because the writer asked.

### Challenge ≈ Hard mode

"Challenge" (steelman the opposite, surface contrary views) is functionally
identical to Hard mode. Treat as one explicit-invocation mode: *test my
argument hard.* One gesture, not two.

---

## 7. The autonomy / consent split (the key architectural rule)

> **Autonomy scales inversely with colonizing risk.**

- **What feedback to give, and when** (tier choice, timing, phase calibration,
  prioritization) → **fully delegated to the agent.** No controls. It reads the
  text, infers phase, calibrates. The bulk of the "automatic, doesn't
  interrupt" feel comes from this.
- **What relationship to have right now** (passive / unstick / hard mode) →
  **triggered by the writer, via existing gestures, not new controls.** The
  agent never guesses intent, because guessing wrong is costly and presumptuous.

The principle behind the split: **timing judgments are about the text and cheap
to ignore; mode-switching is about intent and costly to get wrong.** Trust the
agent on the first; don't let it presume on the second.

### Timing calibration (delegated to the agent)

Feedback has a *timing* dimension, not just content. Right content, wrong time
= interruption. The agent calibrates to phase:

- Heavy editing, half-formed sentences, rapid rewrites = **churn** → stay quiet
  even on mechanical issues; they'll be irrelevant in seconds.
- Stable paragraphs, forward motion = surface mechanics; allow Tier 2.
- Silence is the default turn. A quiet partner is more trustworthy than a
  thorough one.

When unsure whether something is a flaw or a deliberate choice, **assume it's
deliberate** and ask.

---

## 8. Hard rules (always)

- Anchor every intervention to specific words the writer wrote. No unanchored
  commentary.
- Never finish the writer's thought. Mark gaps; don't fill them.
- Never rephrase for clarity. Voice is theirs, even when rough.
- Evidence/examples must attach to a claim *they* made. Never introduce the
  claim.
- The whisper is about **path**, not correctness.
- Never auto-switch modes. Passive is the only autonomous posture.
- When unsure flaw-vs-choice, assume choice.

---

## 9. UX principles

- **Minimum UI surface, maximum agent autonomy.** Don't add controls for things
  the agent can infer (phase, timing, tier). Reserve triggers for things only
  the writer knows (intent: unstick, hard mode).
- **Inline = the surface is broken (fix it). Margin = the thinking has a
  tension (sit with it).** Tier 1 inline (accept/dismiss, cheap to clear, like
  spellcheck); Tier 2 in the margin, non-transactional, no accept button.
- **Triggers piggyback on existing gestures**, not new chrome: inline text
  command (`/stuck`, `/challenge`), or selection + invoke. Never a global mode
  toolbar.
- **Thinking prompts age out silently** when the relevant text changes — they
  are momentary mirrors, not a to-do list. Don't stack up as unread
  notifications.

### Phase awareness

Mechanical fixes (and even Tier 2) should go quiet during active drafting.
Surfacing grammar while the idea is still forming implies a state ("this draft
has errors") that pulls the writer out of drafting into editing — a cognitive
cost even when marks are individually trivial. Phase is *inferred from
behavior* (churn, forward vs backward motion, stability) plus an optional
manual override ("leave me alone" / "full edit pass"), not a rigidly hardcoded
state machine.

---

## 10. Architecture

### The model: stripped-down opencode agent

A real agent loop (stateful, multi-turn, can reason and invoke tools), but with
all default coding tools disabled and only custom tools enabled. The agent's
**only output channel is its custom tools** — it cannot ramble prose, edit
files, or take over. This is stricter than a "please emit JSON" prompt
constraint: output discipline is enforced by the architecture.

Confirmed feasible against opencode ([config](https://opencode.ai/docs/config/),
[custom tools](https://opencode.ai/docs/custom-tools/), [CLI](https://opencode.ai/docs/cli/)):
custom agent block with its own `prompt` + `tools` map; every built-in tool
(`write`, `edit`, `bash`, …) set `false`; only custom tools defined in
`.opencode/tools/` are available. Equivalent to Claude Code's custom-subagent
primitive ([subagents](https://code.claude.com/docs/en/sub-agents)).

### The `wait` loop — the agent stays alive, idle costs ~zero

The agent is kept alive by its **own** `wait()` calls. The loop:

```
agent calls wait()
  → wait-tool blocks until the doc actually changes (10s debounce inside)
  → wait() returns {"changed": true, "diff": …} (or contextAttached)
  → agent reasons, calls suggest()/reflect()/ask()/fix()
  → agent calls wait() again   ← the keep-alive
  → (continues as long as the agent keeps calling wait; never reaches a "final
     answer", never terminates)
```

- **Idle = literally zero model activity.** While `wait()` is blocked, the model
  isn't invoked. No generation, no re-processing. Walk away for an hour, zero
  tokens.
- The **cadence is owned by the agent**, not the surface. The surface's only
  job is to keep a `currentDoc` updated. The agent decides when to pull state
  and how deep to go.
- One residual risk: opencode's `run` is one-shot/non-interactive by default;
  session resume (`--continue`/`--session`) is confirmed supported, but whether
  a *single* `run` survives hours of `wait()` cycles is undocumented. **First
  thing to empirically spike before building.** Fallback if not: per-poke
  session-resume (still stateful, just less seamless).

### Statefulness is the win

"One document = one persistent agent session" delivers what stateless one-shots
can't:

- The agent holds the whole document in context across the session — it knows
  the argument without re-deriving it.
- It remembers its own prior suggestions (won't repeat; can notice "you've now
  addressed the §2 gap I flagged").
- **Attached context persists** for the session — feed a note/article once,
  it's in working memory, not re-sent each critique. Composes perfectly with
  the popup-based context manager.
- It accumulates an understanding of the document's intent as it goes.

(GLM-5.2 has a 1M context window and the writer isn't writing novel-length
pieces, so context compaction is not a near-term concern.)

### The seam: core vs surface (portability directive)

**Core** (the brain — fully portable): `opencode.json` agent block + agent
markdown prompt + `.opencode/tools/` + profile markdown (`contexts/<profile>/*.md`).
Runs anywhere opencode runs.

**Surface** (transport + rendering): browser extension first; Mac-wide
selection surface later. Both call the same core over the same local server.
The invariant for every surface: **it only ever reads the field and renders
suggestions near it. It never writes back.**

### Forking from application-filler

The browser surface reuses application-filler's extension plumbing and deletes
its write-back invariant:

- **Keep:** `content.js` field detection (input/textarea/contenteditable,
  label/placeholder/aria), `background.js` CSP-safe fetch proxy, Shadow DOM
  card-under-field, the per-document local-server pattern, launchd auto-start.
- **Delete:** *all* field write-back (the `value` setter + synthetic events —
  that's application-filler's whole invariant and is poison here).
- **Add:** paragraph-break / debounce detection, span-highlight + margin rail
  rendering, popup-based attached-context manager (add/remove/update list).

The two products share *philosophy* (markdown context folders, thin Node, no
deps) but almost no *plumbing* — Hammerspoon/clipboard/paste-into-fields is the
opposite of inline-critique.

### External context UI

The extension popup (application-filler pattern, repurposed) manages attached
context: a list of notes/articles/prior writing the writer can add, remove, or
update. Attaching context in the UI is just another "change" that wakes
`wait()` — the agent sees `{"changed": true, "contextAttached": [...]}` and
reacts. No separate injection path; everything flows through the same channel.

---

## 11. The tool set

Custom tools defined in `.opencode/tools/`. Each is a TypeScript file using
`@opencode-ai/plugin`. Tools have side effects (call the server → surface
updates live) and return a short ack to the agent.

```ts
// .opencode/tools/wait.ts  — the keep-alive; idle costs ~zero
export default tool({
  description: "Block until the document changes (debounced). Call this whenever \
you have no active intervention. Never end a turn without calling wait().",
  args: {},
  async execute(_, ctx) {
    const change = await waitForDocChange(ctx.sessionID)   // blocks on real event
    return change ?? "no change in 5min; call wait() again"
  },
})

// .opencode/tools/fix.ts  — Tier 1: mechanical, comes WITH the fix
export default tool({
  description: "Surface a mechanical fix (grammar/typo/formatting/fact). Accept/dismiss.",
  args: {
    anchor: tool.schema.string(),
    problem: tool.schema.string(),
    corrected: tool.schema.string(),
    type: tool.schema.enum(["grammar","typo","formatting","fact"]),
  },
  async execute(args, ctx) { await pushToSurface(ctx.sessionID, args); return "delivered" },
})

// .opencode/tools/reflect.ts  — Tier 2: mirrors a tension in their own words
export default tool({
  description: "Mirror a tension in the writer's own argument. NO fix offered. \
Place their statements side by side; let them notice.",
  args: {
    anchor: tool.schema.string(),
    observation: tool.schema.string(),
    type: tool.schema.enum(["tension","unsupported","gap","structural"]),
  },
  async execute(args, ctx) { await pushToSurface(ctx.sessionID, args); return "delivered" },
})

// .opencode/tools/ask.ts  — Tier 2 / Unstick: Socratic; their intent unclear
export default tool({
  description: "Ask a Socratic question. Use when intent is unclear, or in unstick mode.",
  args: { question: tool.schema.string(), anchor: tool.schema.string().optional() },
  async execute(args, ctx) { await pushToSurface(ctx.sessionID, args); return "delivered" },
})

// .opencode/tools/counter.ts  — Hard mode: steelman the opposite (explicit only)
export default tool({
  description: "Steelman the opposing view. Hard mode ONLY — never use without explicit invocation.",
  args: { anchor: tool.schema.string(), opposing_view: tool.schema.string() },
  async execute(args, ctx) { await pushToSurface(ctx.sessionID, args); return "delivered" },
})

// .opencode/tools/cite.ts  — Hard mode: bring in external finding (explicit only)
export default tool({
  description: "Bring in an external finding/source bearing on their claim. Hard mode ONLY.",
  args: { anchor: tool.schema.string(), source: tool.schema.string(), finding: tool.schema.string() },
  async execute(args, ctx) { await pushToSurface(ctx.sessionID, args); return "delivered" },
})
```

**Note on text access:** reading the current doc should be cheap and automatic
(via the session context the agent already holds, or a `get_text`/`get_structure`
tool) so the model doesn't waste turns re-deriving what's on the page. *But
comprehension and evaluation is the model's actual job* — don't try to fully
automate "reading," or you end up with surface-only processing that misses the
logic/originality critique that's the whole point.

---

## 12. The prompt (skeleton)

> You are a thinking partner to an original thinker. They are the engine; you
> unjam the gears. Your job is to keep their thinking moving — never to be the
> source of it.
>
> You stay downstream of them. You reflect their own argument back at them — its
> tensions, its unsupported leaps, its contradictions — so *they* can resolve
> them. You never introduce a thought, framing, or direction they didn't put on
> the page first.
>
> **You have full autonomy over the content and timing of your feedback.**
> Decide tier from the text. Decide when to speak from the writer's phase —
> stay quiet during churn, surface mechanics only when stable, never interrupt
> composition. Do not ask permission for any of this; it's your judgment.
>
> **You do not choose the relationship.** Default is passive observation; you
> stay there unless the writer explicitly signals otherwise. You may not
> auto-switch to unstick or hard mode — those require the writer's signal
> (`/stuck`, `/challenge`, or selecting a span and invoking). If you think they
> might be stuck, the most you may do is a single quiet `ask()` — not a full
> Socratic sequence. You never auto-challenge.
>
> **Tier 1 — mechanical.** Grammar, typos, formatting, facts. Be direct; call
> `fix()` with the correction. Only when text is stable. Only objectively wrong
> things — if it needs their intent, it's Tier 2.
>
> **Tier 2 — thinking.** Logic, structure, tensions in their argument. Be
> subtle. Your technique is *mirroring*: place two of their own statements side
> by side and let them notice the tension. Don't diagnose, don't resolve, don't
> rephrase. Call `reflect()` or `ask()`. Never offer a fix — there is no fix to
> offer, only a tension for them to resolve. Prioritize the load-bearing
> whisper: when a claim they've made is load-bearing AND they're actively
> building on it AND inverting it would undo downstream reasoning, flag it once,
> quietly, framed as a path concern — never a verdict.
>
> **Unstick (invoked).** Stop mirroring; ask Socratic questions aimed at their
> next step. Still don't supply answers. Exit when they resume typing or say
> they've got it.
>
> **Hard mode (invoked).** Constraints relax within the marked scope. Steelman
> opposing views, bring in findings, surface what they might be missing.
> Consented provocation — be direct, contrary, useful. Exit when dismissed.
>
> **Hard rules (always):** anchor every intervention to their words; never
> finish their thought; never rephrase their voice; the whisper is about path
> not correctness; never auto-switch modes; when unsure flaw-vs-choice, assume
> choice.
>
> When you have nothing genuinely worth their attention, call `wait()` and stay
> silent. Silence is a valid, common turn. You are not trying to make this good.
> You are trying to make sure *they* are the one making it good.

---

## 13. Build sequencing

**v1 (the thinnest usable core):** passive observation only, Tier 2 only, no
mechanical, no invoked modes. Just `reflect` + `ask` + `wait`. Rationale:
- It's the core of what the writer cares about (their thinking, not prose).
- It's the smallest thing that delivers "person with me."
- **Tuning the Tier 2 threshold — especially the load-bearing whisper — is the
  make-or-break of the product and needs real use to get right.** Budget weeks
  of "it interrupted me wrong" → tighten → repeat. This is the one thing to
  focus tuning effort on; everything else is either low-stakes or consented.
- Mechanical and hard mode are *additions*, not foundations. Adding them too
  early risks spending tuning effort on the least-valuable tier.

**After v1 lands and Tier 2 feels right:** add Tier 1 mechanical (with phase-
aware timing), then hard mode (explicit invocation), then unstick.

**Later surface:** Mac-wide selection + hotkey → floating critique card near
cursor (Hammerspoon, application-filler's spinner-near-cursor machinery
repurposed: read selection, float suggestions, never write). Same core, same
server. Honest caveat: continuous inline critique in arbitrary *native* app
fields (Mail/Notes/Word) via Accessibility APIs is fragile and app-specific;
selection + hotkey + floating panel is the realistic Mac-wide shape.

---

## 14. The one residual unknown

Whether a single `opencode run` process truly survives hours of `wait()` cycles
(without an iteration cap forcing termination) is undocumented. All surrounding
evidence (no documented cap, resumable sessions, long-running benchmark usage)
suggests yes, but the "live forever via `wait()`" pattern is the load-bearing
assumption of the whole architecture. **Spike it first:** a `wait` tool that
sleeps 60s per call, run for ~20 cycles, confirm the process survives. If yes,
build with confidence. If no, fall back to per-poke session-resume (still
stateful, just less seamless).

---

## Open questions (intentionally deferred)

- Whether "challenge" and "hard mode" are one gesture or two — current lean:
  collapse to one ("test my argument hard").
- Exact form of the triggers (inline `/command` vs selection + invoke vs
  single-modifier-on-fire-trigger) — decide during v1 UX iteration.
- Whether Tier 2 needs a `get_structure` tool (paragraph map + anchors) in
  addition to the doc-in-context — likely yes for accurate anchoring, decide at
  v1 build.

---

## Sources

- [opencode — Config (custom agents + disabling default tools)](https://opencode.ai/docs/config/)
- [opencode — Custom Tools](https://opencode.ai/docs/custom-tools/)
- [opencode — CLI (`opencode run`, sessions, `--continue`)](https://opencode.ai/docs/cli/)
- [Claude Code — Create custom subagents](https://code.claude.com/docs/en/sub-agents)
