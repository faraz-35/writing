# Writing Partner

A thinking-partner tool: you write, the AI reads alongside and points — it never
writes for you. The goal is to keep *your thinking* moving; the prose is yours.

This is the implementation of [`../DESIGN.md`](../DESIGN.md). Read that first;
this README is about running and understanding the code.

## What it does

You write in any text field (a textarea on the web, a contenteditable editor).
As you type, the partner reads along. When it notices something genuinely worth
your attention — a tension between two of your own claims, an unsupported leap,
a load-bearing assumption you're building on without checking — it surfaces it,
quietly, in a margin beside the field. It never rewrites you. It never
introduces a thought you didn't put on the page first. Silence is its default,
common turn.

The agent stays alive in the background, idle at near-zero cost, waiting for the
document to change. One document = one persistent session; the partner holds
your whole argument in mind across the session without re-deriving it each time.

## Quick start

```bash
# 1. Start the server (launches + supervises the agent)
cd core
node src/server.mjs

# 2. Load the browser extension
#    Firefox → about:debugging → This Firefox → Temporary Extensions →
#    Load core/extension/manifest.json
#    (Or package for permanent install.)
```

Then focus a textarea on any page and start writing. The partner orients within
~10s and enters its quiet loop. Open the toolbar popup to attach context (notes,
articles, prior writing) or to switch the relationship mode.

## Architecture

```
                browser extension (the surface)
                 │ reads field, renders suggestions
                 ▼
   ┌─────────────────────────────────────────────┐
   │  local server  (src/server.mjs, :8787)       │
   │   • holds doc state, mode, attached context   │
   │   • long-poll /wait — idle costs ~zero        │
   │   • /push receives suggestions → suggestion Q │
   │   • driver launches + supervises opencode     │
   └─────────────────────────────────────────────┘
       ▲                                       ▲
       │ POST /doc, /mode, /context            │ the agent's only channel:
       │ GET /suggestions                      │ its custom tools call back
       │ (surface → server)                    │ into this same server
       │                                       │ (opencode → server)
       │                                       │
   extension                            ┌──────────────────────────┐
                                        │  opencode agent          │
                                        │   .opencode/agent/       │
                                        │     writer.md (the brain)│
                                        │   .opencode/tools/*.ts   │
                                        │     wait, reflect, ask,  │
                                        │     fix, counter, cite,  │
                                        │     get_structure        │
                                        │   loops on wait() forever│
                                        └──────────────────────────┘
```

The core inversion from typical AI writing tools: the agent's **only output
channel is its custom tools.** It cannot ramble prose, edit files, or take over.
All built-in tools (`write`, `edit`, `bash`, …) are disabled; only the custom
tools that route back through our server are allowed. Output discipline is
enforced by architecture, not prompt.

### The keep-alive loop

The agent stays alive by calling `wait()`. While `wait()` blocks on the server's
long-poll, the model is not invoked — zero generation, zero tokens. When the
document changes (debounced), the writer switches mode, or context is attached,
the server releases the blocked poll and the agent wakes, re-reads, decides
whether anything is worth surfacing, and calls `wait()` again.

This is the load-bearing assumption of the architecture. It was **spiked before
building** (DESIGN §14): a single `opencode run` survived 40+ minutes across 14+
blocking `wait()` cycles with a stable session id and confirmed zero idle cost.
If the agent process ever dies, the driver re-attaches to the same session with
`opencode run --continue --session`, so the agent keeps its full document context.

## Repo layout

```
core/
├── opencode.json                 project config (provider/model)
├── .opencode/
│   ├── agent/writer.md           THE BRAIN: the agent's system prompt
│   │                             (DESIGN §12, self-contained — no file reads)
│   └── tools/                    the agent's only output channel
│       ├── wait.ts               keep-alive; long-polls /wait (idle = 0 cost)
│       ├── get_structure.ts      paragraph map + attached context
│       ├── reflect.ts            Tier 2: mirror a tension (no fix)
│       ├── ask.ts                Tier 2 / Unstick: Socratic question
│       ├── fix.ts                Tier 1: mechanical, comes WITH the fix
│       ├── counter.ts            Hard mode: steelman the opposite
│       ├── cite.ts               Hard mode: bring in external finding
│       └── set_mode.ts           read the writer's current mode
├── src/
│   ├── server.mjs                the hub: state + long-poll + push + driver
│   ├── store.mjs                 in-memory per-session state
│   ├── session.mjs               reconciles surface id ↔ agent ses_ id
│   └── driver.mjs                launches/supervises opencode, self-heals
├── extension/                    the browser surface (Firefox MV3)
│   ├── manifest.json
│   ├── content.js                field detection, debounce, render tiers
│   ├── background.js             CSP-safe fetch proxy to 127.0.0.1
│   ├── popup.{html,css,js}       context manager + mode + health
│   └── icons/
├── com.faraz.writing-partner.plist   launchd auto-start
└── package.json
```

## The tool set ↔ DESIGN

| Tool | Tier | DESIGN § | Surfaces as |
|---|---|---|---|
| `wait` | — | 10, 14 | (none — the loop) |
| `get_structure` | — | 11 | (none — agent orientation) |
| `reflect` | Tier 2 | 4 | margin rail, non-transactional |
| `ask` | Tier 2 / Unstick | 4, 6 | margin rail, non-transactional |
| `fix` | Tier 1 | 4 | inline, accept/dismiss |
| `counter` | Hard mode | 5 | margin rail, marked hard |
| `cite` | Hard mode | 5 | margin rail, marked hard |

The server enforces the mode gate (DESIGN §5, §7): `counter` and `cite` are
rejected with 403 unless the writer has set mode to `hard`. The agent cannot
auto-switch to hard mode — only the writer can.

## Modes

The relationship (passive / unstick / hard) is **set by the writer, never
guessed by the agent** (DESIGN §7). Three ways to set it:

1. **Field gestures** (primary): type `/stuck` or `/challenge` on its own line
   in the field. `/passive` returns to default.
2. **Toolbar popup**: click Passive / Unstick / Challenge.
3. (Keyboard command `Ctrl+Shift+W` toggles the whole partner on/off.)

## Running as a background service (macOS)

Install the launchd agent so the server runs at login and auto-restarts:

```bash
cp com.faraz.writing-partner.plist ~/Library/LaunchAgents/
launchctl load -w ~/Library/LaunchAgents/com.faraz.writing-partner.plist
```

Logs: `tail -f logs/launchd.out.log logs/launchd.err.log` in `core/`.
Stop: `launchctl unload -w ~/Library/LaunchAgents/com.faraz.writing-partner.plist`.

## Persistent install (Firefox)

The Quick start uses a temporary add-on that vanishes on restart. For a
permanent install that survives restarts and auto-updates, the extension is
self-distributed via AMO signing and published to this repo's GitHub Releases.

One-time setup, from `core/`:

1. Create AMO API credentials: <https://addons.mozilla.org/developers/> →
   **API Keys** → generate a key/secret pair.
2. Put them in `core/.env`:
   ```
   WEB_EXT_API_KEY=user:your_jwt_issuer
   WEB_EXT_API_SECRET=your_jwt_secret
   ```
3. `npm install` (pulls `web-ext`), then `npm run release -- 0.1.0` for the first
   release.
4. Install the signed XPI once, manually: `about:addons` → gear → **Install
   Add-on From File** → pick `core/web-ext-artifacts/*.xpi`. It now sticks across
   restarts and auto-updates.

Shipping an extension change: `npm run release` from `core/` — bumps the version
automatically (patch by default; `-- minor` / `-- major` / `-- x.y.z` to
override), signs, publishes, pushes. Installed copies upgrade within ~a day.
(The repo must be public — Firefox fetches the update manifest unauthenticated.
No secrets are committed; `core/.env` is gitignored.)

Other commands: `npm run lint`, `npm run build`, `npm run sign`.

## Configuration

- **Port**: `WRITING_PARTNER_PORT` (default 8787).
- **opencode binary**: found at `~/.opencode/bin/opencode`, or set `OPENCODE_BIN`.
- **Server URL** (tools → server): defaults to `http://127.0.0.1:8787`, or set
  `WRITING_PARTNER_SERVER` — the driver passes this to the agent's tools.
- **Model/provider**: configured in `opencode.json` (GLM-5.2, 1M context).

## Tuning the one thing that matters

Per DESIGN §13, the make-or-break is the **Tier 2 threshold** — especially the
load-bearing whisper. The agent should interrupt rarely and only when it
matters. If it interrupts too much, the prompt in `.opencode/agent/writer.md`
(the "Prioritization within Tier 2" and "Timing calibration" sections) is where
to tighten. Budget weeks of "it interrupted me wrong" → tighten → repeat.
Everything else is either low-stakes (mechanical) or consented (hard mode).

## What's deliberately absent

- **No write-back.** The surface never sets the field's value — except the one
  case of accepting an inline Tier 1 fix (an explicit click on an objective
  correction). Voice is always the writer's, even when rough.
- **No autonomous mode-switching.** The agent can't escalate to unstick or hard
  mode on its own. Passive is the only autonomous posture.
- **No to-do list of notes.** Tier 2 notes age out silently when the relevant
  text changes — they're momentary mirrors, not a backlog.
