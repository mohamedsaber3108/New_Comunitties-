// -------------------------------------------------------------------------
// Realtime delivery over Server-Sent Events (SSE).
//
//   GET /api/v1/stream   (signed-in)  ->  text/event-stream
//
// Events pushed to a member's open tabs:
//   event: notification   data: { id, kind, text, href, createdAt }
//   event: message        data: { conversationId, messageId, senderId, createdAt }
//                         (frame id = the message's ISO createdAt, for Last-Event-ID)
//   event: read           data: { conversationId }
//   event: typing         data: { conversationId, userId, expiresAt }  (never stored)
//   event: request        data: { conversationId }  (a DM request arrived / changed)
//
// Reconnect: the browser sends Last-Event-ID; the server replays the message
// events newer than it (see messagingReplay in routes/messaging.js), so a
// dropped stream loses nothing. The client de-duplicates by message id.
//
// Why SSE and not WebSockets: delivery is server -> browser only (sends still
// go through the normal authenticated, rate-limited, CSRF-checked POST
// routes), it works through the existing Nginx proxy with no upgrade
// handling, the browser reconnects automatically, and it needs no new
// dependency. The payloads carry ids only; the client re-fetches through the
// regular authorized endpoints, so a stream can never leak data a member
// could not already read.
//
// Scope: in-process fan-out, correct for the single-node EC2 target (same as
// the rate limiter). There is NO PostgreSQL LISTEN/NOTIFY path today: with more
// than one app instance an event published on node A never reaches a stream
// held by node B. (Missed messages still arrive through the Last-Event-ID
// replay and the since-cursor fetch, but not instantly.) A shared bus (LISTEN/
// NOTIFY or Redis pub/sub) would go inside publish().
// -------------------------------------------------------------------------
import { logger } from "./logger.js";

const clients = new Map(); // userId -> Set<res>
const MAX_STREAMS_PER_USER = 6;
const HEARTBEAT_MS = 25_000;

export function publish(userId, event, data, id) {
  const set = clients.get(userId);
  if (!set) return 0;
  const frame = (id ? `id: ${id}\n` : "") + `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try {
      res.write(frame);
    } catch (err) {
      logger.warn("realtime.write_failed", { error: String(err) });
    }
  }
  return set.size;
}

export const connectedCount = () =>
  [...clients.values()].reduce((n, s) => n + s.size, 0);

export function registerRealtimeRoutes(app, { auth, replay }) {
  app.get("/api/v1/stream", auth, async (req, res) => {
    const uid = req.user.id;
    let set = clients.get(uid);
    if (!set) clients.set(uid, (set = new Set()));
    // Bound per-member connections so one account cannot exhaust sockets.
    if (set.size >= MAX_STREAMS_PER_USER) {
      const oldest = set.values().next().value;
      set.delete(oldest);
      try {
        oldest.end();
      } catch {}
    }
    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // tell Nginx not to buffer this response
    });
    res.flushHeaders?.();
    res.write(`retry: 5000\nevent: ready\ndata: {}\n\n`);
    set.add(res);
    const beat = setInterval(() => {
      try {
        res.write(`: ping\n\n`);
      } catch {}
    }, HEARTBEAT_MS);
    beat.unref?.();
    const close = () => {
      clearInterval(beat);
      set.delete(res);
      if (!set.size) clients.delete(uid);
    };
    req.on("close", close);
    res.on("error", close);
    // Reconnect: replay what this member missed since the last event id.
    const last = String(req.headers["last-event-id"] || "").slice(0, 40);
    if (last && replay) {
      try {
        for (const f of await replay(uid, last))
          res.write(`id: ${f.id}\nevent: ${f.event}\ndata: ${JSON.stringify(f.data)}\n\n`);
      } catch (err) {
        logger.warn("realtime.replay_failed", { error: String(err) });
      }
    }
  });
}

// Close every open stream (graceful shutdown, so server.close() can finish).
export function closeAllStreams() {
  for (const set of clients.values())
    for (const res of set)
      try {
        res.end();
      } catch {}
  clients.clear();
}
