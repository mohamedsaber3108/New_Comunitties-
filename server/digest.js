// Weekly digest (round 8, P1 item 3; migration 0038).
//   buildDigest         pure-ish content generator for one member (top posts, upcoming events, new members)
//   sendWeeklyDigests   the scheduled job; does NOTHING unless BOTH switches are on:
//                       feature flag digest.weekly (default OFF) AND BROADCAST_EMAIL_ENABLED=true
//   GET /api/v1/admin/digest                  status: switches, opted-out count, last run counters
//   GET /api/v1/admin/digest/preview?userId=  the digest one member would get (default: me); nothing is sent
// Opt-out is per member (UserPref "digest.optout"), set in Settings; an opted-out
// member is never selected. Emails go through the existing outbox (server/jobs.js).
import { Op } from "sequelize";
import { evaluateFlag } from "./flags.js";

export const DIGEST_DAYS = 7;
export const DIGEST_GAP_MS = 6.5 * 86_400_000;
export const RUN_BATCH = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const oneLine = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

export async function buildDigest({ Membership, Post, Reaction, Event }, user, now = new Date()) {
  const since = new Date(now.getTime() - DIGEST_DAYS * 86_400_000);
  const mine = (await Membership.findAll({ where: { UserId: user.id }, attributes: ["CommunityId"], raw: true })).map((m) => m.CommunityId);
  const items = [];
  if (mine.length) {
    const posts = await Post.findAll({
      where: { CommunityId: { [Op.in]: mine }, status: "published", createdAt: { [Op.gte]: since }, UserId: { [Op.ne]: user.id } },
      attributes: ["id", "body", "createdAt"],
      order: [["createdAt", "DESC"]],
      limit: 100,
    });
    const likes = new Map();
    if (posts.length)
      for (const r of await Reaction.findAll({ where: { PostId: { [Op.in]: posts.map((p) => p.id) } }, attributes: ["PostId"], raw: true })) likes.set(r.PostId, (likes.get(r.PostId) || 0) + 1);
    const top = [...posts].sort((a, b) => (likes.get(b.id) || 0) - (likes.get(a.id) || 0) || b.createdAt - a.createdAt).slice(0, 5);
    for (const p of top) items.push({ kind: "post", text: oneLine(p.body, 120), href: `/posts/${p.id}` });
    const joined = await Membership.count({ where: { CommunityId: { [Op.in]: mine }, UserId: { [Op.ne]: user.id }, createdAt: { [Op.gte]: since } } });
    if (joined > 0) items.push({ kind: "members", count: joined, text: `${joined}`, href: "/members" });
  }
  const events = await Event.findAll({
    where: { status: "published", startsAt: { [Op.gte]: now, [Op.lte]: new Date(now.getTime() + DIGEST_DAYS * 86_400_000) } },
    attributes: ["id", "title", "startsAt"],
    order: [["startsAt", "ASC"]],
    limit: 3,
  });
  for (const e of events) items.push({ kind: "event", text: oneLine(e.title, 120), href: `/events/${e.id}`, startsAt: e.startsAt });
  return { items, empty: items.length === 0 };
}

// Plain-text lines (the email template escapes them).
export const lineOf = (i) =>
  i.kind === "members" ? `New members in your communities this week: ${i.count}` : i.kind === "event" ? `Upcoming event: ${i.text}` : `Popular post: ${i.text}`;

export async function sendWeeklyDigests(deps, now = new Date()) {
  const { FeatureFlag, User, UserPref, config, enqueueEmail } = deps;
  const flag = await FeatureFlag.findOne({ where: { key: "digest.weekly" } });
  if (!flag || !evaluateFlag(flag, null) || !config.broadcast.emailEnabled) return { skipped: true, sent: 0 };
  const optOut = new Set((await UserPref.findAll({ where: { key: "digest.optout", value: "1" }, attributes: ["UserId"], raw: true })).map((r) => r.UserId));
  const lasts = new Map((await UserPref.findAll({ where: { key: "digest.last" }, attributes: ["UserId", "value"], raw: true })).map((r) => [r.UserId, Date.parse(r.value)]));
  const users = await User.findAll({ where: { status: "active", isDeleted: false, emailVerified: true }, attributes: ["id", "name", "email"], order: [["createdAt", "ASC"]], limit: 5000 });
  let sent = 0;
  let looked = 0;
  for (const u of users) {
    if (looked >= RUN_BATCH) break;
    if (optOut.has(u.id) || (lasts.get(u.id) || 0) > now.getTime() - DIGEST_GAP_MS) continue;
    looked++;
    const d = await buildDigest(deps, u, now);
    if (!d.empty) {
      await enqueueEmail(u.email, "weeklyDigest", { name: u.name, items: d.items.map((i) => ({ text: lineOf(i), href: i.href })) });
      sent++;
    }
    const [row, created] = await UserPref.findOrCreate({ where: { UserId: u.id, key: "digest.last" }, defaults: { UserId: u.id, key: "digest.last", value: now.toISOString() } });
    if (!created) await row.update({ value: now.toISOString() });
  }
  return { skipped: false, sent, looked };
}

export function registerDigestRoutes(app, deps) {
  const { auth, admin, fail, FeatureFlag, User, UserPref, config } = deps;

  app.get("/api/v1/admin/digest", auth, admin, async (req, res, next) => {
    try {
      const flag = await FeatureFlag.findOne({ where: { key: "digest.weekly" } });
      res.json({
        flagOn: !!flag && evaluateFlag(flag, null),
        emailEnabled: !!config.broadcast.emailEnabled,
        willSend: !!flag && evaluateFlag(flag, null) && !!config.broadcast.emailEnabled,
        optedOut: await UserPref.count({ where: { key: "digest.optout", value: "1" } }),
        days: DIGEST_DAYS,
      });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/admin/digest/preview", auth, admin, async (req, res, next) => {
    try {
      const id = req.query.userId ? String(req.query.userId) : req.user.id;
      if (!UUID_RE.test(id)) return fail(res, 400, "invalid_user");
      const u = id === req.user.id ? req.user : await User.findByPk(id, { attributes: ["id", "name", "status", "isDeleted"] });
      if (!u || u.isDeleted) return fail(res, 404, "not_found");
      const d = await buildDigest(deps, u);
      // Only the content a member would receive: no email address is returned.
      res.json({ userId: u.id, name: u.name, empty: d.empty, items: d.items.map((i) => ({ kind: i.kind, line: lineOf(i), href: i.href })), sent: false });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerDigestRoutes, buildDigest, sendWeeklyDigests };
