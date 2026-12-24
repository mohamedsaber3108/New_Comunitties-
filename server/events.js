// -------------------------------------------------------------------------
// First-party product events (COM-SHC-05, matrix SHC-11). One table, no
// third-party service, no client tracking script. Full list: docs/EVENTS.md.
//
// Off by default: EVENTS_ENABLED=true turns it on. While off, track() writes
// nothing and the admin summary says "Event logging is off".
//
// Rules the code enforces here:
//   - a fixed allow-list of 17 event names, each with fixed prop names;
//     anything else is dropped
//   - prop values are ids, slugs, enums, numbers or booleans only: a string
//     must match SAFE (no spaces, no "@", so no names, emails or free text)
//   - no IP and no user agent are stored
//   - consent: without the member's analyticsConsent the row has no UserId
//     (a count only). The consent value at write time is stored on the row.
//   - a failed write is logged with a fixed code and never reaches the caller
// -------------------------------------------------------------------------
import { Op } from "sequelize";
import { ProductEvent } from "./db.js";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { eventsLimiter } from "./ratelimit.js";

export const SCHEMA_VERSION = 1;
const DAY = 86_400_000;
// Ids (uuid), slugs and enum words only.
const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

// name -> allowed prop names.
export const EVENTS = {
  signup: ["persona"],
  email_verified: [],
  login: ["method"],
  community_join: ["community"],
  community_leave: ["community"],
  post_create: ["community"],
  comment_create: ["postId"],
  reaction_add: [],
  message_send: [],
  event_register: ["eventId", "status"],
  event_checkin: ["eventId"],
  report_create: ["targetType"],
  member_search: ["results"],
  tour_done: [],
  export_create: ["dataset"],
  hub_content_publish: ["version"],
  appeal_create: [],
};

function cleanProps(name, props) {
  const out = {};
  for (const key of EVENTS[name]) {
    const v = props?.[key];
    if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) out[key] = v;
    else if (typeof v === "string" && SAFE.test(v)) out[key] = v;
  }
  return out;
}

// track(name, user, props, { consentOnly }). Resolves to true when a row was
// written. Never throws. consentOnly: write only when the member agreed
// (used for tour_done, which the browser posts).
export async function track(name, user, props = {}, { consentOnly = false } = {}) {
  try {
    if (!config.events.enabled) return false;
    if (!Object.hasOwn(EVENTS, name)) return false;
    const consent = !!user?.analyticsConsent;
    if (consentOnly && !consent) return false;
    // At most one tour_done row per member per UTC day. The unique index on
    // (UserId, dayKey) (migration 0013) refuses a second insert, so parallel
    // calls cannot both write. Rows from before 0013 have no dayKey.
    const dayKey = name === "tour_done" && consent ? new Date().toISOString().slice(0, 10) : null;
    await ProductEvent.create({
      name,
      schemaVersion: SCHEMA_VERSION,
      product: "communities",
      UserId: consent ? user.id : null,
      consent,
      dayKey,
      props: JSON.stringify(cleanProps(name, props)),
    });
    return true;
  } catch (e) {
    if (e?.name === "SequelizeUniqueConstraintError") return false; // the daily cap, not a failure
    logger.warn("events.write_failed", { code: "event_write_failed" });
    return false;
  }
}

// Consent withdrawal and account deletion: past rows lose the member link.
// Pass the caller's transaction so the unlink and the consent change commit
// together. Rows are kept as anonymous counts.
export function unlinkUserEvents(userId, transaction) {
  return ProductEvent.update({ UserId: null, consent: false }, { where: { UserId: userId }, transaction, silent: true });
}

// Housekeeping: rows older than EVENT_RETENTION_DAYS (default 180) go.
export async function deleteOldEvents(days = config.events.retentionDays) {
  return ProductEvent.destroy({ where: { createdAt: { [Op.lt]: new Date(Date.now() - days * DAY) } } });
}

// Counts per event per day (raw numbers). Shared by the summary route and the
// masked admin ops page (server/routes/admin-ops.js).
export async function buildSummary(days) {
  if (!config.events.enabled)
    return { enabled: false, message: "Event logging is off", schemaVersion: SCHEMA_VERSION, periodDays: days, items: [] };
  const since = new Date(Date.now() - days * DAY);
  const dayKeys = [];
  for (let i = days - 1; i >= 0; i--) dayKeys.push(new Date(Date.now() - i * DAY).toISOString().slice(0, 10));
  const rows = await ProductEvent.findAll({ where: { createdAt: { [Op.gte]: since } }, attributes: ["name", "createdAt"], raw: true });
  const per = new Map(Object.keys(EVENTS).map((n) => [n, new Map(dayKeys.map((k) => [k, 0]))]));
  for (const r of rows) {
    const m = per.get(r.name);
    const k = new Date(r.createdAt).toISOString().slice(0, 10);
    if (m && m.has(k)) m.set(k, m.get(k) + 1);
  }
  return {
    enabled: true,
    message: "",
    schemaVersion: SCHEMA_VERSION,
    periodDays: days,
    since: since.toISOString(),
    items: [...per].map(([name, m]) => ({
      name,
      total: [...m.values()].reduce((a, b) => a + b, 0),
      byDay: dayKeys.map((day) => ({ day, count: m.get(day) })),
    })),
  };
}

export function registerEventRoutes(app, deps) {
  const { auth, admin, fail } = deps;

  // Counts per event per day. No raw rows and no user ids leave the server.
  // shortcut: days are bucketed in JS over at most 30 days of rows, the same
  // way analytics.js does it (one code path for SQLite and PostgreSQL);
  // move to a SQL GROUP BY if one month ever holds millions of rows.
  app.get("/api/v1/admin/events/summary", auth, admin, async (req, res, next) => {
    try {
      const days = Number.parseInt(req.query.days, 10);
      if (![7, 30].includes(days)) return fail(res, 400, "invalid_period");
      res.json(await buildSummary(days));
    } catch (e) {
      next(e);
    }
  });

  // The browser tells the server the first-run tour was finished. Counted
  // only for members who agreed to "Help improve the hub".
  app.post("/api/v1/me/analytics/tour-done", auth, eventsLimiter, async (req, res) => {
    await track("tour_done", req.user, {}, { consentOnly: true });
    res.json({ ok: true });
  });
}

export default { track, registerEventRoutes, deleteOldEvents, unlinkUserEvents, EVENTS, SCHEMA_VERSION };
