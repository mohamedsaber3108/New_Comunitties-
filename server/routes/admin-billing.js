// Admin billing (spec section 7 item 9, item 17). SERVER ONLY; the UI is a later task.
//   POST /api/v1/admin/plans/:id/archive        admin+  hide a plan from sale (existing subscribers keep it)
//   POST /api/v1/admin/plans/:id/restore        admin+  put an archived plan back on sale
//   POST /api/v1/admin/subscriptions/comp       admin+  grant a plan {userId, planCode, billingCycle, months, reason}
//                                               free plan: acts now. PAID plan: files a two-person approval
//                                               (action comp_plan, decided by a different super_admin)
//   POST /api/v1/admin/subscriptions/:id/extend admin+  {days, reason}
//   POST /api/v1/admin/subscriptions/:id/cancel admin+  {reason, immediate}
//   GET  /api/v1/admin/subscriptions            admin+  ALL statuses; filters status, plan, q, from, to; page, pageSize;
//                                               format=csv&reason=... for an audited CSV
//                                               (with none of those filters the old pending-only keyset list still answers)
//   GET  /api/v1/admin/payments/:id/receipt.html  admin+  printable receipt (Arabic RTL, no external assets)
//   GET  /api/v1/payments/:id/receipt.html        member  own paid or refunded payment
//   GET  /api/v1/admin/reports/revenue          admin+  by day or month, by plan, refunds, counts; format=csv&reason=...
// Plan list, create and edit already exist in server/account.js (/admin/plans).
// Every write is audited with before, after, ip and request id (JSON in AuditLog.details).
// The payment provider is never called from here, so PAYMENTS_ENABLED stays untouched.
import { createLimiter } from "../ratelimit.js";
import { toCsv } from "../exports.js";
import { hasPrice } from "../plan-pricing.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ["free", "pending_payment", "active", "past_due", "canceled", "expired"];
export const COMP_MAX_MONTHS = 36;
export const EXTEND_MAX_DAYS = 366;
const PAGE_MAX = 100;
const REVENUE_MAX_DAYS = 731;
const CSV_MAX_ROWS = 10000;
// Query keys that switch GET /admin/subscriptions from the old list to this one.
export const LIST_KEYS = ["status", "plan", "q", "from", "to", "page", "pageSize", "all"];

const writeLimiter = createLimiter({
  name: "admin-billing-write",
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_ADMIN_BILLING_PER_10MIN) || 30,
  key: (req) => `u:${req.user?.id || req.ip}`,
  skip: (req) => !req.user,
  countIf: (res) => res.statusCode < 400,
});
const csvOnly = (limiter) => (req, res, next) => (req.query.format === "csv" ? limiter(req, res, next) : next());
const csvLimiterBase = createLimiter({
  name: "admin-billing-csv",
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_ADMIN_BILLING_CSV_PER_HOUR) || 10,
  key: (req) => `u:${req.user?.id || req.ip}`,
  skip: (req) => !req.user,
});
const csvLimiter = csvOnly(csvLimiterBase);

export const escapeHtml = (v) =>
  String(v ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" })[c]);

const maskEmail = (e) => {
  const [l, d] = String(e || "").split("@");
  return d ? `${l.slice(0, 1)}***@${d}` : "";
};

function parseDate(v, endOfDay) {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function registerAdminBillingRoutes(app, deps) {
  const {
    sequelize, Op, User, Plan, Subscription, PaymentAttempt, Registration, Event,
    auth, admin, fail, clean, audit, notify, hasRole, contains,
  } = deps;

  const reasonOf = (req) => clean(req.body?.reason ?? req.query?.reason, 500);
  const REASON_MIN = 10;

  // One audit row: before and after snapshots, plus ip and request id.
  async function auditDiff(req, action, subjectType, subjectId, before, after, extra = {}, transaction) {
    const details = JSON.stringify({ before, after, ip: req.ip, requestId: req.id, ...extra });
    return audit(req, action, subjectType, String(subjectId), details, transaction);
  }
  deps.auditDiff = auditDiff;

  const planSnap = (p) => ({
    code: p.code, nameAr: p.nameAr, nameEn: p.nameEn, monthlyEgp: p.monthlyEgp, yearlyEgp: p.yearlyEgp, active: p.active, featured: p.featured,
  });
  const subSnap = (s) => ({
    status: s.status, planId: s.PlanId, billingCycle: s.billingCycle, amountEgp: s.amountEgp, provider: s.provider,
    startsAt: s.startsAt, endsAt: s.endsAt, canceledAt: s.canceledAt,
  });
  const priceFor = (plan, cycle) => (cycle === "yearly" ? plan.yearlyEgp : plan.monthlyEgp);

  // ---- Plans: archive and restore ----------------------------------------
  // Archive = active:false. /plans and POST /subscriptions only use active
  // plans, so nobody can buy it; subscriptions keep their PlanId and stay valid.
  async function setArchived(req, res, next, archive) {
    try {
      if (!UUID_RE.test(req.params.id)) return fail(res, 404, "not_found");
      const plan = await Plan.findByPk(req.params.id);
      if (!plan) return fail(res, 404, "not_found");
      const reason = reasonOf(req);
      if (reason.length < REASON_MIN) return fail(res, 400, "reason_required");
      if (archive === !plan.active) return fail(res, 409, archive ? "plan_already_archived" : "plan_not_archived");
      const before = planSnap(plan);
      await plan.update({ active: !archive });
      const subscribers = await Subscription.count({ where: { PlanId: plan.id, status: { [Op.in]: ["active", "free", "past_due"] } } });
      await auditDiff(req, archive ? "archive_plan" : "restore_plan", "plan", plan.id, before, planSnap(plan), { reason, subscribers });
      res.json({ id: plan.id, code: plan.code, archived: archive, subscribersKept: subscribers });
    } catch (e) {
      next(e);
    }
  }
  app.post("/api/v1/admin/plans/:id/archive", auth, admin, writeLimiter, (req, res, next) => setArchived(req, res, next, true));
  app.post("/api/v1/admin/plans/:id/restore", auth, admin, writeLimiter, (req, res, next) => setArchived(req, res, next, false));

  // ---- Comp or grant a plan ----------------------------------------------
  // Creates the comped subscription. Used directly for free plans and by the
  // approval (server/approvals.js) for paid plans. `t` is the caller's transaction.
  async function grantPlan({ userId, plan, cycle, months, adminId }, t) {
    const now = new Date();
    const paid = priceFor(plan, cycle) > 0;
    const endsAt = new Date(now);
    endsAt.setMonth(endsAt.getMonth() + months);
    if (paid)
      await Subscription.update(
        { status: "canceled", canceledAt: now },
        { where: { UserId: userId, status: "active" }, transaction: t },
      );
    return Subscription.create(
      {
        UserId: userId,
        PlanId: plan.id,
        billingCycle: cycle,
        status: paid ? "active" : "free",
        amountEgp: 0,
        provider: "comp",
        providerReference: `comp:${adminId}`,
        startsAt: now,
        endsAt: paid ? endsAt : null,
      },
      { transaction: t },
    );
  }

  app.post("/api/v1/admin/subscriptions/comp", auth, admin, writeLimiter, async (req, res, next) => {
    try {
      const userId = String(req.body?.userId || "");
      if (!UUID_RE.test(userId)) return fail(res, 400, "invalid_user");
      const reason = reasonOf(req);
      if (reason.length < REASON_MIN) return fail(res, 400, "reason_required");
      const cycle = req.body?.billingCycle === "yearly" ? "yearly" : "monthly";
      const months = req.body?.months === undefined ? (cycle === "yearly" ? 12 : 1) : Number(req.body.months);
      if (!Number.isInteger(months) || months < 1 || months > COMP_MAX_MONTHS) return fail(res, 400, "invalid_months");
      const member = await User.findByPk(userId);
      if (!member || member.isDeleted) return fail(res, 404, "user_not_found");
      const plan = await Plan.findOne({ where: { code: clean(req.body?.planCode, 32) } });
      if (!plan) return fail(res, 400, "invalid_plan");
      // A plan with no price for this cycle cannot be granted (it would be a free paid plan).
      if (!hasPrice(plan, cycle)) return fail(res, 400, "price_not_set");
      // Any paid comp (even of an archived plan) needs a second person.
      if (priceFor(plan, cycle) > 0) {
        // Two-person rule: a different super_admin approves it in /admin/approvals.
        return deps.requestApproval(req, res, {
          action: "comp_plan",
          targetType: "user",
          targetId: member.id,
          payload: { memberId: member.id, planCode: plan.code, billingCycle: cycle, months, priceEgp: priceFor(plan, cycle) },
        });
      }
      const sub = await sequelize.transaction(async (t) => {
        const s = await grantPlan({ userId: member.id, plan, cycle, months, adminId: req.user.id }, t);
        await auditDiff(req, "comp_plan", "subscription", s.id, null, subSnap(s), { reason, memberId: member.id, planCode: plan.code }, t);
        return s;
      });
      await notify(member.id, "subscription_active", "Your USAM Communities plan was updated", "/billing");
      res.status(201).json({ id: sub.id, status: sub.status, planCode: plan.code });
    } catch (e) {
      next(e);
    }
  });

  // Called by approvals.js inside its transaction, right after the request was claimed.
  deps.compPlanExecute = async (r, req, t) => {
    const p = JSON.parse(r.payload || "{}");
    const [member, plan] = await Promise.all([
      User.findByPk(p.memberId, { transaction: t }),
      Plan.findOne({ where: { code: p.planCode }, transaction: t }),
    ]);
    const stale = (m) => Object.assign(new Error(m), { status: 409 });
    if (!member || member.isDeleted || !plan) throw stale("request_stale");
    if (priceFor(plan, p.billingCycle) !== p.priceEgp) throw stale("request_stale");
    const sub = await grantPlan({ userId: member.id, plan, cycle: p.billingCycle, months: p.months, adminId: r.requestedById }, t);
    await auditDiff(
      req, "comp_plan", "subscription", sub.id, null, subSnap(sub),
      { reason: r.reason, memberId: member.id, planCode: plan.code, request: r.id, requester: r.requestedById, approver: req.user.id },
      t,
    );
    return { userId: member.id, subscriptionId: sub.id, endsAt: sub.endsAt };
  };

  // ---- Extend or cancel ---------------------------------------------------
  app.post("/api/v1/admin/subscriptions/:id/extend", auth, admin, writeLimiter, async (req, res, next) => {
    try {
      if (!UUID_RE.test(req.params.id)) return fail(res, 404, "not_found");
      const days = Number(req.body?.days);
      if (!Number.isInteger(days) || days < 1 || days > EXTEND_MAX_DAYS) return fail(res, 400, "invalid_days");
      const reason = reasonOf(req);
      if (reason.length < REASON_MIN) return fail(res, 400, "reason_required");
      const sub = await Subscription.findByPk(req.params.id, { include: [Plan] });
      if (!sub) return fail(res, 404, "not_found");
      if (!["active", "past_due", "expired"].includes(sub.status) || !sub.endsAt) return fail(res, 409, "subscription_not_extendable");
      const before = subSnap(sub);
      const base = new Date(Math.max(sub.endsAt.getTime(), Date.now()));
      const endsAt = new Date(base.getTime() + days * 86400_000);
      await sequelize.transaction(async (t) => {
        await sub.update({ endsAt, status: "active", canceledAt: null, renewalReminderSentAt: null }, { transaction: t });
        await auditDiff(req, "extend_subscription", "subscription", sub.id, before, subSnap(sub), { reason, days, memberId: sub.UserId }, t);
      });
      await notify(sub.UserId, "subscription_active", "Your USAM Communities plan was extended", "/billing");
      res.json({ id: sub.id, status: sub.status, endsAt: sub.endsAt });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/subscriptions/:id/cancel", auth, admin, writeLimiter, async (req, res, next) => {
    try {
      if (!UUID_RE.test(req.params.id)) return fail(res, 404, "not_found");
      const reason = reasonOf(req);
      if (reason.length < REASON_MIN) return fail(res, 400, "reason_required");
      const sub = await Subscription.findByPk(req.params.id);
      if (!sub) return fail(res, 404, "not_found");
      if (!["free", "pending_payment", "active", "past_due"].includes(sub.status)) return fail(res, 409, "subscription_not_cancelable");
      // immediate:false keeps access to the end of the paid term (same shape as a member cancel).
      const immediate = req.body?.immediate !== false || sub.status !== "active" || !sub.endsAt;
      const before = subSnap(sub);
      const now = new Date();
      await sequelize.transaction(async (t) => {
        await sub.update(immediate ? { status: "canceled", canceledAt: now } : { canceledAt: now }, { transaction: t });
        if (sub.status === "canceled")
          await PaymentAttempt.update(
            { status: "canceled" },
            { where: { SubscriptionId: sub.id, status: { [Op.in]: ["created", "pending"] } }, transaction: t },
          );
        await auditDiff(req, "cancel_subscription", "subscription", sub.id, before, subSnap(sub), { reason, immediate, memberId: sub.UserId }, t);
      });
      await notify(sub.UserId, "subscription_expired", "Your USAM Communities plan was canceled", "/billing");
      res.json({ id: sub.id, status: sub.status, canceledAt: sub.canceledAt, endsAt: sub.endsAt });
    } catch (e) {
      next(e);
    }
  });

  // ---- All subscriptions --------------------------------------------------
  app.get("/api/v1/admin/subscriptions", auth, admin, csvLimiter, async (req, res, next) => {
    try {
      const where = {};
      if (req.query.status !== undefined && req.query.status !== "") {
        if (!STATUSES.includes(req.query.status)) return fail(res, 400, "invalid_status");
        where.status = req.query.status;
      }
      const from = req.query.from ? parseDate(req.query.from, false) : null;
      const to = req.query.to ? parseDate(req.query.to, true) : null;
      if ((req.query.from && !from) || (req.query.to && !to)) return fail(res, 400, "invalid_date");
      if (from || to) where.createdAt = { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lte]: to } : {}) };
      const planCode = clean(req.query.plan, 32);
      const planWhere = planCode ? { code: planCode } : undefined;
      const q = clean(req.query.q, 80);
      const isSuper = hasRole(req.user, "super_admin");
      // Email search is a way to read emails that are masked, so only super_admin gets it.
      const userWhere = q
        ? { [Op.or]: [{ name: contains(q) }, { username: contains(q) }, ...(isSuper ? [{ email: contains(q) }] : [])] }
        : undefined;
      const csv = req.query.format === "csv";
      let reason = "";
      if (csv) {
        reason = reasonOf(req);
        if (reason.length < REASON_MIN) return fail(res, 400, "reason_required");
      }
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(PAGE_MAX, Math.max(1, Number(req.query.pageSize) || 25));
      const include = [
        { model: User, attributes: ["id", "name", "username", "email"], ...(userWhere ? { where: userWhere, required: true } : {}) },
        { model: Plan, ...(planWhere ? { where: planWhere, required: true } : {}) },
      ];
      const order = [["createdAt", "DESC"], ["id", "DESC"]];
      const shape = (s) => ({
        id: s.id,
        status: s.status,
        billingCycle: s.billingCycle,
        amountEgp: s.amountEgp,
        provider: s.provider,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        canceledAt: s.canceledAt,
        createdAt: s.createdAt,
        user: s.User ? { id: s.User.id, name: s.User.name, username: s.User.username, email: isSuper ? s.User.email : maskEmail(s.User.email) } : null,
        plan: s.Plan ? { id: s.Plan.id, code: s.Plan.code, nameAr: s.Plan.nameAr, nameEn: s.Plan.nameEn } : null,
      });
      if (csv) {
        const rows = await Subscription.findAll({ where, include, order, limit: CSV_MAX_ROWS + 1 });
        if (rows.length > CSV_MAX_ROWS) return fail(res, 409, "export_too_large");
        await audit(
          req, "export_subscriptions", "export", "subscriptions",
          JSON.stringify({ rows: rows.length, reason, filters: { status: where.status || null, plan: planCode || null, q: q || null, from: req.query.from || null, to: req.query.to || null }, ip: req.ip, requestId: req.id }),
        );
        const header = ["id", "createdAt", "status", "plan", "billingCycle", "amountEgp", "provider", "startsAt", "endsAt", "userId", "userName", "username"];
        const data = rows.map((s) => [s.id, s.createdAt, s.status, s.Plan?.code, s.billingCycle, s.amountEgp, s.provider, s.startsAt, s.endsAt, s.UserId, s.User?.name, s.User?.username]);
        res.set("Content-Type", "text/csv; charset=utf-8");
        res.set("Content-Disposition", `attachment; filename="usam-subscriptions-${new Date().toISOString().slice(0, 10)}.csv"`);
        res.set("Cache-Control", "no-store");
        return res.send("\uFEFF" + toCsv(header, data));
      }
      const { rows, count } = await Subscription.findAndCountAll({
        where, include, order, limit: pageSize, offset: (page - 1) * pageSize, distinct: true,
      });
      res.json({ items: rows.map(shape), page, pageSize, total: count, totalPages: Math.ceil(count / pageSize) });
    } catch (e) {
      next(e);
    }
  });

  // ---- Receipts -----------------------------------------------------------
  async function loadReceipt(id) {
    if (!UUID_RE.test(id)) return null;
    return PaymentAttempt.findByPk(id, {
      include: [
        { model: User, attributes: ["id", "name", "email"] },
        { model: Subscription, include: [Plan] },
        { model: Registration, include: [{ model: Event, attributes: ["id", "title"] }] },
      ],
    });
  }
  const money = (n, cur) => `${Number(n || 0).toLocaleString("en-US")} ${escapeHtml(cur || "EGP")}`;
  const STATUS_AR = { paid: "مدفوع", refunded: "مسترد", pending: "قيد الانتظار", created: "تم الإنشاء", failed: "فشل", canceled: "ملغي" };

  function renderReceipt(p, { staff }) {
    const number = `R-${p.createdAt.toISOString().slice(0, 10).replace(/-/g, "")}-${p.id.slice(0, 8).toUpperCase()}`;
    const plan = p.Subscription?.Plan;
    const item = p.Registration?.Event
      ? { ar: `تذكرة: ${p.Registration.Event.title}`, en: `Ticket: ${p.Registration.Event.title}` }
      : plan
        ? { ar: `${plan.nameAr}${p.Subscription.billingCycle === "yearly" ? " (سنوي)" : " (شهري)"}`, en: `${plan.nameEn} (${p.Subscription.billingCycle})` }
        : { ar: "—", en: "—" };
    const row = (ar, en, v) => `<tr><th>${escapeHtml(ar)}<span class="en">${escapeHtml(en)}</span></th><td>${v}</td></tr>`;
    const rows = [
      row("رقم الإيصال", "Receipt no.", `<bdi>${escapeHtml(number)}</bdi>`),
      row("التاريخ", "Date", `<bdi>${escapeHtml(p.createdAt.toISOString().slice(0, 10))}</bdi>`),
      row("العضو", "Member", escapeHtml(p.User?.name)),
      row("البريد الإلكتروني", "Email", `<bdi>${escapeHtml(p.User?.email)}</bdi>`),
      row("البند", "Item", `${escapeHtml(item.ar)}<span class="en">${escapeHtml(item.en)}</span>`),
      row("المبلغ", "Amount", `<bdi>${money(p.amountEgp, p.currency)}</bdi>`),
      row("المبلغ المسترد", "Refunded", `<bdi>${money(p.refundedAmountEgp, p.currency)}</bdi>`),
      row("الصافي", "Net", `<bdi>${money(p.amountEgp - (p.refundedAmountEgp || 0), p.currency)}</bdi>`),
      row("الحالة", "Status", `${escapeHtml(STATUS_AR[p.status] || p.status)}<span class="en">${escapeHtml(p.status)}</span>`),
    ];
    if (staff) {
      rows.push(row("مرجع المعالج", "Provider ref.", `<bdi>${escapeHtml(p.providerTransactionId || "-")}</bdi>`));
      rows.push(row("رقم الطلب", "Merchant order", `<bdi>${escapeHtml(p.merchantOrderId || "-")}</bdi>`));
    }
    return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escapeHtml(number)}</title>
<style>
body{font-family:Tahoma,"Segoe UI",Arial,sans-serif;margin:0;padding:24px;color:#111;background:#fff;line-height:1.6}
.sheet{max-width:640px;margin:0 auto;border:1px solid #bbb;padding:24px}
h1{font-size:20px;margin:0 0 4px}.sub{color:#555;margin:0 0 16px;font-size:13px}
table{width:100%;border-collapse:collapse}th,td{padding:8px 6px;border-bottom:1px solid #ddd;text-align:start;vertical-align:top}
th{width:38%;font-weight:600}.en{display:block;font-weight:400;color:#555;font-size:12px;direction:ltr;text-align:start}
.note{margin-top:16px;font-size:12px;color:#555}
@media print{body{padding:0}.sheet{border:0;max-width:none}.note{page-break-inside:avoid}@page{margin:16mm}}
</style></head><body><div class="sheet">
<h1>إيصال دفع<span class="en">Payment receipt</span></h1><p class="sub">USAM Communities</p>
<table>${rows.join("")}</table>
<p class="note">للطباعة: Ctrl+P أو القائمة &gt; طباعة. Print with Ctrl+P.</p>
</div></body></html>`;
  }

  function sendReceipt(res, html) {
    res.set("Content-Type", "text/html; charset=utf-8");
    res.set("Cache-Control", "no-store");
    res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.send(html);
  }

  app.get("/api/v1/admin/payments/:id/receipt.html", auth, admin, async (req, res, next) => {
    try {
      const p = await loadReceipt(req.params.id);
      if (!p) return fail(res, 404, "not_found");
      sendReceipt(res, renderReceipt(p, { staff: true }));
    } catch (e) {
      next(e);
    }
  });
  // Own receipt only. Another member's payment answers 404, same as a missing one.
  app.get("/api/v1/payments/:id/receipt.html", auth, async (req, res, next) => {
    try {
      const p = await loadReceipt(req.params.id);
      if (!p || p.UserId !== req.user.id) return fail(res, 404, "not_found");
      if (!["paid", "refunded"].includes(p.status) && !(p.refundedAmountEgp > 0)) return fail(res, 409, "receipt_unavailable");
      sendReceipt(res, renderReceipt(p, { staff: false }));
    } catch (e) {
      next(e);
    }
  });

  // ---- Revenue report -----------------------------------------------------
  // Gross counts payments with status paid or refunded, dated by createdAt
  // (the attempt has no separate paid-at column). Refunds are dated by refundedAt.
  app.get("/api/v1/admin/reports/revenue", auth, admin, csvLimiter, async (req, res, next) => {
    try {
      const group = req.query.group === "month" ? "month" : "day";
      const to = req.query.to ? parseDate(req.query.to, true) : new Date();
      if (!to) return fail(res, 400, "invalid_date");
      const from = req.query.from ? parseDate(req.query.from, false) : new Date(to.getTime() - 29 * 86400_000);
      if (!from || from > to) return fail(res, 400, "invalid_date");
      if ((to - from) / 86400_000 > REVENUE_MAX_DAYS) return fail(res, 400, "range_too_long");
      const csv = req.query.format === "csv";
      let reason = "";
      if (csv) {
        reason = reasonOf(req);
        if (reason.length < REASON_MIN) return fail(res, 400, "reason_required");
      }
      const include = [{ model: Subscription, include: [Plan], required: false }];
      const sold = await PaymentAttempt.findAll({
        where: { status: { [Op.in]: ["paid", "refunded"] }, createdAt: { [Op.gte]: from, [Op.lte]: to } },
        include,
      });
      const refunded = await PaymentAttempt.findAll({
        where: { refundedAmountEgp: { [Op.gt]: 0 }, refundedAt: { [Op.gte]: from, [Op.lte]: to } },
        include,
      });
      const key = (d) => d.toISOString().slice(0, group === "month" ? 7 : 10);
      const series = new Map();
      const slot = (k) => {
        if (!series.has(k)) series.set(k, { period: k, grossEgp: 0, refundedEgp: 0, netEgp: 0, count: 0, refundCount: 0 });
        return series.get(k);
      };
      const planKey = (p) => (p.Subscription?.Plan ? p.Subscription.Plan.code : p.RegistrationId ? "_event_tickets" : "_other");
      const byPlan = new Map();
      const planSlot = (p) => {
        const k = planKey(p);
        if (!byPlan.has(k)) {
          const pl = p.Subscription?.Plan;
          byPlan.set(k, { planCode: k, nameEn: pl?.nameEn || (k === "_event_tickets" ? "Event tickets" : "Other"), nameAr: pl?.nameAr || (k === "_event_tickets" ? "تذاكر الفعاليات" : "أخرى"), grossEgp: 0, refundedEgp: 0, netEgp: 0, count: 0, refundCount: 0 });
        }
        return byPlan.get(k);
      };
      const totals = { grossEgp: 0, refundedEgp: 0, netEgp: 0, count: 0, refundCount: 0 };
      for (const p of sold) {
        for (const t of [slot(key(p.createdAt)), planSlot(p), totals]) { t.grossEgp += p.amountEgp; t.count += 1; }
      }
      for (const p of refunded) {
        for (const t of [slot(key(p.refundedAt)), planSlot(p), totals]) { t.refundedEgp += p.refundedAmountEgp; t.refundCount += 1; }
      }
      for (const t of [...series.values(), ...byPlan.values(), totals]) t.netEgp = t.grossEgp - t.refundedEgp;
      const comped = await Subscription.count({ where: { provider: "comp", createdAt: { [Op.gte]: from, [Op.lte]: to } } });
      const out = {
        currency: "EGP",
        group,
        from: from.toISOString(),
        to: to.toISOString(),
        basis: "gross by payment createdAt (status paid or refunded); refunds by refundedAt",
        totals,
        series: [...series.values()].sort((a, b) => a.period.localeCompare(b.period)),
        byPlan: [...byPlan.values()].sort((a, b) => b.netEgp - a.netEgp || a.planCode.localeCompare(b.planCode)),
        compedSubscriptions: comped,
      };
      if (!csv) return res.json(out);
      await audit(
        req, "export_revenue", "export", "revenue",
        JSON.stringify({ rows: out.series.length + out.byPlan.length, reason, group, from: out.from, to: out.to, ip: req.ip, requestId: req.id }),
      );
      const header = ["section", "key", "grossEgp", "refundedEgp", "netEgp", "count", "refundCount"];
      const lines = [
        ...out.series.map((r) => [group, r.period, r.grossEgp, r.refundedEgp, r.netEgp, r.count, r.refundCount]),
        ...out.byPlan.map((r) => ["plan", r.planCode, r.grossEgp, r.refundedEgp, r.netEgp, r.count, r.refundCount]),
        ["total", "", totals.grossEgp, totals.refundedEgp, totals.netEgp, totals.count, totals.refundCount],
      ];
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="usam-revenue-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.set("Cache-Control", "no-store");
      res.send("\uFEFF" + toCsv(header, lines));
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAdminBillingRoutes };
