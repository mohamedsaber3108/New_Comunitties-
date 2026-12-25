// What a member may do. This file is the only place that decides it.
//   resolveEntitlements(userId) -> { plan, cycle, sources, features }
//   can(userId, key)            -> boolean
// Everybody has the published Free version. A paid subscription that is still
// running, a USAM bundle and an admin grant add to it: a feature is on when any
// source turns it on, and the highest limit wins (null = unlimited).
import { Op } from "sequelize";
import { sequelize, EntitlementGrant, FeatureDefinition, Plan, PlanFeature, PlanVersion, Subscription, UsageCounter } from "./db.js";
import { FREE_PLAN_CODE } from "./plan-pricing.js";
import { getSettingValues } from "./site-settings.js";

const ZONE = "Africa/Cairo";
const cairoParts = (d) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((p) => [p.type, Number(p.value)]),
  );
// Uses are counted by calendar month in Cairo, for everybody: "2026-12".
export function periodKey(now = new Date()) {
  const p = cairoParts(now);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}
// The first moment of the next month in Cairo.
export function periodEnd(now = new Date()) {
  const p = cairoParts(now);
  const wall = Date.UTC(p.year, p.month, 1);
  const w = cairoParts(new Date(wall));
  const offset = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute) - wall;
  return new Date(wall - offset);
}

const better = (a, b) => (a === null || b === null ? null : Math.max(a, b));

// Pure: adds one source's features to `out`. rows: PlanFeature-like objects.
export function addSource(out, rows, { cycle = "monthly", anyCycle = false } = {}) {
  for (const r of rows) {
    if (!r.enabled || (r.cycleCondition === "yearly" && cycle !== "yearly" && !anyCycle)) continue;
    const cur = out[r.featureKey];
    const limit = r.limitValue ?? null;
    out[r.featureKey] = { enabled: true, limit: cur?.enabled ? better(cur.limit, limit) : limit };
  }
  return out;
}

const published = (PlanId, transaction) =>
  PlanVersion.findOne({ where: { PlanId, state: "published" }, include: [PlanFeature], order: [["version", "DESC"]], transaction });
export const publishedVersionId = async (PlanId, transaction) =>
  (await PlanVersion.findOne({ where: { PlanId, state: "published" }, attributes: ["id"], order: [["version", "DESC"]], transaction }))?.id || null;

export async function resolveEntitlements(userId, { now = new Date(), transaction } = {}) {
  const running = { [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gt]: now } }] };
  const [defs, free, pro, subs, grants, counters] = await Promise.all([
    FeatureDefinition.findAll({ where: { status: { [Op.ne]: "retired" } }, order: [["sort", "ASC"]], transaction }),
    Plan.findOne({ where: { code: FREE_PLAN_CODE }, transaction }),
    Plan.findOne({ where: { code: "pro" }, transaction }),
    // "active" is only used for paid plans; the member's free row is "free".
    Subscription.findAll({
      where: { UserId: userId, status: "active", startsAt: { [Op.or]: [null, { [Op.lte]: now }] }, ...running },
      include: [Plan],
      order: [["createdAt", "DESC"]],
      transaction,
    }),
    EntitlementGrant.findAll({ where: { UserId: userId, startsAt: { [Op.lte]: now }, ...running }, include: [Plan], order: [["createdAt", "DESC"]], transaction }),
    UsageCounter.findAll({ where: { UserId: userId, periodKey: periodKey(now) }, transaction }),
  ]);
  const access = {};
  const featuresOf = async (planId) => ((await published(planId, transaction)) || (pro && (await published(pro.id, transaction))))?.PlanFeatures || [];
  if (free) addSource(access, (await published(free.id, transaction))?.PlanFeatures || []);
  const sources = [];
  for (const s of subs) {
    // A running term keeps the better of the version it was bought with and the
    // current one. A term sold before versions existed had no yearly condition.
    const opts = { cycle: s.billingCycle, anyCycle: !s.PlanVersionId };
    addSource(access, await featuresOf(s.PlanId), opts);
    if (s.PlanVersionId) addSource(access, await PlanFeature.findAll({ where: { PlanVersionId: s.PlanVersionId }, transaction }), opts);
    sources.push({ type: "subscription", plan: s.Plan?.code || null, cycle: s.billingCycle, endsAt: s.endsAt || null });
  }
  for (const g of grants) {
    if (g.PlanId) addSource(access, await featuresOf(g.PlanId), { cycle: g.cycle });
    if (g.featureKey) addSource(access, [{ featureKey: g.featureKey, enabled: true, limitValue: g.limitValue }]);
    sources.push({ type: g.source, plan: g.Plan?.code || null, feature: g.featureKey || null, cycle: g.cycle, endsAt: g.endsAt || null });
  }
  const main = sources.find((s) => s.plan);
  const counts = new Map(counters.map((c) => [c.featureKey, c]));
  const resetsAt = periodEnd(now);
  const features = {};
  for (const d of defs) {
    const a = access[d.key] || { enabled: false, limit: 0 };
    if (d.type !== "limit") {
      features[d.key] = { enabled: a.enabled };
      continue;
    }
    const used = counts.get(d.key)?.used || 0;
    const bonus = counts.get(d.key)?.bonus || 0;
    features[d.key] = { enabled: a.enabled, limit: a.limit, used, bonus, remaining: a.limit === null ? null : Math.max(0, a.limit + bonus - used), resetsAt };
  }
  return { plan: main?.plan || FREE_PLAN_CODE, cycle: main?.cycle || null, sources, features };
}

export async function can(userId, key, opts) {
  return !!(await resolveEntitlements(userId, opts)).features[key]?.enabled;
}

// ---- limits ----------------------------------------------------------------
// The site setting `entitlementsMode`:
//   off      nothing is counted or blocked
//   shadow   uses are counted, and what a limit would have stopped is counted
//            too, but nothing is blocked (the default)
//   enforce  the limits apply
export async function entitlementsMode(transaction) {
  return (await getSettingValues(transaction)).entitlementsMode || "shadow";
}
const isStaff = (user) => ["moderator", "admin", "super_admin"].includes(user.role);
const denied = (code, key, extra = {}) => Object.assign(new Error(code), { status: 403, code, key, ...extra });

// Answers a request stopped by a plan. Returns false when `e` is another error.
export function sendDenied(res, e) {
  if (!["limit_reached", "upgrade_required", "annual_required"].includes(e?.code)) return false;
  res.status(403).json({ error: e.code, feature: e.key, ...(e.resetsAt ? { limit: e.limit, resetsAt: e.resetsAt } : {}) });
  return true;
}

async function counter(UserId, featureKey, now, transaction) {
  const where = { UserId, featureKey, periodKey: periodKey(now) };
  // ON CONFLICT DO NOTHING: two first uses at the same moment make one row.
  await UsageCounter.bulkCreate([where], { ignoreDuplicates: true, transaction });
  return where;
}

// Takes one use of a monthly limit. Call it inside the transaction of the
// action, so a failed action gives the use back. The check and the count are
// one UPDATE: two requests cannot both take the last use.
export async function consume(user, key, transaction, now = new Date()) {
  const mode = await entitlementsMode(transaction);
  if (mode === "off" || isStaff(user)) return;
  const f = (await resolveEntitlements(user.id, { now, transaction })).features[key];
  const where = await counter(user.id, key, now, transaction);
  const max = f?.enabled ? f.limit : 0;
  const free = max === null ? {} : { used: { [Op.lt]: sequelize.literal(`${Number(max)} + "bonus"`) } };
  const [taken] = await UsageCounter.update({ used: sequelize.literal('"used" + 1') }, { where: { ...where, ...free }, transaction });
  if (taken) return;
  if (mode === "enforce") throw denied("limit_reached", key, { limit: max, resetsAt: periodEnd(now) });
  await UsageCounter.update({ used: sequelize.literal('"used" + 1'), blocked: sequelize.literal('"blocked" + 1') }, { where, transaction });
}

// Gives one use back, in the period it was taken (`at`).
export async function release(userId, key, transaction, at = new Date()) {
  await UsageCounter.update(
    { used: sequelize.literal('"used" - 1') },
    { where: { UserId: userId, featureKey: key, periodKey: periodKey(at), used: { [Op.gt]: 0 } }, transaction },
  );
}

// A yes/no feature. Throws in enforce mode; counts in shadow mode.
export async function requireFeature(user, key, now = new Date()) {
  const mode = await entitlementsMode();
  if (mode === "off" || isStaff(user) || (await can(user.id, key, { now }))) return;
  if (mode === "enforce") throw denied("upgrade_required", key);
  await UsageCounter.update({ blocked: sequelize.literal('"blocked" + 1') }, { where: await counter(user.id, key, now) });
}

// Perks: any paid plan until the limits are enforced, then the plan's own rule
// (yearly only). `reason` tells the member what is missing.
export async function perkAccess(user) {
  const r = await resolveEntitlements(user.id);
  const paid = r.sources.find((s) => s.plan && s.plan !== FREE_PLAN_CODE);
  const plan = paid ? await Plan.findOne({ where: { code: paid.plan }, attributes: ["code", "nameAr", "nameEn"] }) : null;
  const allowed = !!r.features["perks.access"]?.enabled;
  const eligible = (await entitlementsMode()) === "enforce" ? allowed : !!paid || allowed;
  return { eligible, plan, reason: eligible ? null : paid ? "annual_required" : "paid_membership_required" };
}

// Members a limit stopped (or would have stopped) this month, by feature.
export async function blockedMembers(now = new Date()) {
  const rows = await UsageCounter.findAll({
    where: { periodKey: periodKey(now), blocked: { [Op.gt]: 0 } },
    attributes: ["featureKey", [sequelize.fn("COUNT", sequelize.col("UserId")), "members"], [sequelize.fn("SUM", sequelize.col("blocked")), "times"]],
    group: ["featureKey"],
    raw: true,
  });
  return rows.map((r) => ({ feature: r.featureKey, members: Number(r.members), times: Number(r.times) }));
}
