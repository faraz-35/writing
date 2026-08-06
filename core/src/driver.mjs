// driver.mjs — launches and supervises the writing-partner agent.
//
// The architecture's bet (DESIGN §14, CONFIRMED by spike: a single opencode
// run survived 40+ min across 14+ blocking wait() cycles with a stable session
// id and zero idle cost): `opencode run` survives indefinitely while the agent
// loops on its own wait() tool. This module starts that run and watches it.
// If the process ever dies, we re-attach to the session with
// `opencode run --continue --session` so the agent keeps its full document
// context and prior suggestions.
//
// One driver instance per logical session. When opencode mints its real
// ses_ id on first run, the driver reports it back to the server so the
// surface's id and the agent's id get aliased to one logical session.

import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { existsSync, accessSync, constants, appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const coreDir = join(__dirname, "..");

const MAX_RESTARTS = 5;
const RESTART_COOLDOWN_MS = 5_000;

function isExecutable(p) {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveBinary() {
  const envBin = process.env.OPENCODE_BIN;
  if (envBin) {
    if (isExecutable(envBin)) return envBin;
    throw new Error(`OPENCODE_BIN=${envBin} is not an executable file`);
  }
  const defaultBin = join(homedir(), ".opencode", "bin", "opencode");
  if (isExecutable(defaultBin)) return defaultBin;
  if (existsSync(defaultBin)) return defaultBin;
  return "opencode";
}

export function isAvailable() {
  const envBin = process.env.OPENCODE_BIN;
  if (envBin && isExecutable(envBin)) return true;
  const defaultBin = join(homedir(), ".opencode", "bin", "opencode");
  return existsSync(defaultBin);
}

const logPath = join(coreDir, "driver.log");
function log(line) {
  const entry = `[${new Date().toISOString()}] ${line}\n`;
  process.stdout.write(entry);
  try {
    appendFileSync(logPath, entry);
  } catch {
    /* best effort */
  }
}

const SERVER = process.env.WRITING_PARTNER_SERVER || "http://127.0.0.1:8787";

// Tell the server the real opencode session id so it can alias it with the
// surface's id. Best-effort; failures just mean the alias lands later.
async function reportSession(surfaceId, agentId) {
  try {
    await fetch(`${SERVER}/alias`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ surfaceId, agentId }),
    });
  } catch {
    /* server may not be up yet; the next event retries implicitly */
  }
}

// A supervised agent run. Survives crashes by re-attaching to the session.
export class AgentDriver {
  constructor(sessionId) {
    this.surfaceId = sessionId; // the id the surface/server knows
    this.agentId = null; // the real ses_ id opencode assigns
    this.binary = resolveBinary();
    this.child = null;
    this.sessionKnown = false;
    this.restarts = 0;
    this.running = false;
    this.lastStartAt = 0;
  }

  async start() {
    if (this.running) return;
    this.running = true;
    this._spawn();
  }

  _spawn() {
    const args = [
      "run",
      "--agent", "writer",
      "--format", "json",
      "--dangerously-skip-permissions",
      "--dir", coreDir,
    ];
    // Re-attach to the known session after the first run establishes it.
    if (this.sessionKnown && this.agentId) {
      args.push("--continue", "--session", this.agentId);
    }
    args.push(
      "Begin. Call get_structure() to orient on the document, then enter your " +
        "wait() loop and keep the writer company. Never stop calling wait()."
    );

    log(`spawning opencode (known=${this.sessionKnown}, surface=${this.surfaceId}, agent=${this.agentId || "—"})`);
    this.lastStartAt = Date.now();
    const child = spawn(this.binary, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, WRITING_PARTNER_SERVER: SERVER },
    });
    this.child = child;

    let stdoutBuf = "";
    child.stdout.on("data", (chunk) => {
      stdoutBuf += chunk.toString("utf8");
      if (!this.sessionKnown) {
        const sid = extractSessionId(stdoutBuf);
        if (sid) {
          this.agentId = sid;
          this.sessionKnown = true;
          log(`session established: ${sid}`);
          reportSession(this.surfaceId, sid);
        }
      }
    });
    child.stderr.on("data", (chunk) => {
      const t = chunk.toString("utf8");
      for (const line of t.split("\n")) {
        if (/level=WARN|level=ERROR/i.test(line)) log(`opencode: ${line.trim()}`);
      }
    });

    child.on("error", (err) => log(`spawn error: ${err.message}`));

    child.on("close", (code) => {
      const uptime = ((Date.now() - this.lastStartAt) / 1000).toFixed(1);
      log(`opencode exited code=${code} after ${uptime}s (known=${this.sessionKnown})`);
      this.child = null;
      this.running = false;

      // Reset the restart counter after a healthy uptime (the loop was stable).
      if (uptime > 60) this.restarts = 0;
      if (this.restarts < MAX_RESTARTS) {
        this.restarts += 1;
        const mode = this.sessionKnown
          ? `re-attaching to session ${this.agentId}`
          : `fresh run`;
        log(`restart ${this.restarts}/${MAX_RESTARTS}: ${mode} in ${RESTART_COOLDOWN_MS}ms`);
        setTimeout(() => this._spawn(), RESTART_COOLDOWN_MS);
      } else {
        log(`giving up after ${MAX_RESTARTS} restarts — session ${this.surfaceId} is down`);
      }
    });
  }

  stop() {
    this.restarts = MAX_RESTARTS; // prevent self-heal
    if (this.child) {
      try {
        this.child.kill("SIGTERM");
      } catch {
        /* already gone */
      }
    }
    this.running = false;
  }
}

function extractSessionId(buf) {
  for (const raw of buf.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    try {
      const ev = JSON.parse(line);
      if (ev.sessionID) return ev.sessionID;
      if (ev.part?.sessionID) return ev.part.sessionID;
    } catch {
      /* not json yet */
    }
  }
  return null;
}
