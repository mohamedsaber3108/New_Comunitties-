// The dates of a paid term, for every way a term can start (card payment,
// 100% coupon, bank approval, admin grant).
import { Op } from "sequelize";
import { Subscription } from "./db.js";
import { publishedVersionId } from "./entitlements.js";

// 31 January + 1 month = 28 or 29 February (never 2 or 3 March).
export function addMonths(date, months) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}
export const cycleMonths = (cycle) => (cycle === "yearly" ? 12 : 1);

// Pure. `running`: the member's active terms of the SAME plan that end later than now.
//   renewal            starts when the running term ends, so no paid day is lost
//   monthly -> yearly  starts now, with the unused days added at the end
export function planTerm(running, { cycle, months = cycleMonths(cycle), now = new Date() }) {
  const lastEnd = Math.max(0, ...running.map((s) => new Date(s.endsAt).getTime()));
  if (!lastEnd) return { startsAt: now, endsAt: addMonths(now, months), replace: true };
  if (cycle === "yearly" && running.every((s) => s.billingCycle === "monthly"))
    return { startsAt: now, endsAt: new Date(addMonths(now, months).getTime() + (lastEnd - now.getTime())), replace: true };
  const startsAt = new Date(lastEnd);
  return { startsAt, endsAt: addMonths(startsAt, months), replace: false };
}

// Reads the running terms, ends the ones the new term replaces and returns the
// fields of the new active subscription. Call it inside the activating transaction.
export async function openTerm({ userId, planId, cycle, months, exceptId = null, now = new Date() }, transaction) {
  const mine = { UserId: userId, status: "active", ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}) };
  const running = await Subscription.findAll({ where: { ...mine, PlanId: planId, endsAt: { [Op.gt]: now } }, transaction });
  const { startsAt, endsAt, replace } = planTerm(running, { cycle, months, now });
  await Subscription.update(
    { status: "canceled", canceledAt: now },
    { where: { ...mine, ...(replace ? {} : { PlanId: { [Op.ne]: planId } }) }, transaction },
  );
  return { status: "active", startsAt, endsAt, PlanVersionId: await publishedVersionId(planId, transaction) };
}

// True when another active term of the member carries on after this one.
export const isRenewed = async (sub) =>
  !!(await Subscription.count({ where: { UserId: sub.UserId, status: "active", id: { [Op.ne]: sub.id }, endsAt: { [Op.gt]: sub.endsAt } } }));
