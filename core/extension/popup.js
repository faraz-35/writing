// Writing Partner — popup.
//
// The context manager (DESIGN §10): attach/remove/update notes, articles, and
// prior writing the partner should hold in mind. Attaching context is just
// another change that wakes the agent's wait() — no separate injection path.
//
// Also surfaces server health and lets the writer set the relationship mode
// directly (though the field gestures /stuck /challenge are the primary way).

const dot = document.getElementById("status-dot");
const statusEl = document.getElementById("server-status");
const modeLabel = document.getElementById("mode-label");
const ctxList = document.getElementById("ctx-list");
const ctxCount = document.getElementById("ctx-count");
const ctxTitle = document.getElementById("ctx-title");
const ctxText = document.getElementById("ctx-text");
const addBtn = document.getElementById("ctx-add");

let currentMode = "passive";

function send(msg) {
  return browser.runtime.sendMessage(msg);
}

/* ---------------- server health ---------------- */
async function checkHealth() {
  try {
    const h = await send({ type: "HEALTH" });
    if (h?.reachable === false || h?.error) throw new Error(h?.error);
    dot.className = "dot ok";
    statusEl.className = "status ok";
    statusEl.textContent = h.opencode
      ? "Partner ready (opencode running)."
      : "Server up — opencode not found. Install it or set OPENCODE_BIN.";
  } catch (e) {
    dot.className = "dot err";
    statusEl.className = "status err";
    statusEl.textContent = String(e?.message || e);
  }
}

/* ---------------- modes ---------------- */
document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const mode = btn.dataset.mode;
    document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
    modeLabel.textContent = mode;
    currentMode = mode;
    try {
      await send({ type: "MODE", mode });
    } catch {
      /* will retry on next action */
    }
  });
});

/* ---------------- context list ---------------- */
async function refreshContext() {
  try {
    const res = await send({ type: "LIST_CONTEXT" });
    const items = res?.items || [];
    ctxCount.textContent = String(items.length);
    ctxList.innerHTML = "";
    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ctx-empty";
      empty.textContent = "Nothing attached yet.";
      ctxList.appendChild(empty);
      return;
    }
    for (const it of items) {
      const row = document.createElement("div");
      row.className = "ctx-item";
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = it.title || "(untitled)";
      name.title = it.title || "(untitled)";
      const w = document.createElement("span");
      w.className = "w";
      w.textContent = `${it.words}w`;
      const del = document.createElement("button");
      del.textContent = "✕";
      del.title = "Detach";
      del.addEventListener("click", async () => {
        del.disabled = true;
        try {
          await send({ type: "DETACH_CONTEXT", id: it.id });
          refreshContext();
        } catch {
          del.disabled = false;
        }
      });
      row.append(name, w, del);
      ctxList.appendChild(row);
    }
  } catch {
    /* server may be briefly down */
  }
}

addBtn.addEventListener("click", async () => {
  const text = ctxText.value.trim();
  if (!text) {
    ctxText.focus();
    return;
  }
  addBtn.disabled = true;
  try {
    await send({ type: "ATTACH_CONTEXT", title: ctxTitle.value.trim(), text });
    ctxTitle.value = "";
    ctxText.value = "";
    refreshContext();
  } catch {
    /* show inline error? keep simple */
  } finally {
    addBtn.disabled = false;
  }
});

/* ---------------- boot ---------------- */
(async () => {
  await checkHealth();
  await refreshContext();
  // periodic refresh while popup is open
  setInterval(refreshContext, 4000);
})();
