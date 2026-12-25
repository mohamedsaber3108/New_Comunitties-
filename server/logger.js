// -------------------------------------------------------------------------
// Minimal structured JSON logger (no external dependency).
// - Honors LOG_LEVEL (debug|info|warn|error).
// - Emits one JSON object per line in production (machine-parseable for
//   CloudWatch), and a compact human line in dev.
// - Never logs secrets: callers must pass already-safe fields.
// -------------------------------------------------------------------------
import { AsyncLocalStorage } from "node:async_hooks";
import { config } from "./config.js";
import { redact } from "./redact.js";

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[config.logLevel] ?? LEVELS.info;

// In-memory ring buffer of the last RING_SIZE warn/error entries for the admin
// log viewer (read-only, lost on restart). Text is redacted when it is stored.
export const RING_SIZE = 500;
export const REDACT_INPUT_MAX = 2000;
export const META_INPUT_MAX = 4000;
const ring = [];
let ringSeq = 0;
function remember(level, message, meta, ts) {
  try {
    // Cap the input BEFORE redaction so a huge request-controlled string cannot
    // keep the event loop busy; cut again after (redaction can only shorten or
    // keep the text, but the stored limits are the contract).
    let extra = "";
    if (meta !== undefined && meta !== null) extra = typeof meta === "string" ? meta : JSON.stringify(meta);
    const msg = String(message ?? "").slice(0, REDACT_INPUT_MAX);
    ring.push({ id: ++ringSeq, ts, level, msg: redact(msg).slice(0, 300), meta: redact(String(extra ?? "").slice(0, META_INPUT_MAX)).slice(0, 1000) });
    if (ring.length > RING_SIZE) ring.splice(0, ring.length - RING_SIZE);
  } catch {
    /* the logger must never throw */
  }
}
// Newest first. level: "warn" | "error" | "" (both). q: case-insensitive text.
export function recentLogs({ level = "", q = "", limit = RING_SIZE } = {}) {
  const needle = String(q || "").toLowerCase();
  const out = [];
  for (let i = ring.length - 1; i >= 0 && out.length < limit; i--) {
    const e = ring[i];
    if (level && e.level !== level) continue;
    if (needle && !`${e.msg} ${e.meta}`.toLowerCase().includes(needle)) continue;
    out.push({ ...e, msg: redact(e.msg), meta: redact(e.meta) });
  }
  return out;
}
export function clearRecentLogs() {
  ring.length = 0;
}

// Request context: every log line written while a request runs carries its id
// (same value as the X-Request-Id response header), so an error line can be
// matched to the request a member reports. Only the id is stored here.
const requestContext = new AsyncLocalStorage();
export const runWithRequestId = (requestId, fn) => requestContext.run({ requestId }, fn);

function emit(level, message, meta) {
  if (LEVELS[level] < threshold) return;
  const requestId = requestContext.getStore()?.requestId;
  if (requestId && !(meta && typeof meta === "object" && meta.requestId)) meta = meta && typeof meta === "object" ? { requestId, ...meta } : meta ? { requestId, meta } : { requestId };
  const record = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...(meta && typeof meta === "object" ? meta : meta ? { meta } : {}),
  };
  const line = config.isProduction
    ? JSON.stringify(record)
    : `${record.ts} ${level.toUpperCase().padEnd(5)} ${message}${
        meta ? " " + safeInline(meta) : ""
      }`;
  if (level === "warn" || level === "error") remember(level, message, meta, record.ts);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

function safeInline(meta) {
  try {
    return typeof meta === "string" ? meta : JSON.stringify(meta);
  } catch {
    return "[unserializable]";
  }
}

export const logger = {
  debug: (m, meta) => emit("debug", m, meta),
  info: (m, meta) => emit("info", m, meta),
  warn: (m, meta) => emit("warn", m, meta),
  error: (m, meta) => emit("error", m, meta),
  child: (bindings) => ({
    debug: (m, meta) => emit("debug", m, { ...bindings, ...meta }),
    info: (m, meta) => emit("info", m, { ...bindings, ...meta }),
    warn: (m, meta) => emit("warn", m, { ...bindings, ...meta }),
    error: (m, meta) => emit("error", m, { ...bindings, ...meta }),
  }),
};

export default logger;
