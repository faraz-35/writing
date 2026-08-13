// store.mjs — in-memory per-session state for the writing partner.
//
// One session = one document + one persistent agent. The server holds the
// document text (kept current by the surface), the writer's current mode
// (passive/unstick/hard — only the writer sets it), the inferred phase
// (churn/stable — inferred from edit behavior), and attached context items.
//
// The /wait endpoint long-polls here: each session has a resolver queue. When
// doc/mode/context changes, all pending waiters for that session are released
// with the current state. While waiters are blocked, the agent process is
// suspended inside its wait() tool call — zero model activity, zero tokens.

function newSession(id) {
  return {
    id,
    doc: "",
    docVersion: 0,
    title: "",
    mode: "passive",
    phase: "stable",
    context: new Map(), // id -> { id, title, text, words }
    waiters: [], // pending wait() resolvers
    suggestions: [], // agent → surface, not yet collected
    suggestionVersion: 0,
    lastEdits: [], // timestamps of recent doc writes (for phase inference)
    lastSeenContext: new Set(), // ctx ids already announced to the agent
    lastDeliveredDocVersion: 0, // doc version the agent last saw via wait()
    lastDeliveredMode: "passive", // mode the agent last saw via wait()
    createdAt: Date.now(),
  };
}

const sessions = new Map();

export function getOrCreate(id) {
  let s = sessions.get(id);
  if (!s) {
    s = newSession(id);
    sessions.set(id, s);
  }
  return s;
}

export function get(id) {
  return sessions.get(id);
}

export function has(id) {
  return sessions.has(id);
}

export function list() {
  return [...sessions.keys()];
}

// Tear down a session: drop its doc, context, suggestions, everything. Used
// when the writer closes the partner — next activation starts fresh.
export function clear(id) {
  sessions.delete(id);
}

// ---- document + structure ----

export function setDoc(id, text) {
  const s = getOrCreate(id);
  const changed = s.doc !== text;
  if (changed) {
    s.doc = text;
    s.docVersion += 1;
    s.lastEdits.push(Date.now());
    const cutoff = Date.now() - 30_000;
    s.lastEdits = s.lastEdits.filter((t) => t >= cutoff);
    s.phase = inferPhase(s.lastEdits);
  }
  return { changed, session: s };
}

// churn = many edits in a short window (rapid rewrites, half-formed sentences).
// >= 4 edits within the trailing 30s window reads as active churn.
function inferPhase(recentEdits) {
  if (recentEdits.length >= 4) return "churn";
  return "stable";
}

export function setTitle(id, title) {
  const s = getOrCreate(id);
  s.title = title || "";
}

export function setMode(id, mode) {
  const s = getOrCreate(id);
  s.mode = mode;
  return s;
}

export function attachContext(id, item) {
  const s = getOrCreate(id);
  const isNew = !s.context.has(item.id);
  s.context.set(item.id, item);
  return { isNew, session: s };
}

export function detachContext(id, ctxId) {
  const s = getOrCreate(id);
  const removed = s.context.delete(ctxId);
  return { removed, session: s };
}

// newly-attached context the agent hasn't been told about yet
export function newContextForAgent(id) {
  const s = getOrCreate(id);
  const fresh = [];
  for (const [cid, item] of s.context) {
    if (!s.lastSeenContext.has(cid)) {
      fresh.push({ id: cid, title: item.title, words: item.words });
    }
  }
  for (const cid of s.context.keys()) s.lastSeenContext.add(cid);
  return fresh;
}

// ---- wait() long-poll support ----

// Is there state the agent hasn't seen yet? Used to decide whether wait()
// should return immediately (catch-up) or block. This closes the boot-window
// race: a doc posted while the agent was still booting isn't lost — the
// agent's first wait() returns it right away instead of blocking on nothing.
export function hasUndelivered(id) {
  const s = sessions.get(id);
  if (!s) return false;
  if (s.docVersion !== s.lastDeliveredDocVersion) return true;
  if (s.mode !== s.lastDeliveredMode) return true;
  return false;
}

// Mark the current state as delivered to the agent (called when wait()
// resolves, whether by catch-up or by a real change event).
export function markDelivered(id) {
  const s = sessions.get(id);
  if (!s) return;
  s.lastDeliveredDocVersion = s.docVersion;
  s.lastDeliveredMode = s.mode;
}

export function registerWaiter(id, resolve) {
  const s = getOrCreate(id);
  s.waiters.push(resolve);
  return s;
}

export function removeWaiter(id, waiter) {
  const s = sessions.get(id);
  if (!s) return;
  s.waiters = s.waiters.filter((w) => w !== waiter);
}

export function releaseWaiters(id, payload) {
  const s = sessions.get(id);
  if (!s) return;
  const waiters = s.waiters;
  s.waiters = [];
  for (const w of waiters) {
    try {
      w(payload);
    } catch {
      /* a dead waiter — ignore */
    }
  }
}

// ---- suggestions (agent → surface) ----

export function pushSuggestion(id, suggestion) {
  const s = getOrCreate(id);
  s.suggestions.push({
    ...suggestion,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: Date.now(),
  });
  s.suggestionVersion += 1;
  return s;
}

export function drainSuggestions(id) {
  const s = getOrCreate(id);
  const out = s.suggestions;
  s.suggestions = [];
  return out;
}

// ---- structure (paragraph map for anchoring) ----

export function structure(id, includeContext = false) {
  const s = getOrCreate(id);
  const paragraphs = s.doc
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p, i) => ({
      index: i,
      anchor: `p${i}`,
      firstLine: p.split("\n")[0].slice(0, 100),
      words: p.split(/\s+/).filter(Boolean).length,
    }));
  const words = s.doc.split(/\s+/).filter(Boolean).length;
  const out = {
    title: s.title,
    words,
    phase: s.phase,
    mode: s.mode,
    paragraphs,
  };
  if (includeContext) {
    out.context = [...s.context.values()].map((c) => ({ ...c }));
  }
  return out;
}

// A short, legible summary of how the doc changed for the agent.
export function diffSummary(id, prevText) {
  const s = getOrCreate(id);
  const prevParas = prevText.split(/\n{2,}/).filter((p) => p.trim()).length;
  const curParas = s.doc.split(/\n{2,}/).filter((p) => p.trim()).length;
  const curWords = s.doc.split(/\s+/).filter(Boolean).length;
  const prevWords = prevText.split(/\s+/).filter(Boolean).length;
  const dP = curParas - prevParas;
  const dW = curWords - prevWords;
  const parts = [`document now ${curWords} words across ${curParas} paragraphs`];
  if (dW !== 0 || dP !== 0) {
    parts.push(`(change: ${dW >= 0 ? "+" : ""}${dW} words, ${dP >= 0 ? "+" : ""}${dP} paragraphs)`);
  }
  return parts.join(" ");
}
