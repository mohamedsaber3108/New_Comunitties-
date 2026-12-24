// -------------------------------------------------------------------------
// Referrals and invite links (spec section 10, feature 47; migration 0031).
//
//   GET   /api/v1/referrals/me                 my code, link, counts (creates the code on first use)
//   POST  /api/v1/referrals/me/revoke          revoke my code and get a new one
//   PATCH /api/v1/referrals/me/visibility      { visible } let the member who invited ME see my name
//   GET   /api/v1/referrals/code/:code         public: is this invite code valid? { valid }
//   GET   /api/v1/admin/referrals              admin: totals, top referrers, rejected by reason
//   POST  /api/v1/admin/referrals/enabled      admin: { enabled } the referrals.enabled flag
//
// The reward is a visible "Invited members" counter and a badge on the
// referrer's profile. No money, no plan change.
//
// Rules:
//  - Code: 8 random bytes (base64url), unique, revocable. A new sign-up that
//    arrives with ?ref=CODE is stored as a pending Referral.
//  - A referral is rewarded once, when the new member's email is verified
//    (immediately at sign-up when REQUIRE_EMAIL_VERIFICATION is off).
//  - Not rewarded: the referrer's own device on the referrer's own network
//    (same IP hash and same browser hash as one of the referrer's sessions),
//    a second new account from the same IP + browser already rewarded for this
//    referrer, and anything over REFERRAL_DAILY_CAP rewards per rolling day.
//  - Privacy: the referrer sees counts only. A referred member's name is shown
//    to the referrer only after that member turns it on.
//  - Switch: feature flag referrals.enabled (missing flag = ON).
// -------------------------------------------------------------------------
import crypto from "node:crypto";
import { Op, fn, col } from "sequelize";
import { config } from "./config.js";
import { User, Session, FeatureFlag, ReferralCode, Referral } from "./db.js";
import { makeIsFlagOn } from "./flags.js";
import { createLimiter } from "./ratelimit.js";

const isFlagOn = makeIsFlagOn(FeatureFlag);
export const referralsEnabled = () => isFlagOn("referrals.enabled", null);

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export const ipHash = (ip) => sha(`ref-ip:${ip || ""}`);
export const uaHash = (ua) => sha(`ref-ua:${String(ua || "").slice(0, 300)}`);
export const CODE_RE = /^[A-Za-z0-9_-]{8,24}$/;
const DAY = 24 * 3600_000;

export const inviteLink = (code) => `${config.frontendUrl.replace(/\/$/, "")}/join?ref=${code}`;
export const whatsappLink = (code, text) => `https://wa.me/?text=${encodeURIComponent(`${text} ${inviteLink(code)}`)}`;

async function activeCode(userId, create = true) {
  let row = await ReferralCode.findOne({ where: { UserId: userId, revokedAt: null } });
  if (!row && create) {
    for (let i = 0; i < 5 && !row; i++) {
      try {
        row = await ReferralCode.create({ UserId: userId, code: crypto.randomBytes(8).toString("base64url") });
      } catch (e) {
        if (e?.name !== "SequelizeUniqueConstraintError") throw e;
        // Two requests at once, or a code clash: look again, or try a new code.
        row = await ReferralCode.findOne({ where: { UserId: userId, revokedAt: null } });
      }
    }
  }
  return row;
}

export const invitedCount = (userId) => Referral.count({ where: { referrerId: userId, status: "rewarded" } });

// Called by sign-up. Never throws and never reveals anything to the caller.
export async function recordReferral(req, user, rawCode) {
  try {
    if (typeof rawCode !== "string" || !CODE_RE.test(rawCode)) return null;
    if (!(await referralsEnabled())) return null;
    const row = await ReferralCode.findOne({ where: { code: rawCode, revokedAt: null } });
    if (!row || row.UserId === user.id) return null;
    const referrer = await User.findByPk(row.UserId, { attributes: ["id", "status", "isDeleted", "email"] });
    if (!referrer || referrer.isDeleted || referrer.status !== "active" || referrer.email === user.email) return null;
    return await Referral.create({
      referrerId: referrer.id,
      refereeId: user.id,
      ipHash: ipHash(req.ip),
      uaHash: uaHash(req.get?.("user-agent") || req.headers?.["user-agent"]),
    });
  } catch {
    return null;
  }
}

// Decide a pending referral. Returns "rewarded", a rejection reason, or null (nothing to do).
export async function settleReferral(refereeId, { notify } = {}) {
  const ref = await Referral.findOne({ where: { refereeId, status: "pending" } });
  if (!ref) return null;
  if (!(await referralsEnabled())) return null; // stays pending while the switch is off
  const reject = async (reason) => {
    await Referral.update({ status: "rejected", reason }, { where: { id: ref.id, status: "pending" } });
    return reason;
  };
  const [referrer, referee] = await Promise.all([User.findByPk(ref.referrerId), User.findByPk(refereeId)]);
  if (!referrer || referrer.isDeleted || referrer.status !== "active") return reject("referrer_inactive");
  if (!referee || referee.isDeleted || referee.status !== "active") return reject("referee_inactive");
  if (referrer.id === referee.id) return reject("self_referral");
  // Same device on the same network as the referrer: the member invited themself.
  if (ref.ipHash && ref.uaHash) {
    const sessions = await Session.findAll({ where: { UserId: referrer.id }, order: [["createdAt", "DESC"]], limit: 30, attributes: ["ip", "userAgent"] });
    if (sessions.some((s) => ipHash(s.ip) === ref.ipHash && uaHash(s.userAgent) === ref.uaHash)) return reject("self_referral");
    const twin = await Referral.count({
      where: { referrerId: referrer.id, status: "rewarded", ipHash: ref.ipHash, uaHash: ref.uaHash, id: { [Op.ne]: ref.id } },
    });
    if (twin) return reject("duplicate_device");
  }
  const today = await Referral.count({
    where: { referrerId: referrer.id, status: "rewarded", rewardedAt: { [Op.gt]: new Date(Date.now() - DAY) } },
  });
  if (today >= config.referralDailyCap) return reject("daily_cap");
  const [n] = await Referral.update({ status: "rewarded", rewardedAt: new Date() }, { where: { id: ref.id, status: "pending" } });
  if (!n) return null;
  // Counts only: the notification never names the new member.
  if (notify) await notify(referrer.id, "referral", "A new member joined with your invite link", "/invite");
  return "rewarded";
}

export function registerReferralRoutes(app, deps) {
  const { auth, admin, fail, audit, notify } = deps;
  const limit = createLimiter({ name: "referrals", windowMs: 10 * 60_000, max: 60, key: (req) => req.user?.id || req.ip });
  const publicLimit = createLimiter({ name: "referral-code", windowMs: 10 * 60_000, max: 60 });
  const gate = async (req, res, next) => {
    try {
      if (!(await referralsEnabled())) return fail(res, 403, "feature_disabled");
      next();
    } catch (e) {
      next(e);
    }
  };

  app.get("/api/v1/referrals/me", auth, limit, gate, async (req, res, next) => {
    try {
      const row = await activeCode(req.user.id);
      const [invited, pending, named, mine] = await Promise.all([
        invitedCount(req.user.id),
        Referral.count({ where: { referrerId: req.user.id, status: "pending" } }),
        Referral.findAll({ where: { referrerId: req.user.id, status: "rewarded", nameVisible: true }, limit: 50 }),
        Referral.findOne({ where: { refereeId: req.user.id } }),
      ]);
      const people = named.length
        ? await User.findAll({ where: { id: named.map((r) => r.refereeId), isDeleted: false }, attributes: ["id", "name", "username"] })
        : [];
      res.json({
        code: row.code,
        link: inviteLink(row.code),
        whatsappUrl: whatsappLink(row.code, "Join me on USAM Communities / انضم إليّ في مجتمعات USAM:"),
        invited,
        pending,
        dailyCap: config.referralDailyCap,
        // Only members who chose to be named.
        named: people.map((p) => ({ name: p.name, username: p.username })),
        referredBy: mine ? { exists: true, nameVisible: !!mine.nameVisible } : { exists: false, nameVisible: false },
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/referrals/me/revoke", auth, limit, gate, async (req, res, next) => {
    try {
      const old = await ReferralCode.findOne({ where: { UserId: req.user.id, revokedAt: null } });
      if (old) await old.update({ revokedAt: new Date() });
      const row = await activeCode(req.user.id);
      await audit(req, "referral_code_revoked", "user", req.user.id, "");
      res.json({ code: row.code, link: inviteLink(row.code), whatsappUrl: whatsappLink(row.code, "Join me on USAM Communities / انضم إليّ في مجتمعات USAM:") });
    } catch (e) {
      next(e);
    }
  });

  app.patch("/api/v1/referrals/me/visibility", auth, limit, async (req, res, next) => {
    try {
      if (typeof req.body?.visible !== "boolean") return fail(res, 400, "invalid_visibility");
      const [n] = await Referral.update({ nameVisible: req.body.visible }, { where: { refereeId: req.user.id } });
      if (!n) return fail(res, 404, "not_found");
      res.json({ visible: req.body.visible });
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/referrals/code/:code", publicLimit, async (req, res, next) => {
    try {
      const code = String(req.params.code || "");
      if (!CODE_RE.test(code) || !(await referralsEnabled())) return res.json({ valid: false });
      res.json({ valid: !!(await ReferralCode.findOne({ where: { code, revokedAt: null }, attributes: ["id"] })) });
    } catch (e) {
      next(e);
    }
  });

  // ---- Admin ----------------------------------------------------------
  app.get("/api/v1/admin/referrals", auth, admin, async (req, res, next) => {
    try {
      const rows = await Referral.findAll({ attributes: ["status", [fn("COUNT", col("id")), "n"]], group: ["status"], raw: true });
      const totals = { rewarded: 0, pending: 0, rejected: 0 };
      for (const r of rows) totals[r.status] = Number(r.n);
      const reasons = await Referral.findAll({ where: { status: "rejected" }, attributes: ["reason", [fn("COUNT", col("id")), "n"]], group: ["reason"], raw: true });
      const top = await Referral.findAll({
        where: { status: "rewarded" },
        attributes: ["referrerId", [fn("COUNT", col("id")), "n"]],
        group: ["referrerId"],
        order: [[fn("COUNT", col("id")), "DESC"]],
        limit: 20,
        raw: true,
      });
      const users = top.length ? await User.findAll({ where: { id: top.map((t) => t.referrerId) }, attributes: ["id", "name", "username"] }) : [];
      const by = new Map(users.map((u) => [u.id, u]));
      res.json({
        enabled: await referralsEnabled(),
        dailyCap: config.referralDailyCap,
        totals,
        rejectedByReason: Object.fromEntries(reasons.map((r) => [r.reason || "unknown", Number(r.n)])),
        top: top.map((t) => ({ userId: t.referrerId, name: by.get(t.referrerId)?.name || "", username: by.get(t.referrerId)?.username || "", invited: Number(t.n) })),
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/referrals/enabled", auth, admin, async (req, res, next) => {
    try {
      if (typeof req.body?.enabled !== "boolean") return fail(res, 400, "invalid_flag");
      const key = "referrals.enabled";
      let flag = await FeatureFlag.findOne({ where: { key } });
      const before = flag ? !!flag.enabled : true;
      if (!flag) flag = await FeatureFlag.create({ key, enabled: req.body.enabled, description: "Member invite links and the Invited members counter", descriptionEn: "Member invite links and the Invited members counter" });
      else await flag.update({ enabled: req.body.enabled });
      await audit(req, "update_feature_flag", "feature_flag", flag.id, { key, diff: { enabled: { from: before, to: req.body.enabled } } });
      res.json({ enabled: req.body.enabled });
    } catch (e) {
      next(e);
    }
  });
}
