# Writing Partner — native macOS app

A dedicated writing surface for the thinking-partner agent. Native macOS,
SwiftUI, dark mode. Shares the exact same backend (and the same agent) as the
browser extension — same behavior, fewer distractions.

```
┌─────────────────────────────────────────────────────────────┐
│ Untitled        [Passive|Unstick|Challenge]    ● passive  📎0│
├──────────────────────────────────────┬──────────────────────┤
│                                       │ ● THINKING PARTNER   │
│   Your prose fills this wide column.  │                      │
│   Type freely. The text is yours.     │ ┌──────────────────┐ │
│                                       │ │ mirror           │ │
│   As you write, the agent reads       │ │ “para 1 says…"   │ │
│   alongside. When it has something    │ │                  │ │
│   genuinely worth your attention,     │ │ para 3 quietly   │ │
│   it appears in the rail →            │ │ contradicts it…  │ │
│                                       │ └──────────────────┘ │
│   [fix: grammr → grammar  ✓ Accept ✕]│                      │
│                                       │ A quiet partner is   │
│                                       │ more trustworthy…    │
└──────────────────────────────────────┴──────────────────────┘
```

## What it is

The same product as [`../core/`](../core/) — a thinking partner that reads
alongside you and points, never writes for you — in a focused native window
instead of a browser field. Everything in [`../DESIGN.md`](../DESIGN.md) applies
unchanged: the two-tier feedback model, the stay-downstream principle, the
autonomy/consent split, the load-bearing whisper. This app is purely another
**surface**.

## Quick start

```bash
# From the repo root. Starts the backend if it isn't running, then the app.
./WritingPartner/run.sh
```

Or manually:

```bash
# 1. Start the backend (server + agent)
cd core && node src/server.mjs &

# 2. Build + run the app
cd ../WritingPartner
swift run
```

Then write in the editor. The partner orients within ~10–30s and enters its
quiet loop.

## How it maps to the surface contract (DESIGN §9, §10)

| DESIGN rule | How the app implements it |
|---|---|
| Surface only reads the field, never writes back | The editor binds to local state; the only write is accepting an inline Tier 1 fix (an explicit click). |
| Inline = Tier 1 (fix it); margin = Tier 2 (sit with it) | Tier 1 fixes stack beneath the editor with accept/dismiss. Tier 2 notes (reflect/ask/counter/cite) render in the right rail, non-transactional. |
| Triggers piggyback on existing gestures | Type `/stuck`, `/challenge`, or `/passive` on their own line in the editor. No toolbar needed. |
| Thinking prompts age out silently | Notes whose anchor is no longer in the text are pruned every few seconds. |
| Minimum UI surface, maximum agent autonomy | No settings beyond mode + context. The agent infers phase, tier, and timing on its own. |

## Architecture

```
native app (this directory)
  ├─ Sources/WritingPartner/
  │   ├─ Main.swift         entry; dark-only color scheme
  │   ├─ BackendClient.swift typed HTTP client over core/ server (:8787)
  │   ├─ AppModel.swift      doc sync (debounced), mode, poll loop, routing
  │   └─ MainView.swift      editor + inline fixes + thinking rail + chrome
  ├─ Package.swift
  └─ run.sh                  starts backend + builds + launches the app
        │
        │ HTTP to 127.0.0.1:8787
        ▼
   core/src/server.mjs  ← the same server the browser extension uses
        │
        ▼
   opencode agent  ← the same brain (.opencode/agent/writer.md + tools)
```

The app is a thin client: it holds the document text, debounces and posts it to
the server, polls for suggestions, and renders them. All the intelligence lives
in the shared backend — one agent, two surfaces.

## Modes

Set the relationship (passive / unstick / hard) three ways — all equivalent:

- **Inline gestures** (primary): `/stuck`, `/challenge`, `/passive` on their own
  line in the editor.
- **Segmented control** in the top bar.
- The agent never auto-switches (DESIGN §7). Passive is the only autonomous
  posture.

## Context

Click the 📎 button to attach notes, articles, or prior writing. Attaching is
just another change the agent notices — it holds the context in mind for the
session. Same as the extension's popup.

## Requirements

- macOS 14+ (Sonoma) — SwiftUI `TextEditor` + `Picker` APIs.
- The `core/` backend running on `127.0.0.1:8787` (run.sh starts it for you).
- opencode on PATH (`~/.opencode/bin/opencode`) — the backend launches the agent.
