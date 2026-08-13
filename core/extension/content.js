// Writing Partner — content script.
//
// The surface. It does exactly two things, forever:
//   1. READ the field, debounce, POST it to the server so the agent sees the
//      current doc. (It never writes back — DESIGN §10.)
//   2. POLL for suggestions from the agent and render them near the field.
//
// Rendering follows the tier split (DESIGN §9):
//   - Tier 1 (fix) → INLINE, like spellcheck: accept/dismiss, cheap to clear.
//     Accepting applies the correction (the one place the surface writes, and
//     only because the writer explicitly clicked accept on a mechanical fix).
//   - Tier 2 (reflect/ask) → MARGIN RAIL, non-transactional: no accept button
//     (that would imply a fix exists). They age out when the anchor text moves.
//   - counter/cite (hard mode) → margin rail, marked as external/provocative.
//
// Gestures piggyback on existing input (DESIGN §9): typing `/stuck` or
// `/challenge` (or `/passive`) on its own line sets the relationship mode.
// No toolbar, no new chrome.
//
// Everything renders inside Shadow DOM hosts so the page's CSS can't touch it.

(() => {
  if (window.__wpInjected) return;
  window.__wpInjected = true;

  const TAG = "[writing-partner]";
  const log = (...a) => console.log(TAG, ...a);

  let activeField = null; // the field the partner is live on (set via the hotkey)
  let focusedField = null; // the writing surface currently focused (hotkey target)
  let debounceTimer = null;
  let pollTimer = null;
  let rail = null; // { host, root, list } for the margin rail
  let lastPostedText = "";
  // active inline fix chips keyed by a rough anchor hash, so we don't stack
  const activeFixes = new Map();

  /* ---------------- styles (Tier 1 inline + Tier 2 rail) ---------------- */
  const FIX_CSS = `
    .chip { display: flex; align-items: center; gap: 8px;
            background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px;
            padding: 5px 8px 5px 10px; box-shadow: 0 2px 8px rgba(15,23,42,.12);
            font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
            max-width: 460px; color: #111827; }
    .type { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em;
            color: #b45309; background: #fef3c7; padding: 2px 6px; border-radius: 4px;
            white-space: nowrap; }
    .problem { color: #6b7280; text-decoration: line-through; }
    .arrow { color: #9ca3af; }
    .corrected { color: #065f46; font-weight: 600; }
    button { border: none; cursor: pointer; font-size: 11px; font-weight: 600;
             border-radius: 5px; padding: 3px 8px; font-family: inherit; }
    .accept { background: #065f46; color: #fff; }
    .accept:hover { background: #047857; }
    .dismiss { background: transparent; color: #9ca3af; padding: 3px 5px; }
    .dismiss:hover { color: #374151; }
  `;

  const RAIL_CSS = `
    .rail { position: fixed; width: 300px; z-index: 2147483645; overflow-y: auto;
            background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px;
            box-shadow: 0 8px 24px rgba(15,23,42,.12); padding: 10px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
    .rail-head { display: flex; align-items: center; gap: 6px; margin-bottom: 8px;
                 padding-bottom: 8px; border-bottom: 1px solid #f3f4f6; }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: #f59e0b; }
    .rail-title { font-size: 11px; font-weight: 600; color: #6b7280;
                  text-transform: uppercase; letter-spacing: .04em; }
    .rail-list { display: flex; flex-direction: column; gap: 8px; }
    .note { background: #f9fafb; border: 1px solid #f3f4f6; border-radius: 8px;
            padding: 9px 11px; transition: opacity .6s; }
    .note-aged { opacity: 0; }
    .note-label { font-size: 10px; font-weight: 700; text-transform: uppercase;
                  letter-spacing: .04em; color: #6b7280; margin-bottom: 5px; }
    .note-anchor { font-size: 12px; color: #1d4ed8; font-style: italic;
                   margin-bottom: 6px; border-left: 2px solid #dbeafe; padding-left: 7px; }
    .note-body { font-size: 13px; line-height: 1.5; color: #111827; white-space: pre-wrap; }
    .note-hard { background: #fef2f2; border-color: #fecaca; }
    .note-hard .note-label { color: #b91c1c; }
    .note-hard .note-body { color: #7f1d1d; }
    .note-ask .note-body { color: #1e40af; }
  `;

  /* ---------------- field detection (ported from application-filler) ---------------- */
  const TEXTY = new Set(["text", "search", "url", "email", "tel", "password", ""]);

  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === "TEXTAREA") return !el.disabled && !el.readOnly;
    if (tag === "INPUT") {
      const type = (el.type || "text").toLowerCase();
      return TEXTY.has(type) && !el.disabled && !el.readOnly;
    }
    return !!el.isContentEditable;
  }

  // Only latch onto fields that look like writing surfaces: textareas (any
  // size) and contenteditable, plus large-ish single-line inputs. Short input
  // boxes (search, login) aren't writing surfaces — leave them alone.
  function isWritingSurface(el) {
    if (!isEditable(el)) return false;
    if (el.tagName === "TEXTAREA") return true;
    if (el.isContentEditable) return true;
    // Single-line input: only treat as a writing surface if it's visibly large.
    const r = el.getBoundingClientRect();
    return r.width >= 320;
  }

  function readText(el) {
    let v;
    if (el.isContentEditable) v = el.innerText || el.textContent || "";
    else v = el.value || "";
    return v.replace(/\r\n/g, "\n");
  }

  function fieldTitle(el) {
    return document.title || el.getAttribute("aria-label") || el.placeholder || "";
  }

  /* ---------------- gesture detection ---------------- */
  // `/stuck`, `/challenge`, `/passive` typed on their own line flips the mode.
  // Detected on debounced post, so the gesture fires once, then the writer
  // continues. The token is left in the text — the writer deletes it naturally.
  const GESTURES = [
    { re: /(?:^|\n)\/stuck\b/, mode: "unstick" },
    { re: /(?:^|\n)\/challenge\b/, mode: "hard" },
    { re: /(?:^|\n)\/passive\b/, mode: "passive" },
  ];
  let lastGesture = "";

  function detectGesture(text) {
    for (const g of GESTURES) {
      const m = text.match(g.re);
      if (m && m[0] !== lastGesture) {
        lastGesture = m[0];
        setMode(g.mode);
        return g.mode;
      }
    }
    return null;
  }

  async function setMode(mode) {
    try {
      await send({ type: "MODE", mode });
      toast(`${labelForMode(mode)} mode`, mode === "passive" ? "info" : "active");
    } catch (e) {
      log("setMode failed", e);
    }
  }

  function labelForMode(mode) {
    return { passive: "Passive", unstick: "Unstick", hard: "Challenge" }[mode] || mode;
  }

  /* ---------------- the doc sync loop ---------------- */
  const DEBOUNCE_MS = 1200; // wait for a typing pause before posting
  const POLL_MS = 3000; // how often to check for agent suggestions

  function schedulePost() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(postDoc, DEBOUNCE_MS);
  }

  async function postDoc() {
    if (!activeField || !document.contains(activeField)) return;
    const text = readText(activeField);
    if (text === lastPostedText) return;
    lastPostedText = text;
    detectGesture(text);
    try {
      await send({ type: "DOC", text, title: fieldTitle(activeField) });
    } catch (e) {
      log("postDoc failed", e);
    }
  }

  async function ensureSession() {
    try {
      await send({ type: "SESSION" });
    } catch (e) {
      log("ensureSession failed", e);
    }
  }

  /* ---------------- suggestion polling + rendering ---------------- */
  async function pollSuggestions() {
    // Only drain when live on a field — otherwise suggestions would be consumed
    // and discarded (render() bails with no activeField). They stay queued
    // server-side until the hotkey activates a field.
    if (!activeField || !document.contains(activeField)) return;
    try {
      const res = await send({ type: "SUGGESTIONS" });
      if (res?.items?.length) {
        for (const s of res.items) render(s);
      }
    } catch (e) {
      // server may be briefly down; stay quiet, retry next tick
    }
  }

  function render(suggestion) {
    if (!activeField || !document.contains(activeField)) return;
    switch (suggestion.kind) {
      case "fix":
        renderFix(suggestion);
        break;
      case "reflect":
      case "ask":
      case "counter":
      case "cite":
        renderRail(suggestion);
        break;
      default:
        log("unknown suggestion kind", suggestion.kind);
    }
  }

  /* ---------------- Tier 1: inline fix (accept/dismiss) ---------------- */
  function anchorHash(anchor) {
    // first 40 chars of the anchor quote — good enough to avoid duplicate chips
    return String(anchor || "").slice(0, 40);
  }

  function renderFix(s) {
    const key = anchorHash(s.anchor) + "::" + s.problem;
    if (activeFixes.has(key)) return; // don't stack identical fixes
    ensureRailHost(); // make sure the field has a positioning context
    const host = document.createElement("div");
    host.className = "wp-fix";
    host.style.cssText = "all: initial;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${FIX_CSS}</style>
      <div class="chip">
        <span class="type"></span>
        <span class="problem"></span>
        <span class="arrow">→</span>
        <span class="corrected"></span>
        <button class="accept" title="Apply this fix">Accept</button>
        <button class="dismiss" title="Dismiss">✕</button>
      </div>`;
    const typeEl = root.querySelector(".type");
    const probEl = root.querySelector(".problem");
    const corrEl = root.querySelector(".corrected");
    typeEl.textContent = s.type || "fix";
    probEl.textContent = s.problem || "";
    corrEl.textContent = s.corrected || "";
    document.body.appendChild(host);

    const entry = { host, key };
    activeFixes.set(key, entry);
    positionFix(host.querySelector(".chip"), s.anchor);

    root.querySelector(".accept").addEventListener("click", () => {
      applyFix(s);
      remove();
    });
    root.querySelector(".dismiss").addEventListener("click", remove);

    function remove() {
      activeFixes.delete(key);
      host.remove();
    }
  }

  // The single place the surface writes — and only on explicit accept of a
  // mechanical fix. Uses the native setter so React/Vue notice the change.
  function applyFix(s) {
    if (!activeField || !document.contains(activeField)) return;
    const text = readText(activeField);
    // The agent sends an anchor (exact quote); try to find it and replace.
    // If the anchor isn't found verbatim (text drifted), do nothing rather
    // than mis-edit — the writer can fix it themselves.
    const anchor = String(s.anchor || "").trim();
    const corrected = String(s.corrected ?? "");
    let idx = anchor ? text.indexOf(anchor) : -1;
    if (idx === -1) return;
    const next = text.slice(0, idx) + corrected + text.slice(idx + anchor.length);
    writeField(activeField, next);
    lastPostedText = next; // avoid an immediate re-post triggering the same fix
  }

  function writeField(el, value) {
    if (el.isContentEditable) {
      el.focus();
      el.textContent = value;
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc?.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function positionFix(chip, anchor) {
    if (!activeField) return;
    const r = activeField.getBoundingClientRect();
    // stack below previously-rendered fixes at the bottom-left of the field
    let bottom = 8 + activeFixes.size * 40;
    chip.style.position = "fixed";
    chip.style.left = `${Math.max(8, r.left)}px`;
    chip.style.top = `${window.innerHeight - bottom}px`;
    chip.style.zIndex = "2147483644";
  }

  /* ---------------- Tier 2: margin rail (non-transactional) ---------------- */
  function ensureRailHost() {
    if (rail && document.contains(rail.host)) return rail;
    const host = document.createElement("div");
    host.className = "wp-rail";
    host.style.cssText = "all: initial;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${RAIL_CSS}</style>
      <div class="rail">
        <div class="rail-head">
          <span class="dot"></span><span class="rail-title">thinking partner</span>
        </div>
        <div class="rail-list"></div>
      </div>`;
    document.body.appendChild(host);
    rail = { host, root, list: root.querySelector(".rail-list") };
    repositionRail();
    return rail;
  }

  function renderRail(s) {
    ensureRailHost();
    const card = document.createElement("div");
    card.className = `note note-${s.kind}`;
    if (s.kind === "counter" || s.kind === "cite") card.classList.add("note-hard");

    const label = {
      reflect: s.type || "mirror",
      ask: "question",
      counter: "counter (hard mode)",
      cite: "source (hard mode)",
    }[s.kind] || s.kind;

    const body = (() => {
      switch (s.kind) {
        case "reflect":
          return s.observation || "";
        case "ask":
          return s.question || "";
        case "counter":
          return s.opposing_view || "";
        case "cite":
          return `${s.finding || ""}\n— ${s.source || ""}`;
        default:
          return "";
      }
    })();

    card.innerHTML = `
      <div class="note-label">${label}</div>
      ${s.anchor ? `<div class="note-anchor"></div>` : ""}
      <div class="note-body"></div>`;

    if (s.anchor) card.querySelector(".note-anchor").textContent = `“${shorten(s.anchor, 80)}”`;
    card.querySelector(".note-body").textContent = body;

    rail.list.appendChild(card);
    // age out: when the anchor text is no longer in the field, the note leaves.
    // Cheap poll while notes exist; stops when the rail empties.
    ensureAgeOut(card, s.anchor);
    // cap the rail length so it never becomes a to-do list
    while (rail.list.children.length > 6) rail.list.firstChild.remove();
  }

  function shorten(s, n) {
    s = String(s || "").replace(/\s+/g, " ").trim();
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  // Thinking prompts age out silently when the relevant text changes (DESIGN §9).
  let ageTimer = null;
  function ensureAgeOut(card, anchor) {
    if (ageTimer) return; // one global ticker is enough
    ageTimer = setInterval(() => {
      if (!rail) {
        clearInterval(ageTimer);
        ageTimer = null;
        return;
      }
      const text = activeField ? readText(activeField) : "";
      let removed = false;
      for (const note of [...rail.list.children]) {
        const a = note.querySelector(".note-anchor");
        const want = a ? a.textContent.replace(/^“|”$/g, "") : "";
        // if the note has an anchor and that anchor is no longer in the doc,
        // the writer moved past it — fade the note out.
        if (want && !text.includes(want.slice(0, 30))) {
          note.classList.add("aged");
          setTimeout(() => note.remove(), 800);
          removed = true;
        }
      }
      if (rail.list.children.length === 0) {
        clearInterval(ageTimer);
        ageTimer = null;
      }
    }, 2500);
  }

  function repositionRail() {
    if (!rail || !activeField) return;
    if (!document.contains(activeField)) { hideRail(); return; }
    const r = activeField.getBoundingClientRect();
    const railEl = rail.root.querySelector(".rail");
    // Sit to the right of the field if there's room; otherwise float right.
    let left = r.right + 16;
    if (left + 300 > window.innerWidth) left = Math.max(8, window.innerWidth - 308);
    railEl.style.left = `${left}px`;
    railEl.style.top = `${Math.max(8, r.top)}px`;
    railEl.style.maxHeight = `${Math.min(window.innerHeight - 16, r.height + 40)}px`;
  }

  function hideRail() {
    if (rail) { rail.host.remove(); rail = null; }
    if (ageTimer) { clearInterval(ageTimer); ageTimer = null; }
  }

  /* ---------------- toast ---------------- */
  function toast(text, kind = "info") {
    const host = document.createElement("div");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        .t { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
              background: ${kind === "error" ? "#7f1d1d" : kind === "active" ? "#78350f" : "#111827"};
              color: #fff; font: 13px/1.4 -apple-system, system-ui, sans-serif;
              padding: 9px 14px; border-radius: 8px; box-shadow: 0 6px 20px rgba(0,0,0,.3);
              z-index: 2147483647; max-width: 80vw; }
      </style>
      <div class="t"></div>`;
    root.querySelector(".t").textContent = text;
    document.body.appendChild(host);
    setTimeout(() => host.remove(), 2600);
  }

  /* ---------------- the background proxy ---------------- */
  function send(msg) {
    return browser.runtime.sendMessage(msg);
  }

  /* ---------------- orchestration ---------------- */
  function attach(field) {
    if (activeField === field) return;
    activeField = field;
    lastPostedText = "";
    ensureSession().then(() => postDoc());
    ensureRailHost();
    repositionRail(); // move the card to the field that just took focus
  }

  function detach() {
    activeField = null;
    hideRail();
    for (const [, e] of activeFixes) e.host.remove();
    activeFixes.clear();
    // Closing the partner ends the agent session and clears attached context
    // server-side — a clean slate for the next activation.
    send({ type: "STOP" }).catch(() => {});
  }

  // On-demand: focusing a field does NOT activate the partner. We only remember
  // which writing surface is focused so the hotkey knows what to attach to.
  document.addEventListener(
    "focusin",
    (e) => {
      if (e.target?.closest?.(".wp-fix, .wp-rail")) return; // interacting with our own UI
      focusedField = isWritingSurface(e.target) ? e.target : null;
    },
    true
  );

  // Post on every input (debounced) so the agent sees the doc evolve.
  document.addEventListener(
    "input",
    (e) => {
      if (e.target === activeField) schedulePost();
    },
    true
  );

  window.addEventListener("scroll", repositionRail, true);
  window.addEventListener("resize", repositionRail);

  // Start the suggestion poll loop.
  pollTimer = setInterval(pollSuggestions, POLL_MS);

  // The hotkey (default Ctrl+Shift+W, relayed by background): activate the
  // partner on the focused field, or deactivate if already live there.
  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== "TOGGLE_PARTNER") return;
    const field =
      focusedField && document.contains(focusedField)
        ? focusedField
        : isWritingSurface(document.activeElement)
          ? document.activeElement
          : null;
    if (!field) {
      toast("Focus a text field, then press the hotkey");
      return;
    }
    if (activeField === field) {
      detach();
      toast("Writing partner off");
    } else {
      attach(field);
      toast("Writing partner on", "active");
    }
  });

  log("loaded. Focus a text field and press the hotkey (Ctrl+Shift+L) to begin.");
})();
