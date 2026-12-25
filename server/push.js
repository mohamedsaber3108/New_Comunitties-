// -------------------------------------------------------------------------
// Web push (spec section 10, feature 35; migration 0031).
//
//   GET    /api/v1/push/config           { enabled, publicKey }  (public key only when ON)
//   GET    /api/v1/push/subscriptions    my device count
//   POST   /api/v1/push/subscriptions    { endpoint, keys: { p256dh, auth } } subscribe this device
//   DELETE /api/v1/push/subscriptions    { endpoint } unsubscribe this device
//   POST   /api/v1/push/test             send a test push to my devices (3 per hour)
//
// OFF by default: needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT
// AND the feature flag push.enabled switched on (a missing flag is OFF here).
//
// Sending: notify() (server/index.js) queues a "push" job in the outbox; the
// worker calls deliverPush(). The payload is minimal: a fixed label per
// notification kind and a same-site link. Message text and names are never in
// it ("New message" for a DM). TTL 1 hour, urgency "high" for DMs and security
// alerts, "normal" otherwise. Dead endpoints (404/410) are deleted.
//
// Safety of the subscribe call: the server later POSTs to the endpoint, so it
// must be https on the default port, a real host name (no IP address, no
// localhost, no single-label name), with no user info, at most 500 characters.
// -------------------------------------------------------------------------
import crypto from "node:crypto";
import { sendNotification } from "web-push";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { PushSubscription, FeatureFlag, NotificationPreference, User } from "./db.js";
import { evaluateFlag } from "./flags.js";
import { registerHandler, enqueue } from "./jobs.js";
import { createLimiter } from "./ratelimit.js";

export const MAX_DEVICES = 10;
export const HOURLY_CAP = 30;
const B64U = /^[A-Za-z0-9_-]+$/;

export const pushConfigured = () =>
  !!(config.push.publicKey && config.push.privateKey && /^(mailto:|https:\/\/)/.test(config.push.subject));

export async function pushEnabled() {
  if (!pushConfigured()) return false;
  const flag = await FeatureFlag.findOne({ where: { key: "push.enabled" } });
  return !!flag && evaluateFlag(flag, null);
}

export function checkEndpoint(raw) {
  if (typeof raw !== "string" || raw.length > 500) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || !h.includes(".") || h.startsWith("[") || /^[\d.]+$/.test(h)) return null;
  if (/\.(local|internal|localhost|lan|home|corp)$/.test(h)) return null;
  return u.href;
}

const hashEndpoint = (e) => crypto.createHash("sha256").update(e).digest("hex");

// ---- Delivery -----------------------------------------------------------
let sender = (sub, payload, opts) => sendNotification(sub, payload, opts);
// Tests replace the sender with a mock push service.
export const setPushSender = (fn) => {
  sender = fn || ((sub, payload, opts) => sendNotification(sub, payload, opts));
};

const LABELS = {
  message: ["رسالة جديدة", "New message"],
  mention: ["تمت الإشارة إليك", "You were mentioned"],
  event_ticket: ["تحديث الفعالية", "Event update"],
  event_cancelled: ["تحديث الفعالية", "Event update"],
  security: ["تنبيه أمني", "Security alert"],
  test: ["إشعار تجريبي: الإشعارات تعمل", "Test notification: push works"],
  referral: ["عضو جديد انضم بدعوتك", "A new member joined with your invite"],
  subscription_active: ["تحديث الاشتراك", "Membership update"],
  subscription_expired: ["تحديث الاشتراك", "Membership update"],
  subscription_renewal: ["تحديث الاشتراك", "Membership update"],
  payment_attention: ["تحديث الدفع", "Payment update"],
};
const URGENT = new Set(["message", "security"]);
const safeHref = (h) => (typeof h === "string" && /^\/(?![/\\])/.test(h) && h.length < 300 ? h : "/notifications");

export function buildPayload(kind, href, language) {
  const en = language === "en";
  const [ar, e] = LABELS[kind] || ["لديك إشعار جديد", "You have a new notification"];
  return { title: "USAM", body: en ? e : ar, href: safeHref(href), tag: `usam-${kind}`.slice(0, 60), lang: en ? "en" : "ar" };
}

const sentLog = new Map(); // userId -> [timestamps] (per-process, single node)
function overHourlyCap(userId, now = Date.now()) {
  const list = (sentLog.get(userId) || []).filter((t) => now - t < 3600_000);
  if (list.length >= HOURLY_CAP) {
    sentLog.set(userId, list);
    return true;
  }
  list.push(now);
  sentLog.set(userId, list);
  return false;
}
export const resetPushLimits = () => sentLog.clear();

// Returns { sent, removed, failed }. Never throws for one bad device.
export async function deliverPush({ userId, kind, href }) {
  const out = { sent: 0, removed: 0, failed: 0 };
  if (!(await pushEnabled())) return out;
  const user = await User.findByPk(userId, { attributes: ["id", "status", "isDeleted", "language"] });
  if (!user || user.isDeleted || user.status !== "active") return out;
  const prefs = await NotificationPreference.findOne({ where: { UserId: userId } });
  if (prefs && prefs.push === false) return out;
  const subs = await PushSubscription.findAll({ where: { UserId: userId } });
  if (!subs.length) return out;
  if (overHourlyCap(userId)) return out;
  const payload = JSON.stringify(buildPayload(kind, href, user.language));
  const opts = {
    TTL: 3600,
    urgency: URGENT.has(kind) ? "high" : "normal",
    vapidDetails: { subject: config.push.subject, publicKey: config.push.publicKey, privateKey: config.push.privateKey },
    timeout: 10_000,
  };
  for (const s of subs) {
    try {
      await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.authKey } }, payload, opts);
      await s.update({ lastSuccessAt: new Date(), failureCount: 0 });
      out.sent++;
    } catch (err) {
      const code = err?.statusCode;
      if (code === 404 || code === 410) {
        await s.destroy();
        out.removed++;
      } else {
        out.failed++;
        const n = (s.failureCount || 0) + 1;
        if (n >= 8) {
          await s.destroy();
          out.removed++;
        } else await s.update({ failureCount: n });
        logger.warn("push.send_failed", { userId, status: code || 0 });
      }
    }
  }
  return out;
}

registerHandler("push", (payload) => deliverPush(payload || {}));

// Called from notify(): queue only when a device could receive it. Cheap checks first.
export async function queuePush(userId, kind, href) {
  if (!pushConfigured()) return;
  if (!(await PushSubscription.count({ where: { UserId: userId } }))) return;
  await enqueue("push", { userId, kind, href });
}

// ---- Routes -------------------------------------------------------------
export function registerPushRoutes(app, deps) {
  const { auth, fail, audit } = deps;
  const limit = createLimiter({ name: "push", windowMs: 10 * 60_000, max: 40, key: (req) => req.user?.id || req.ip });
  const testLimit = createLimiter({ name: "push-test", windowMs: 3600_000, max: 3, key: (req) => req.user?.id || req.ip });

  app.get("/api/v1/push/config", limit, async (req, res, next) => {
    try {
      const enabled = await pushEnabled();
      res.json({ enabled, publicKey: enabled ? config.push.publicKey : "" });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/push/subscriptions", auth, limit, async (req, res, next) => {
    try {
      res.json({ count: await PushSubscription.count({ where: { UserId: req.user.id } }), max: MAX_DEVICES });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/push/subscriptions", auth, limit, async (req, res, next) => {
    try {
      if (!(await pushEnabled())) return fail(res, 403, "push_disabled");
      const endpoint = checkEndpoint(req.body?.endpoint);
      const p256dh = req.body?.keys?.p256dh;
      const authKey = req.body?.keys?.auth;
      if (!endpoint || typeof p256dh !== "string" || typeof authKey !== "string") return fail(res, 400, "invalid_subscription");
      if (!B64U.test(p256dh) || p256dh.length > 120 || !B64U.test(authKey) || authKey.length > 40) return fail(res, 400, "invalid_subscription");
      const endpointHash = hashEndpoint(endpoint);
      const userAgent = String(req.get("user-agent") || "").slice(0, 200);
      const existing = await PushSubscription.findOne({ where: { endpointHash } });
      if (existing) {
        // The same browser signed in as someone else: the device now belongs to this member.
        await existing.update({ UserId: req.user.id, p256dh, authKey, userAgent, failureCount: 0 });
      } else {
        const mine = await PushSubscription.findAll({ where: { UserId: req.user.id }, order: [["createdAt", "ASC"]] });
        if (mine.length >= MAX_DEVICES) await mine[0].destroy();
        await PushSubscription.create({ UserId: req.user.id, endpointHash, endpoint, p256dh, authKey, userAgent });
      }
      await NotificationPreference.findOrCreate({ where: { UserId: req.user.id }, defaults: { UserId: req.user.id } });
      await audit(req, "push_subscribed", "user", req.user.id, "");
      res.status(201).json({ ok: true });
    } catch (e) {
      next(e);
    }
  });

  app.delete("/api/v1/push/subscriptions", auth, limit, async (req, res, next) => {
    try {
      const endpoint = checkEndpoint(req.body?.endpoint);
      if (!endpoint) return fail(res, 400, "invalid_subscription");
      const n = await PushSubscription.destroy({ where: { endpointHash: hashEndpoint(endpoint), UserId: req.user.id } });
      if (n) await audit(req, "push_unsubscribed", "user", req.user.id, "");
      res.json({ ok: true, removed: n });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/push/test", auth, testLimit, async (req, res, next) => {
    try {
      if (!(await pushEnabled())) return fail(res, 403, "push_disabled");
      const r = await deliverPush({ userId: req.user.id, kind: "test", href: "/settings/notifications" });
      res.json(r);
    } catch (e) {
      next(e);
    }
  });
}
