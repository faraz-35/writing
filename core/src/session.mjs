// session.mjs — resolves the session-id seam between the surface and the agent.
//
// opencode mints its own session id (ses_…) on first run; the surface knows a
// client-chosen id (or none). These must map to one logical session so that:
//   - the surface's POST /doc updates the same store the agent's wait() reads
//   - the agent's push() lands in the suggestion queue the surface drains
//
// Resolution: the surface may start without an id (we mint a client id). When
// the driver's first opencode run reports its real ses_ id back, we register
// the alias. From then on both ids resolve to the same session record. Until
// the alias lands, the client id IS the canonical id (the agent hasn't
// connected its wait() yet anyway).

import * as store from "./store.mjs";

const aliases = new Map(); // anyId -> canonicalId
let canonicalId = null;

function rand() {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

export function mint() {
  return `wp_${rand()}`;
}

export function setCanonical(id) {
  canonicalId = id;
  store.getOrCreate(id);
}

export function getCanonical() {
  if (!canonicalId) canonicalId = mint();
  store.getOrCreate(canonicalId);
  return canonicalId;
}

// Register that `surfaceId` and `agentId` are the same logical session.
// We adopt the real agent id as canonical going forward, and migrate any
// state the surface created under the client id into the agent's record.
export function alias(surfaceId, agentId) {
  if (!surfaceId || !agentId || surfaceId === agentId) {
    aliases.set(agentId, agentId);
    canonicalId = agentId;
    store.getOrCreate(agentId);
    return;
  }
  aliases.set(surfaceId, agentId);
  aliases.set(agentId, agentId);
  canonicalId = agentId;

  const existing = store.get(surfaceId);
  const target = store.getOrCreate(agentId);
  if (existing && existing.doc && !target.doc) {
    target.doc = existing.doc;
    target.docVersion = existing.docVersion;
    target.title = existing.title;
    target.mode = existing.mode;
    target.phase = existing.phase;
    target.context = existing.context;
    target.suggestions = existing.suggestions;
    target.lastSeenContext = existing.lastSeenContext;
  }
}

// Resolve any incoming id (from surface OR tool) to the canonical one.
export function resolve(id) {
  if (id && aliases.has(id)) return aliases.get(id);
  if (canonicalId) return canonicalId;
  // Nothing aliased yet: use the provided id, or mint one for first contact.
  if (id) {
    store.getOrCreate(id);
    return id;
  }
  return getCanonical();
}

export function isAliased(id) {
  return aliases.has(id);
}
