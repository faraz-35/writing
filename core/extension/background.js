// Writing Partner — background event page.
//
// One job: fetch to the local server ON BEHALF of content scripts. In Firefox
// a content-script fetch is treated as coming from the page, so the page's CSP
// can block the call to 127.0.0.1. A background fetch runs in the extension's
// own context with full host permissions, so it just works. (Same reason
// application-filler routes its fetches through here.)
//
// There is NO write-back here. The extension never sets a field's value — that
// invariant is the whole point of this product (DESIGN §10). The surface only
// reads the field and renders suggestions near it.

const SERVER = "http://127.0.0.1:8787";

async function postJson(path, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(`${SERVER}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      /* non-JSON */
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function getJson(path) {
  const res = await fetch(`${SERVER}${path}`, { signal: AbortSignal.timeout(30000) });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }
  return { ok: res.ok, status: res.status, data };
}

async function deleteJson(path) {
  const res = await fetch(`${SERVER}${path}`, { method: "DELETE", signal: AbortSignal.timeout(30000) });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }
  return { ok: res.ok, status: res.status, data };
}

function messageForError(e) {
  if (e?.name === "AbortError") return "The server took too long to respond.";
  if (/network|failed to fetch/i.test(e?.message || "")) {
    return `Can't reach the writing-partner server at ${SERVER}. Is "npm run server" running in core/?`;
  }
  return e?.message || "Request failed.";
}

browser.runtime.onMessage.addListener((msg) => {
  if (!msg?.type) return undefined;

  return (async () => {
    try {
      switch (msg.type) {
        case "DOC": {
          const r = await postJson("/doc", { text: msg.text, title: msg.title });
          return r.ok ? { ok: true } : { error: r.data.error };
        }
        case "MODE": {
          const r = await postJson("/mode", { mode: msg.mode });
          return r.ok ? { ok: true, mode: msg.mode } : { error: r.data.error };
        }
        case "ATTACH_CONTEXT": {
          const r = await postJson("/context", { id: msg.id, title: msg.title, text: msg.text });
          return r.ok ? { ok: true, id: r.data.id } : { error: r.data.error };
        }
        case "DETACH_CONTEXT": {
          const r = await deleteJson(`/context/${encodeURIComponent(msg.id)}`);
          return r.ok ? { ok: true } : { error: r.data.error };
        }
        case "LIST_CONTEXT": {
          const r = await getJson("/context");
          return r.ok ? { items: r.data.items } : { error: r.data.error };
        }
        case "SUGGESTIONS": {
          const r = await getJson("/suggestions");
          return r.ok ? { items: r.data.items } : { error: r.data.error };
        }
        case "SESSION": {
          const r = await postJson("/session", msg.id ? { id: msg.id } : {});
          return r.ok ? { session: r.data.session } : { error: r.data.error };
        }
        case "STOP": {
          // Writer closed the partner: stop the agent + clear context server-side.
          const r = await deleteJson("/session");
          return r.ok ? { ok: true } : { error: r.data.error };
        }
        case "HEALTH": {
          const r = await getJson("/health");
          return r.ok ? r.data : { error: r.data.error, reachable: false };
        }
        default:
          return { error: `Unknown message type: ${msg.type}` };
      }
    } catch (e) {
      return { error: messageForError(e) };
    }
  })();
});

// On-demand content-script injection (mirrors application-filler): tabs that
// were already open when the extension loaded never received content.js.
async function ensureContentScript(tabId) {
  try {
    await browser.tabs.sendMessage(tabId, { type: "TOGGLE_PARTNER" });
  } catch {
    try {
      await browser.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      await browser.tabs.sendMessage(tabId, { type: "TOGGLE_PARTNER" });
    } catch {
      /* privileged page */
    }
  }
}

browser.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== "toggle-partner") return;
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (tab?.id) await ensureContentScript(tab.id);
});
