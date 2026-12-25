// Member-side P1 features (round 8; migration 0038).
//   GET  /api/v1/me/prefs        { checklistDismissed, bannerDismissedKey, digestOptOut }
//   PUT  /api/v1/me/prefs        any of the three; sets or clears them
//   GET  /api/v1/me/checklist    { dismissed, complete, items:[{key, done}] } for photo, community, first post
//   GET  /api/v1/plans/trial     { enabled, days, used, current, plans:[{code,...}] } priced plans only
//   POST /api/v1/subscriptions/trial   { planCode } start the free trial (flag plans.trial, default OFF)
// The trial takes NO payment and invents NO price: it only works for a plan
// that already has a price in Admin -> Billing (unpriced plans stay hidden and
// are refused), once per member, and only when the member has no paid plan now.
// The member gets the plan until the trial ends; nothing renews by itself.
import { Op } from "sequelize";
import { evaluateFlag } from "../flags.js";
import { hasPrice, isFreePlan as isFree, isListed, priceOf } from "../plan-pricing.js";
import { loadSettings, TRIAL_DAYS_DEFAULT } from "../site-settings.js";

const KEYS = { checklistDismissed: "checklist.dismissed", digestOptOut: "digest.optout", bannerDismissedKey: "banner.dismissed" };
const BANNER_KEY_RE = /^[0-9a-f]{16}$/;

export function registerP1MemberRoutes(app, deps) {
  const { auth, requireVerified, fail, audit, notify, publicPlan, UserPref, Membership, Post, Plan, Subscription, FeatureFlag, sequelize } = deps;

  const prefsOf = async (userId) => {
    const rows = await UserPref.findAll({ where: { UserId: userId, key: { [Op.in]: Object.values(KEYS) } }, raw: true });
    const v = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      checklistDismissed: v[KEYS.checklistDismissed] === "1",
      digestOptOut: v[KEYS.digestOptOut] === "1",
      bannerDismissedKey: v[KEYS.bannerDismissedKey] || null,
    };
  };
  async function setPref(userId, key, value) {
    if (value === null || value === "") return UserPref.destroy({ where: { UserId: userId, key } });
    const [row, created] = await UserPref.findOrCreate({ where: { UserId: userId, key }, defaults: { UserId: userId, key, value } });
    if (!created && row.value !== value) await row.update({ value });
  }

  app.get("/api/v1/me/prefs", auth, async (req, res, next) => {
    try {
      res.json(await prefsOf(req.user.id));
    } catch (e) {
      next(e);
    }
  });

  app.put("/api/v1/me/prefs", auth, async (req, res, next) => {
    try {
      const b = req.body || {};
      const todo = [];
      for (const k of ["checklistDismissed", "digestOptOut"]) {
        if (b[k] === undefined) continue;
        if (typeof b[k] !== "boolean") return fail(res, 400, "invalid_pref");
        todo.push([KEYS[k], b[k] ? "1" : null]);
      }
      if (b.bannerDismissedKey !== undefined) {
        if (b.bannerDismissedKey !== null && !(typeof b.bannerDismissedKey === "string" && BANNER_KEY_RE.test(b.bannerDismissedKey))) return fail(res, 400, "invalid_pref");
        todo.push([KEYS.bannerDismissedKey, b.bannerDismissedKey]);
      }
      if (!todo.length) return fail(res, 400, "nothing_to_update");
      for (const [key, value] of todo) await setPref(req.user.id, key, value);
      res.json(await prefsOf(req.user.id));
    } catch (e) {
      next(e);
    }
  });

  app.get("/api/v1/me/checklist", auth, async (req, res, next) => {
    try {
      const [prefs, communities, posts] = await Promise.all([
        prefsOf(req.user.id),
        Membership.count({ where: { UserId: req.user.id } }),
        Post.count({ where: { UserId: req.user.id, status: { [Op.ne]: "deleted" } } }),
      ]);
      const items = [
        { key: "photo", done: !!req.user.avatarUrl, href: "/settings/profile" },
        { key: "community", done: communities > 0, href: "/communities" },
        { key: "post", done: posts > 0, href: "/feed" },
      ];
      res.json({ dismissed: prefs.checklistDismissed, complete: items.every((i) => i.done), items });
    } catch (e) {
      next(e);
    }
  });

  // ---- trial -------------------------------------------------------------
  const trialOn = async (user) => {
    const flag = await FeatureFlag.findOne({ where: { key: "plans.trial" } });
    return !!flag && evaluateFlag(flag, user); // a missing flag is OFF here
  };
  const trialDays = async () => {
    const v = (await loadSettings()).trialDays;
    return Number.isInteger(v) && v >= 1 && v <= 60 ? v : TRIAL_DAYS_DEFAULT;
  };
  const usedTrial = async (userId) => (await Subscription.count({ where: { UserId: userId, provider: "trial" } })) > 0;
  const hasPaidNow = async (userId) =>
    (await Subscription.count({ where: { UserId: userId, status: "active", [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gt]: new Date() } }] } })) > 0;
  // The cheapest listed price of a plan, for ordering upgrades. Unpriced plans never appear.
  const lowestPrice = (p) => Math.min(...["monthly", "yearly"].filter((c) => hasPrice(p, c)).map((c) => priceOf(p, c)));

  app.get("/api/v1/plans/trial", auth, async (req, res, next) => {
    try {
      const enabled = await trialOn(req.user);
      const sub = await Subscription.findOne({ where: { UserId: req.user.id, status: { [Op.in]: ["active", "free"] } }, include: [Plan], order: [["createdAt", "DESC"]] });
      const plans = (await Plan.findAll({ where: { active: true }, order: [["monthlyEgp", "ASC"]] })).filter((p) => !isFree(p) && isListed(p));
      const cur = sub?.Plan && !isFree(sub.Plan) ? lowestPrice(sub.Plan) : 0;
      res.json({
        enabled,
        days: enabled ? await trialDays() : null,
        used: await usedTrial(req.user.id),
        current: sub?.Plan ? sub.Plan.code : null,
        // Plans a member can move up to: priced, active, and above the current one.
        plans: plans.filter((p) => lowestPrice(p) > cur).map((p) => publicPlan(p)),
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/subscriptions/trial", auth, requireVerified, async (req, res, next) => {
    try {
      if (!(await trialOn(req.user))) return fail(res, 403, "feature_disabled");
      const code = String(req.body?.planCode || "").slice(0, 32);
      const plan = await Plan.findOne({ where: { code, active: true } });
      if (!plan || isFree(plan)) return fail(res, 400, "invalid_plan");
      // No price set: the plan is not on sale, so it cannot be trialled either.
      if (!isListed(plan)) return fail(res, 400, "price_not_set");
      if (await usedTrial(req.user.id)) return fail(res, 409, "trial_used");
      if (await hasPaidNow(req.user.id)) return fail(res, 409, "already_subscribed");
      const days = await trialDays();
      const endsAt = new Date(Date.now() + days * 86_400_000);
      const sub = await sequelize.transaction(async (t) => {
        await Subscription.update({ status: "canceled", canceledAt: new Date() }, { where: { UserId: req.user.id, status: { [Op.in]: ["free", "pending_payment"] } }, transaction: t });
        return Subscription.create(
          { UserId: req.user.id, PlanId: plan.id, billingCycle: hasPrice(plan, "monthly") ? "monthly" : "yearly", status: "active", amountEgp: 0, provider: "trial", startsAt: new Date(), endsAt },
          { transaction: t },
        );
      });
      await audit(req, "start_trial", "subscription", sub.id, `${plan.code}:${days}d`);
      await notify(req.user.id, "subscription_active", "Your free trial has started", "/billing");
      res.status(201).json({ subscriptionId: sub.id, status: "active", trial: true, endsAt, plan: publicPlan(plan) });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerP1MemberRoutes };
