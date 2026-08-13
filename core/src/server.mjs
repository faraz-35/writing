// server.mjs — the hub. Binds to 127.0.0.1 ONLY (never network-reachable).
//
// Three clients talk to it:
//   1. The agent's custom tools (.opencode/tools/*.ts) — push suggestions,
//      long-poll /wait, read structure. This is the reverse direction from
//      application-filler: opencode → server, not server → opencode.
//   2. The browser extension — keep the doc current, set mode, attach/detach
//      context, poll for suggestions. The surface ONLY reads the field and
//      renders suggestions near it — it never writes back (DESIGN §10).
//   3. The driver — launches/supervises the agent process, reports the real
//      opencode session id back so surface id ↔ agent id are aliased.
//
// Every request is routed through session.resolve() so surface calls and tool
// calls address the same logical session regardless of which id they carry.
//
// CORS is permissive: localhost-only, so moz-extension:// calling us is safe.

import http from "node:http";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { appendFileSync } from "node:fs";
import * as store from "./store.mjs";
import * as session from "./session.mjs";
import { AgentDriver, isAvailable as driverAvailable } from "./driver.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOST = "127.0.0.1";
const PORT = Number(process.env.WRITING_PARTNER_PORT) || 8787;

const requestLogPath = join(__dirname, "..", "server.log");
function logLine(line) {
  const entry = `[${new Date().toISOString()}] ${line}\n`;
  process.stdout.write(entry);
  try {
    appendFileSync(requestLogPath, entry);
  } catch {
    /* best effort */
  }
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
};

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    ...CORS_HEADERS,
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

// ---- drivers: one supervised agent per logical session ----
const drivers = new Map(); // canonicalId -> AgentDriver

function ensureDriver(canonical) {
  if (drivers.has(canonical)) return drivers.get(canonical);
  const d = new AgentDriver(canonical);
  drivers.set(canonical, d);
  if (driverAvailable()) {
    d.start().catch((e) => logLine(`driver start failed for ${canonical}: ${e.message}`));
  } else {
    logLine(`driver for ${canonical} deferred — opencode not on PATH`);
  }
  return d;
}

// ---- the server ----

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    return res.end();
  }

  const url = new URL(req.url, `http://${HOST}`);
  const { pathname } = url;

  // ---------- liveness ----------
  if (req.method === "GET" && pathname === "/health") {
    return send(res, 200, {
      ok: true,
      opencode: driverAvailable(),
      sessions: store.list(),
    });
  }

  // ---------- alias: driver reports the real opencode session id ----------
  if (req.method === "POST" && pathname === "/alias") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return send(res, 400, { error: "Invalid JSON body." });
    }
    const { surfaceId, agentId } = body;
    if (!agentId) return send(res, 400, { error: "missing agentId" });
    session.alias(surfaceId, agentId);
    logLine(`POST /alias ${surfaceId || "(none)"} -> ${agentId}`);
    return send(res, 200, { ok: true, canonical: session.resolve(agentId) });
  }

  // ---------- session management ----------
  if (req.method === "POST" && pathname === "/session") {
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch {
      return send(res, 400, { error: "Invalid JSON body." });
    }
    if (body.id) {
      // Surface supplies its own id — adopt it as canonical for now; the
      // driver's /alias will reconcile it with the real ses_ id.
      session.setCanonical(body.id);
    }
    const canonical = session.getCanonical();
    ensureDriver(canonical);
    logLine(`POST /session -> ${canonical}`);
    return send(res, 200, { session: canonical });
  }

  // ---------- close: stop the agent + clear context ----------
  // The writer turned the partner off (hotkey). Stop the supervised opencode
  // process for this session and wipe the store (doc, context, suggestions) so
  // the next activation is a clean slate. The canonical id is reused.
  if (req.method === "DELETE" && pathname === "/session") {
    const canonical = session.resolve(null);
    const d = drivers.get(canonical);
    if (d) {
      d.stop();
      drivers.delete(canonical);
    }
    store.clear(canonical);
    logLine(`DELETE /session — agent stopped, context cleared (${canonical})`);
    return send(res, 200, { ok: true });
  }

  if (req.method === "GET" && pathname === "/sessions") {
    return send(res, 200, { sessions: store.list(), canonical: session.resolve(null) });
  }

  // ---------- surface → server: keep the doc current ----------
  if (req.method === "POST" && pathname === "/doc") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return send(res, 400, { error: "Invalid JSON body." });
    }
    const canonical = session.resolve(body.session);
    const prevDoc = store.get(canonical)?.doc ?? "";
    const { changed } = store.setDoc(canonical, body.text ?? "");
    if (body.title != null) store.setTitle(canonical, body.title);

    if (changed) {
      const s = store.get(canonical);
      const diff = store.diffSummary(canonical, prevDoc);
      const ctxNew = store.newContextForAgent(canonical);
      logLine(`POST /doc ${diff} phase=${s.phase}`);
      store.releaseWaiters(canonical, {
        phase: s.phase,
        mode: s.mode,
        changed: true,
        diff,
        contextAttached: ctxNew,
      });
    }
    return send(res, 200, { ok: true, version: store.get(canonical).docVersion });
  }

  // ---------- surface → server: writer sets the relationship mode ----------
  if (req.method === "POST" && pathname === "/mode") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return send(res, 400, { error: "Invalid JSON body." });
    }
    const mode = body.mode;
    if (!["passive", "unstick", "hard"].includes(mode)) {
      return send(res, 400, { error: "mode must be passive | unstick | hard" });
    }
    const canonical = session.resolve(body.session);
    store.setMode(canonical, mode);
    logLine(`POST /mode -> ${mode}`);
    store.releaseWaiters(canonical, {
      phase: store.get(canonical).phase,
      mode,
      changed: false,
      contextAttached: [],
    });
    return send(res, 200, { ok: true, mode });
  }

  // ---------- surface → server: attach context ----------
  if (req.method === "POST" && pathname === "/context") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return send(res, 400, { error: "Invalid JSON body." });
    }
    if (!body.text || !body.text.trim()) {
      return send(res, 400, { error: "context needs non-empty text" });
    }
    const canonical = session.resolve(body.session);
    const id = body.id || `ctx_${Math.random().toString(36).slice(2, 10)}`;
    const item = {
      id,
      title: (body.title || "(untitled)").slice(0, 120),
      text: body.text,
      words: body.text.split(/\s+/).filter(Boolean).length,
    };
    const { isNew } = store.attachContext(canonical, item);
    logLine(`POST /context ${isNew ? "added" : "updated"} ${item.title} (${item.words}w)`);
    if (isNew) {
      const ctxNew = store.newContextForAgent(canonical);
      store.releaseWaiters(canonical, {
        phase: store.get(canonical).phase,
        mode: store.get(canonical).mode,
        changed: false,
        contextAttached: ctxNew,
      });
    }
    return send(res, 200, { ok: true, id });
  }

  // ---------- surface → server: detach context ----------
  if (req.method === "DELETE" && pathname.startsWith("/context/")) {
    const ctxId = decodeURIComponent(pathname.slice("/context/".length));
    const canonical = session.resolve(null);
    store.detachContext(canonical, ctxId);
    logLine(`DELETE /context/${ctxId}`);
    return send(res, 200, { ok: true });
  }

  if (req.method === "GET" && pathname === "/context") {
    const canonical = session.resolve(null);
    const s = store.get(canonical);
    const items = s ? [...s.context.values()].map(({ id, title, words }) => ({ id, title, words })) : [];
    return send(res, 200, { items });
  }

  // ---------- surface polls agent suggestions ----------
  if (req.method === "GET" && pathname === "/suggestions") {
    const canonical = session.resolve(null);
    const items = store.drainSuggestions(canonical);
    return send(res, 200, { items });
  }

  // ---------- TOOL → server: long-poll wait() ----------
  if (req.method === "GET" && pathname === "/wait") {
    const requested = url.searchParams.get("session");
    const canonical = session.resolve(requested);
    const s = store.getOrCreate(canonical);
    const MAX_WAIT_MS = 5 * 60 * 1000;

    // Catch-up: if the doc/mode changed while the agent wasn't waiting (e.g. a
    // doc posted during the agent's boot window, before it first called wait()),
    // deliver that state now instead of blocking and missing it.
    if (store.hasUndelivered(canonical)) {
      const changed = s.docVersion !== s.lastDeliveredDocVersion;
      const diff = changed
        ? `document now ${s.doc.split(/\s+/).filter(Boolean).length} words across ${s.doc.split(/\n{2,}/).filter((p) => p.trim()).length} paragraphs`
        : null;
      const ctxNew = store.newContextForAgent(canonical);
      store.markDelivered(canonical);
      return send(res, 200, {
        phase: s.phase,
        mode: s.mode,
        changed,
        diff,
        contextAttached: ctxNew,
      });
    }

    const waiter = (payload) => {
      store.markDelivered(canonical);
      send(res, 200, payload);
    };
    store.registerWaiter(canonical, waiter);

    const timer = setTimeout(() => {
      store.removeWaiter(canonical, waiter);
      send(res, 200, { phase: s.phase, mode: s.mode, changed: false, contextAttached: [] });
    }, MAX_WAIT_MS);

    req.on("close", () => {
      clearTimeout(timer);
      store.removeWaiter(canonical, waiter);
    });
    return; // response handled by waiter or timer
  }

  // ---------- TOOL → server: deliver a suggestion ----------
  if (req.method === "POST" && pathname === "/push") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return send(res, 400, { error: "Invalid JSON body." });
    }
    const canonical = session.resolve(body.session);
    const { kind, ...rest } = body;
    if (!kind) return send(res, 400, { error: "missing kind" });

    // Mode gate: hard-mode-only tools are rejected unless mode is hard.
    if ((kind === "counter" || kind === "cite") && store.get(canonical)?.mode !== "hard") {
      logLine(`POST /push REJECTED ${kind}: mode is ${store.get(canonical)?.mode}`);
      return send(res, 403, { error: `${kind} requires hard mode` });
    }
    store.pushSuggestion(canonical, { kind, ...rest });
    logLine(`POST /push ${kind}`);
    return send(res, 200, { ok: true, delivered: true });
  }

  // ---------- TOOL → server: structure ----------
  if (req.method === "GET" && pathname === "/structure") {
    const requested = url.searchParams.get("session");
    const canonical = session.resolve(requested);
    const includeContext = url.searchParams.get("includeContext") === "true";
    return send(res, 200, store.structure(canonical, includeContext));
  }

  // ---------- TOOL → server: mode probe ----------
  if (req.method === "GET" && pathname === "/mode" && url.searchParams.get("session")) {
    const canonical = session.resolve(url.searchParams.get("session"));
    const s = store.get(canonical);
    return send(res, 200, { mode: s?.mode || "passive" });
  }

  return send(res, 404, { error: "Not found." });
});

server.listen(PORT, HOST, () => {
  console.log(`writing-partner server on http://${HOST}:${PORT}`);
  console.log(`  POST /doc          { text, title? }              surface keeps doc current`);
  console.log(`  POST /mode         { mode }                      writer's gesture (passive|unstick|hard)`);
  console.log(`  POST /context      { id?, title, text }          attach context`);
  console.log(`  DELETE /context/<id>                            detach context`);
  console.log(`  GET  /context                                   list attached context`);
  console.log(`  GET  /suggestions                               surface polls agent output`);
  console.log(`  POST /session     { id? }                       ensure session + launch driver`);
  console.log(`  POST /alias       { surfaceId, agentId }        driver reconciles ids`);
  console.log(`  GET  /health                                    liveness + opencode availability`);
  console.log("  ---- agent tools ----");
  console.log("  GET  /wait?session=                            LONG-POLL (blocks until change)");
  console.log("  POST /push         { kind, ... }               deliver suggestion to surface");
  console.log("  GET  /structure?session=&includeContext=       paragraph map + context");
  console.log("  GET  /mode?session=                            probe current mode");
  if (!driverAvailable()) {
    console.warn(
      "  WARNING: opencode binary not found. The agent won't launch until it's on " +
        "PATH (~/.opencode/bin) or OPENCODE_BIN is set."
    );
  }
});
