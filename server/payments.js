// -------------------------------------------------------------------------
// Payment routes (MPGS Hosted Checkout, Bank of Alexandria). Registered onto
// the existing app.
//
// Design:
//   - POST /subscriptions and the paid-event register route create a pending
//     PaymentAttempt (idempotent via Idempotency-Key) and hand back
//     checkoutUrl = /pay/<attemptId>, our own checkout page.
//   - POST /payments/checkout/:attemptId creates the MPGS Hosted Checkout
//     session for that attempt and returns { sessionId, merchant,
//     successIndicator, scriptUrl } to the browser. With payments disabled it
//     answers 202 payments_not_enabled (never a fake success).
//   - The browser return and the gateway notification are only TRIGGERS. Both
//     end in settleAttempt(), which RETRIEVES the order from the gateway and
//     decides from that answer (captured, exact amount, our currency, our
//     order id). Nothing in a request body or URL is trusted.
//   - Exactly one activation per order: the attempt row is locked and
//     re-read inside the activation transaction.
//   - Admin refunds (partial or full) get their own gateway transaction id;
//     the reconcile job re-checks pending attempts and unresolved refunds.
//
// Money is stored in whole EGP on our side; the gateway works in decimal
// strings, converted from integer piasters only inside server/mpgs.js.
// -------------------------------------------------------------------------
import mpgs from "./mpgs.js";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { enqueueEmail } from "./jobs.js";
import crypto from "node:crypto";
import { markCouponRedeemed } from "./coupons.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAID_OR_REFUNDED = ["paid", "refunded"];
// failureCode values that mean "the bank may hold money we did not apply":
// shown to admins as needing review and never cleaned up automatically.
export const REVIEW_CODES = [
  "captured_unapplied",
  "captured_late_no_seat",
  "amount_mismatch",
  "currency_mismatch",
  "order_id_mismatch",
  "refunded_at_gateway",
];

// In-process queue per payment: calls for the same attempt run one after the
// other, so a return, a notification and the reconcile job arriving together
// do not fight for the database (SQLite in dev/test) or repeat gateway calls.
// Across several app instances the row lock inside each transaction is what
// keeps "one activation per order" true.
const queues = new Map();
async function serialized(key, fn) {
  const prev = queues.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  try {
    return await run;
  } finally {
    if (queues.get(key) === tail) queues.delete(key);
  }
}

export function registerPaymentRoutes(app, deps) {
  const {
    sequelize,
    Op,
    User,
    Plan,
    Subscription,
    PaymentAttempt,
    PaymentRefund,
    WebhookEvent,
    Registration,
    Event,
    Coupon,
    CouponRedemption,
    AuditLog,
    auth,
    admin,
    fail,
    audit,
    notify,
    publicPlan,
  } = deps;

  // Audit for changes made without a signed-in user (gateway notification,
  // return page, reconcile job). Same shape as the shared audit helper:
  // before/after diff plus the caller's IP and request id. Never any secret.
  async function auditSystem(req, action, subjectType, subjectId, details) {
    try {
      await AuditLog.create({
        UserId: req?.user?.id ?? null,
        action,
        subjectType,
        subjectId: String(subjectId),
        details: JSON.stringify({ ...details, ip: req?.ip || "", requestId: req?.id || "" }),
      });
    } catch (e) {
      logger.error("payments.audit_failed", { action, error: String(e) });
    }
  }

  // A payment the bank holds money for but we could not apply (wrong amount,
  // no seat left, activation refused). Logged, audited and every admin gets an
  // in-app alert. Never throws.
  async function flagPayment(req, attempt, code, source, extra = {}) {
    logger.error("payments.needs_review", { attemptId: attempt.id, code, source });
    await auditSystem(req, "payment_needs_review", "payment_attempt", attempt.id, { code, source, ...extra });
    try {
      const staff = await User.findAll({ where: { role: { [Op.in]: ["admin", "super_admin"] } }, attributes: ["id"], limit: 50 });
      for (const s of staff)
        await notify(s.id, "payment_attention", `Payment ${attempt.id} needs review (${code}). Check the bank and refund if needed.`, "/admin/payments");
    } catch (e) {
      logger.warn("payments.flag_alert_failed", { error: String(e) });
    }
  }
  deps.flagPayment = flagPayment;

  // "Initialize" an attempt: stamp the gateway order id (= our payment id) and
  // return the URL of our checkout page. The gateway session itself is created
  // when that page calls POST /payments/checkout/:attemptId, so a retry never
  // leaves unused sessions behind. Safe to call repeatedly.
  async function initCheckoutForAttempt(attempt) {
    await attempt.update({
      merchantOrderId: attempt.id,
      providerOrderId: attempt.id,
      status: "pending",
      provider: "mpgs",
    });
    return { orderId: attempt.id, checkoutUrl: `/pay/${attempt.id}` };
  }
  // Exposed to server/index.js (POST /subscriptions) via the shared deps bag.
  deps.initCheckoutForAttempt = initCheckoutForAttempt;

  // Billing history for the signed-in member.
  app.get("/api/v1/payments/mine", auth, async (req, res, next) => {
    try {
      const rows = await PaymentAttempt.findAll({
        where: { UserId: req.user.id },
        include: [
          { model: Subscription, include: [Plan] },
          { model: Registration, include: [{ model: Event, attributes: ["id", "title", "startsAt"] }] },
          { model: CouponRedemption, include: [{ model: Coupon, attributes: ["code"] }], required: false },
        ],
        order: [["createdAt", "DESC"]],
        limit: 50,
      });
      res.json({
        items: rows.map((p) => ({
          coupon: p.CouponRedemption
            ? {
                code: p.CouponRedemption.Coupon?.code,
                originalEgp: p.CouponRedemption.originalEgp,
                discountEgp: p.CouponRedemption.discountEgp,
              }
            : null,
          event: p.Registration?.Event
            ? { id: p.Registration.Event.id, title: p.Registration.Event.title, startsAt: p.Registration.Event.startsAt }
            : null,
          id: p.id,
          provider: p.provider,
          amountEgp: p.amountEgp,
          currency: p.currency,
          status: p.status,
          refundedAmountEgp: p.refundedAmountEgp,
          createdAt: p.createdAt,
          plan: p.Subscription?.Plan
            ? { code: p.Subscription.Plan.code, nameAr: p.Subscription.Plan.nameAr, nameEn: p.Subscription.Plan.nameEn }
            : null,
          billingCycle: p.Subscription?.billingCycle || null,
        })),
      });
    } catch (e) {
      next(e);
    }
  });

  // Admin: paginated payment ledger with optional status filter.
  app.get("/api/v1/admin/payments", auth, admin, async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 25));
      // Allow-listed against the real ENUM values (see the matching note in
      // account.js's /admin/outbox - same class of bug, same fix).
      const status = ["created", "pending", "paid", "failed", "refunded", "canceled"].includes(req.query.status)
        ? req.query.status
        : null;
      const where = status ? { status } : {};
      // ?flagged=1: only payments the bank may hold money for that we did not apply.
      if (req.query.flagged === "1") {
        where.failureCode = { [Op.in]: REVIEW_CODES };
        where.status = { [Op.ne]: "refunded" };
      }
      const { rows, count } = await PaymentAttempt.findAndCountAll({
        where,
        include: [
          { model: User, attributes: ["id", "name", "email"] },
          { model: Subscription, include: [Plan] },
          { model: Registration, include: [{ model: Event, attributes: ["id", "title"] }] },
        ],
        order: [["createdAt", "DESC"]],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      // Refund history per payment (gateway refunds: one row each, any status).
      const refundRows = rows.length
        ? await PaymentRefund.findAll({
            where: { PaymentAttemptId: { [Op.in]: rows.map((r) => r.id) } },
            order: [["createdAt", "ASC"]],
          })
        : [];
      const refundsOf = (id) =>
        refundRows
          .filter((r) => r.PaymentAttemptId === id)
          .map((r) => ({
            id: r.id,
            transactionId: r.transactionId,
            amountEgp: Math.round(r.amountMinor / 100),
            amountMinor: r.amountMinor,
            currency: r.currency,
            status: r.status,
            failureCode: r.failureCode || null,
            reason: r.reason || "",
            createdAt: r.createdAt,
          }));
      res.json({
        items: rows.map((p) => ({
          id: p.id,
          provider: p.provider,
          refunds: refundsOf(p.id),
          amountEgp: p.amountEgp,
          status: p.status,
          failureCode: p.failureCode,
          needsReview: REVIEW_CODES.includes(p.failureCode) && p.status !== "refunded",
          refundedAmountEgp: p.refundedAmountEgp,
          providerTransactionId: p.providerTransactionId,
          merchantOrderId: p.merchantOrderId,
          createdAt: p.createdAt,
          user: p.User,
          plan: p.Subscription?.Plan ? publicPlan(p.Subscription.Plan) : null,
          event: p.Registration?.Event ? { id: p.Registration.Event.id, title: p.Registration.Event.title } : null,
        })),
        page,
        pageSize,
        total: count,
        totalPages: Math.ceil(count / pageSize),
      });
    } catch (e) {
      next(e);
    }
  });

  // Provider state for the frontend. Nothing secret.
  app.get("/api/v1/payments/config", (req, res) => {
    res.json({
      provider: "mpgs",
      enabled: !!config.mpgs.enabled,
      configured: mpgs.isConfigured(),
      currency: config.mpgs.currency,
    });
  });

  // ---- settle: the one place that turns a gateway answer into state -------
  // Retrieves the order from the gateway and applies the verdict. Called by
  // the return page, the notification, the reconcile job and the admin
  // reconcile button. Idempotent: repeated calls never activate twice.
  // Throws only when the gateway cannot be reached (callers decide).
  function settleAttempt(attemptId, opts = {}) {
    return serialized(String(attemptId), () => settleNow(attemptId, opts));
  }
  async function settleNow(attemptId, { source, req } = {}) {
    const attempt = await PaymentAttempt.findByPk(attemptId, {
      include: [Subscription, { model: Registration, include: [Event] }],
    });
    if (!attempt) return { found: false };
    if (attempt.provider !== "mpgs") return { found: true, status: attempt.status, state: "ignored", changed: false };
    if (PAID_OR_REFUNDED.includes(attempt.status))
      return attempt.failureCode === "captured_late_no_seat"
        ? { found: true, status: attempt.status, state: "mismatch", reason: attempt.failureCode, changed: false }
        : { found: true, status: attempt.status, state: "paid", changed: false };

    const order = await mpgs.retrieveOrder(attempt.id);
    const verdict = mpgs.assessOrder(order, {
      orderId: attempt.id,
      amountMinor: attempt.amountEgp * 100,
      currency: config.mpgs.currency,
    });
    const before = attempt.status;
    let changed = false;

    if (verdict.state === "paid") {
      changed = await activateFromPayment(deps, attempt, {
        id: verdict.transactionId,
        raw: mpgs.summarizeOrder(order),
      });
    } else if (verdict.state === "failed") {
      if (attempt.status !== "failed") {
        await attempt.update({ status: "failed", failureCode: verdict.reason, rawResult: mpgs.summarizeOrder(order) });
        changed = true;
      }
    } else if (verdict.state === "mismatch") {
      if (attempt.failureCode !== verdict.reason) {
        logger.error("payments.order_mismatch", { attemptId: attempt.id, reason: verdict.reason });
        await attempt.update({ failureCode: verdict.reason, rawResult: mpgs.summarizeOrder(order) });
        changed = true;
        await flagPayment(req, attempt, verdict.reason, source || "unknown");
      }
    }

    await attempt.reload();
    // Captured at the bank but nothing was applied (and the attempt is not
    // paid): keep the status, flag it. Never cancel it.
    if (verdict.state === "paid" && !changed && !PAID_OR_REFUNDED.includes(attempt.status)) {
      if (attempt.failureCode !== "captured_unapplied") {
        await attempt.update({ failureCode: "captured_unapplied", rawResult: mpgs.summarizeOrder(order) });
        await flagPayment(req, attempt, "captured_unapplied", source || "unknown", { transactionId: verdict.transactionId || null });
      }
    }
    if (changed || attempt.status !== before)
      await auditSystem(req, `payment_${verdict.state}`, "payment_attempt", attempt.id, {
        source: source || "unknown",
        reason: verdict.reason,
        transactionId: verdict.transactionId || null,
        diff: { status: { from: before, to: attempt.status } },
      });

    if (changed && verdict.state === "paid") await notifyPaid(attempt);
    if (changed && verdict.state === "failed") await notifyFailed(attempt);
    if (verdict.state === "paid" && attempt.failureCode === "captured_late_no_seat")
      return { found: true, status: attempt.status, state: "mismatch", reason: attempt.failureCode, changed: false };
    return { found: true, status: attempt.status, state: verdict.state, reason: verdict.reason, changed };
  }
  deps.settleAttempt = settleAttempt;

  async function notifyPaid(attempt) {
    // Event tickets notify inside confirmTicketFromPayment.
    if (!attempt.SubscriptionId) return;
    try {
      const user = await User.findByPk(attempt.UserId);
      const sub = await Subscription.findByPk(attempt.SubscriptionId, { include: [Plan] });
      if (user)
        await enqueueEmail(user.email, "subscriptionActive", {
          name: user.name,
          planName: sub?.Plan?.nameEn || "membership",
          endsAt: sub?.endsAt,
        });
      if (user) await notify(user.id, "subscription_active", "Your USAM membership is active", "/billing");
    } catch (notifyErr) {
      logger.warn("payments.notify_failed", { error: String(notifyErr) });
    }
  }

  async function notifyFailed(attempt) {
    try {
      const user = await User.findByPk(attempt.UserId);
      const sub = attempt.SubscriptionId
        ? await Subscription.findByPk(attempt.SubscriptionId, { include: [Plan] })
        : null;
      const ev = attempt.Registration?.Event;
      if (user)
        await enqueueEmail(user.email, "paymentFailed", {
          name: user.name,
          planName: ev ? `ticket: ${ev.title}` : sub?.Plan?.nameEn || "membership",
        });
    } catch (e) {
      logger.warn("payments.failed_notice_failed", { error: String(e) });
    }
  }

  // Create the Hosted Checkout session for an existing pending attempt.
  app.post("/api/v1/payments/checkout/:attemptId", auth, async (req, res) => {
    try {
      if (!UUID_RE.test(String(req.params.attemptId))) return fail(res, 404, "payment_attempt_not_found");
      const attempt = await PaymentAttempt.findOne({
        where: { id: req.params.attemptId, UserId: req.user.id },
        include: [
          { model: Subscription, include: [Plan] },
          { model: Registration, include: [Event] },
        ],
      });
      if (!attempt) return fail(res, 404, "payment_attempt_not_found");
      if (!["created", "pending"].includes(attempt.status)) return fail(res, 409, "payment_not_pending");
      if (
        attempt.RegistrationId &&
        (attempt.Registration?.status !== "pending_payment" || !(attempt.Registration.paymentExpiresAt > new Date()))
      )
        return fail(res, 409, "seat_hold_expired");

      if (!mpgs.isConfigured()) {
        // Honest response: we do not fake a checkout.
        return res.status(202).json({
          configured: false,
          status: attempt.status,
          message: "payments_not_enabled",
        });
      }

      const description = attempt.Registration?.Event
        ? `ticket: ${attempt.Registration.Event.title}`
        : attempt.Subscription?.Plan?.code || "membership";
      const base = config.appOrigin.replace(/\/+$/, "");
      const session = await mpgs.createCheckoutSession({
        orderId: attempt.id,
        amountMinor: attempt.amountEgp * 100,
        description,
        returnUrl: `${base}/pay/return?attempt=${attempt.id}`,
        cancelUrl: `${base}/pay/return?attempt=${attempt.id}&cancelled=1`,
      });
      await attempt.update({
        provider: "mpgs",
        merchantOrderId: attempt.id,
        providerOrderId: attempt.id,
        providerSessionId: session.sessionId,
        status: "pending",
      });
      await auditSystem(req, "init_checkout", "payment_attempt", attempt.id, {
        diff: { status: { from: attempt.status, to: "pending" } },
        sessionId: session.sessionId,
      });
      res.json({
        configured: true,
        sessionId: session.sessionId,
        merchant: session.merchant,
        successIndicator: session.successIndicator,
        orderId: attempt.id,
        scriptUrl: mpgs.checkoutScriptUrl(),
        amountEgp: attempt.amountEgp,
        currency: config.mpgs.currency,
      });
    } catch (e) {
      logger.error("payments.checkout_failed", { error: String(e?.message || e), status: e?.mpgsStatus });
      return fail(res, 502, "payment_initialization_failed");
    }
  });

  // The member comes back from the gateway. The URL and the body say nothing
  // we trust: the server retrieves the order and answers with OUR state.
  app.post("/api/v1/payments/mpgs/return/:attemptId", auth, async (req, res, next) => {
    try {
      if (!UUID_RE.test(String(req.params.attemptId))) return fail(res, 404, "payment_attempt_not_found");
      const own = await PaymentAttempt.findOne({
        where: { id: req.params.attemptId, UserId: req.user.id },
        include: [{ model: Registration, attributes: ["id", "EventId"] }],
      });
      if (!own) return fail(res, 404, "payment_attempt_not_found");
      const summary = (status, state) => ({
        status,
        state,
        amountEgp: own.amountEgp,
        kind: own.RegistrationId ? "event" : "subscription",
        eventId: own.Registration?.EventId || null,
      });
      if (!mpgs.isConfigured()) return res.status(202).json({ configured: false, message: "payments_not_enabled", ...summary(own.status, "pending") });
      let out;
      try {
        out = await settleAttempt(own.id, { source: "return", req });
      } catch (err) {
        logger.warn("payments.return_retrieve_failed", { attemptId: own.id, error: String(err?.message || err) });
        return res.status(202).json(summary(own.status, "pending"));
      }
      res.json(summary(out.status, out.state));
    } catch (e) {
      next(e);
    }
  });

  // Gateway notification (server to server). Authenticity: the shared secret
  // header. Even then the body is only a hint: the order is RETRIEVED from the
  // gateway before anything changes.
  app.post("/api/v1/payments/mpgs/notify", async (req, res, next) => {
    try {
      if (!mpgs.verifyNotificationSecret(req.get("x-notification-secret"))) {
        logger.warn("payments.notify_bad_secret", {});
        return fail(res, 401, "invalid_signature");
      }
      if (!mpgs.isConfigured()) return fail(res, 503, "payments_not_enabled");
      const orderId = String(req.body?.order?.id ?? "");
      if (!UUID_RE.test(orderId)) return fail(res, 400, "missing_order_id");
      const body = JSON.stringify(req.body || {});
      const eventId = (
        req.get("x-notification-id") ||
        `h-${crypto.createHash("sha256").update(body).digest("hex").slice(0, 40)}`
      ).slice(0, 120);
      const done = await serialized(`notify:${orderId}`, async () => {
        const [event, created] = await WebhookEvent.findOrCreate({
          where: { provider: "mpgs", eventId },
          defaults: { type: String(req.body?.order?.status || "notification").slice(0, 60), payload: body.slice(0, 60000), status: "received" },
        });
        if (!created && event.status === "processed") return { json: { ok: true, deduped: true } };
        let out;
        try {
          out = await settleAttempt(orderId, { source: "notification", req });
        } catch (err) {
          await event.update({ status: "error", error: String(err?.message || err).slice(0, 500) });
          logger.error("payments.notify_retrieve_failed", { orderId, error: String(err?.message || err) });
          return { status: 502, error: "gateway_unreachable" }; // the gateway retries
        }
        if (!out.found) {
          await event.update({ status: "ignored", error: "no_matching_attempt" });
          return { json: { ok: true, matched: false } };
        }
        // Only a settled payment is "processed" (and so deduped on replay). A
        // pending, failed or mismatched order stays open: the same notification
        // text may legitimately arrive again after the order changes.
        await event.update(out.state === "paid" ? { status: "processed" } : { status: "ignored", error: out.state });
        return { json: { ok: true, state: out.state } };
      });
      if (done.error) return fail(res, done.status, done.error);
      res.json(done.json);
    } catch (e) {
      logger.error("payments.notify_error", { error: String(e) });
      next(e);
    }
  });

  // Admin: request a refund of a paid attempt (full or partial). Two-person
  // rule: this only files a request with a required reason; a different admin
  // approves it in /admin/approvals (server/approvals.js).
  app.post("/api/v1/admin/payments/:id/refund", auth, admin, async (req, res, next) => {
    try {
      const attempt = await PaymentAttempt.findByPk(req.params.id, { include: [Subscription] });
      if (!attempt) return fail(res, 404, "not_found");
      if (attempt.status !== "paid") return fail(res, 409, "attempt_not_refundable");
      const remaining = attempt.amountEgp - attempt.refundedAmountEgp;
      const amount = req.body?.amountEgp === undefined ? remaining : Number(req.body.amountEgp);
      if (!Number.isInteger(amount) || amount <= 0 || amount > remaining)
        return fail(res, 400, "invalid_refund_amount");
      await deps.requestApproval(req, res, {
        action: "refund_payment",
        targetType: "payment_attempt",
        targetId: attempt.id,
        payload: { amountEgp: amount, paidEgp: attempt.amountEgp, memberId: attempt.UserId },
      });
    } catch (e) {
      next(e);
    }
  });

  // Local bookkeeping for a refund that is confirmed (by the gateway, or by
  // an admin for a payment taken outside this system). Idempotent per refund
  // row: a row already marked succeeded is never applied twice.
  async function applyRefund(attemptId, amount, refundRow) {
    let result = null;
    await sequelize.transaction(async (t) => {
      const a = await PaymentAttempt.findByPk(attemptId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!a) return;
      if (refundRow) {
        const r = await PaymentRefund.findByPk(refundRow.id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!r || r.status === "succeeded") return;
        await r.update({ status: "succeeded", failureCode: null }, { transaction: t });
      }
      const ids = JSON.parse(a.refundTransactionIds || "[]");
      if (refundRow) ids.push(refundRow.transactionId);
      const refundedTotal = a.refundedAmountEgp + amount;
      const fullyRefunded = refundedTotal >= a.amountEgp;
      const from = { status: a.status, refundedAmountEgp: a.refundedAmountEgp };
      await a.update(
        {
          refundedAmountEgp: refundedTotal,
          status: fullyRefunded ? "refunded" : "paid",
          refundedAt: new Date(),
          refundTransactionIds: JSON.stringify(ids),
        },
        { transaction: t },
      );
      // Only a FULL refund revokes membership; a partial refund (e.g. a
      // goodwill credit) leaves the subscription active.
      if (fullyRefunded && a.SubscriptionId)
        await Subscription.update(
          { status: "canceled", canceledAt: new Date() },
          { where: { id: a.SubscriptionId }, transaction: t },
        );
      // A fully refunded event ticket releases the seat.
      if (fullyRefunded && a.RegistrationId)
        await Registration.update({ status: "cancelled" }, { where: { id: a.RegistrationId }, transaction: t });
      result = { refundedTotal, from, to: { status: fullyRefunded ? "refunded" : "paid", refundedAmountEgp: refundedTotal }, userId: a.UserId };
    });
    return result;
  }

  async function afterRefund(req, attempt, amount, applied, extra) {
    if (!applied) return;
    try {
      const member = await User.findByPk(applied.userId);
      if (member) await enqueueEmail(member.email, "refundIssued", { name: member.name, amountEgp: amount });
    } catch (mailErr) {
      logger.warn("payments.refund_email_failed", { error: String(mailErr) });
    }
    const details = {
      amountEgp: amount,
      diff: {
        status: { from: applied.from.status, to: applied.to.status },
        refundedAmountEgp: { from: applied.from.refundedAmountEgp, to: applied.to.refundedAmountEgp },
      },
      ...extra,
    };
    if (req?.user) await audit(req, "refund_payment", "payment_attempt", attempt.id, details);
    else await auditSystem(req, "refund_payment", "payment_attempt", attempt.id, details);
  }

  // Refund `amount` whole EGP of a paid attempt: the gateway first (a new
  // transaction id per refund), then local bookkeeping in one transaction, then
  // the member email + audit. Shared by the admin refund approval and event
  // cancellation. opts.reason is stored with the refund row.
  function issueRefund(attempt, amount, req, opts = {}) {
    return serialized(String(attempt.id), () => issueRefundNow(attempt, amount, req, opts));
  }
  async function issueRefundNow(attempt, amount, req, opts = {}) {
    if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: "invalid_refund_amount" };
    const reason = String(opts.reason || "refund").slice(0, 500);
    // A payment with no gateway transaction was never charged through MPGS
    // (comped, manual, legacy): local bookkeeping only, as before.
    const viaGateway = attempt.provider === "mpgs" && !!attempt.providerTransactionId;
    if (viaGateway && !mpgs.isConfigured()) return { ok: false, error: "payments_not_enabled" };
    // A payment taken by the previous provider cannot be refunded from here.
    // Nothing is booked and no "refund issued" email goes out, unless the
    // approver confirmed the money was already returned outside the system.
    if (attempt.provider !== "mpgs" && !opts.refundedOutsideSystem)
      return { ok: false, error: "legacy_provider_attempt", manualRefundNeeded: true };

    if (!viaGateway) {
      const fresh = await PaymentAttempt.findByPk(attempt.id);
      if (!fresh || fresh.status !== "paid") return { ok: false, error: "attempt_not_refundable" };
      if (amount > fresh.amountEgp - fresh.refundedAmountEgp) return { ok: false, error: "invalid_refund_amount" };
      const applied = await applyRefund(attempt.id, amount, null);
      await afterRefund(req, attempt, amount, applied, {
        providerConfirmed: false,
        reason,
        ...(attempt.provider !== "mpgs" ? { refundedOutsideSystem: true, provider: attempt.provider } : {}),
      });
      return { ok: true, refundedAmountEgp: applied?.refundedTotal ?? attempt.refundedAmountEgp, providerConfirmed: false };
    }

    // 1) Reserve the refund (cap = paid minus every refund already recorded or
    //    still in flight) and fix its gateway transaction id.
    let row;
    try {
      row = await sequelize.transaction(async (t) => {
        const a = await PaymentAttempt.findByPk(attempt.id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!a || a.status !== "paid") throw Object.assign(new Error("attempt_not_refundable"), { refundError: true });
        const rows = await PaymentRefund.findAll({
          where: { PaymentAttemptId: a.id, status: { [Op.in]: ["pending", "unknown", "succeeded"] } },
          transaction: t,
        });
        // Also count amounts booked locally without a refund row.
        const used = Math.max(
          rows.reduce((s, r) => s + r.amountMinor, 0),
          (a.refundedAmountEgp || 0) * 100,
        );
        if (amount * 100 > a.amountEgp * 100 - used)
          throw Object.assign(new Error("invalid_refund_amount"), { refundError: true });
        return PaymentRefund.create(
          {
            PaymentAttemptId: a.id,
            transactionId: `rf-${crypto.randomUUID()}`,
            amountMinor: amount * 100,
            currency: config.mpgs.currency,
            reason,
            status: "pending",
            requestedById: req?.user?.id || null,
          },
          { transaction: t },
        );
      });
    } catch (e) {
      if (e.refundError) return { ok: false, error: e.message };
      throw e;
    }

    // 2) The gateway call. Never retried here: a repeat must reuse
    //    row.transactionId (the reconcile job does that by looking it up).
    let answer;
    try {
      answer = await mpgs.refund({ orderId: attempt.id, transactionId: row.transactionId, amountMinor: row.amountMinor });
    } catch (err) {
      logger.error("payments.refund_failed", { attemptId: attempt.id, status: err?.mpgsStatus, cause: err?.mpgsCause });
      if (!err.ambiguous) {
        await row.update({ status: "failed", failureCode: String(err.mpgsCause || err.message).slice(0, 100) });
        await auditSystem(req, "refund_rejected", "payment_attempt", attempt.id, { transactionId: row.transactionId, amountEgp: amount, reason, cause: err.mpgsCause || err.message });
        return { ok: false, error: "provider_refund_rejected" };
      }
      // Timeout / network / 5xx: the refund may have gone through.
      await row.update({ status: "unknown", failureCode: String(err.message).slice(0, 100) });
      await auditSystem(req, "refund_unknown", "payment_attempt", attempt.id, { transactionId: row.transactionId, amountEgp: amount, reason });
      return { ok: false, error: "provider_unknown", ambiguous: true };
    }
    if (answer?.result === "FAILURE" || (answer?.result && answer.result !== "SUCCESS" && answer.result !== "PENDING")) {
      await row.update({ status: "failed", failureCode: String(answer?.response?.gatewayCode || answer.result).slice(0, 100) });
      await auditSystem(req, "refund_rejected", "payment_attempt", attempt.id, { transactionId: row.transactionId, amountEgp: amount, reason, gatewayCode: answer?.response?.gatewayCode || null });
      return { ok: false, error: "provider_refund_rejected" };
    }
    const echoed = answer?.transaction?.amount === undefined ? row.amountMinor : mpgs.decimalToMinor(answer.transaction.amount);
    if (answer?.result !== "SUCCESS" || echoed !== row.amountMinor) {
      // Pending, or the gateway echoed a different amount: a person must look.
      await row.update({ status: "unknown", failureCode: "unconfirmed" });
      await auditSystem(req, "refund_unknown", "payment_attempt", attempt.id, { transactionId: row.transactionId, amountEgp: amount, reason, result: answer?.result || null });
      return { ok: false, error: "provider_unknown", ambiguous: true };
    }

    // 3) Money moved. Book it.
    const applied = await applyRefund(attempt.id, amount, row);
    await afterRefund(req, attempt, amount, applied, { providerConfirmed: true, transactionId: row.transactionId, reason });
    return {
      ok: true,
      refundedAmountEgp: applied?.refundedTotal ?? attempt.refundedAmountEgp + amount,
      providerConfirmed: true,
      refundTransactionId: row.transactionId,
    };
  }
  deps.issueRefund = issueRefund;

  // Settle a refund whose gateway answer was lost: ask the gateway about THAT
  // transaction id. Used by the reconcile job. Idempotent.
  function resolveRefund(row) {
    return serialized(String(row.PaymentAttemptId), () => resolveRefundNow(row));
  }
  async function resolveRefundNow(row) {
    await row.reload();
    if (!["pending", "unknown"].includes(row.status)) return row.status;
    const tx = await mpgs.retrieveTransaction(row.PaymentAttemptId, row.transactionId);
    const ageMin = (Date.now() - new Date(row.createdAt).getTime()) / 60_000;
    if (!tx) {
      // The gateway never saw it. Give an in-flight call time, then close it.
      if (ageMin > 30) {
        await row.update({ status: "failed", failureCode: "not_found_at_gateway" });
        await auditSystem(null, "refund_rejected", "payment_attempt", row.PaymentAttemptId, { transactionId: row.transactionId, source: "reconcile", reason: "not_found_at_gateway" });
        return "failed";
      }
      return "pending";
    }
    const amountOk = tx.transaction?.amount === undefined || mpgs.decimalToMinor(tx.transaction.amount) === row.amountMinor;
    if (tx.result === "SUCCESS" && amountOk) {
      const applied = await applyRefund(row.PaymentAttemptId, row.amountMinor / 100, row);
      await afterRefund(null, { id: row.PaymentAttemptId }, row.amountMinor / 100, applied, { providerConfirmed: true, transactionId: row.transactionId, source: "reconcile" });
      return "succeeded";
    }
    if (tx.result === "FAILURE") {
      await row.update({ status: "failed", failureCode: String(tx.response?.gatewayCode || "declined").slice(0, 100) });
      await auditSystem(null, "refund_rejected", "payment_attempt", row.PaymentAttemptId, { transactionId: row.transactionId, source: "reconcile" });
      return "failed";
    }
    return "pending";
  }
  deps.resolveRefund = resolveRefund;

  // Admin: re-check one attempt with the gateway (covers a notification that
  // never arrived). Safe to repeat.
  app.post("/api/v1/admin/payments/:id/reconcile", auth, admin, async (req, res, next) => {
    try {
      const attempt = await PaymentAttempt.findByPk(req.params.id);
      if (!attempt) return fail(res, 404, "not_found");
      if (!mpgs.isConfigured()) return res.status(202).json({ configured: false });
      if (attempt.provider !== "mpgs") return fail(res, 409, "legacy_provider_attempt");
      let out;
      try {
        out = await settleAttempt(attempt.id, { source: "admin_reconcile", req });
      } catch (err) {
        logger.error("payments.reconcile_failed", { attemptId: attempt.id, error: String(err?.message || err) });
        return fail(res, 502, "gateway_unreachable");
      }
      await audit(req, "reconcile_payment", "payment_attempt", attempt.id, { diff: { status: { from: attempt.status, to: out.status } }, state: out.state });
      if (out.state === "mismatch") return fail(res, 409, out.reason || "amount_mismatch");
      res.json({ ok: true, found: out.state !== "pending" || out.reason !== "order_not_found", state: out.state, localStatus: out.status });
    } catch (e) {
      next(e);
    }
  });
}

// Activate the subscription linked to a paid attempt. Idempotent and safe
// under concurrency: the attempt row is locked and re-read inside the
// transaction, so two callers can never both activate. Returns true only for
// the call that did the activation.
async function activateFromPayment(deps, attempt, txn) {
  const { sequelize, Subscription, PaymentAttempt, Op } = deps;
  if (attempt.RegistrationId) return !!(await confirmTicketFromPayment(deps, attempt, txn));
  // Never resurrect a refunded payment.
  if (PAID_OR_REFUNDED.includes(attempt.status)) return false;
  const sub = await Subscription.findByPk(attempt.SubscriptionId);
  if (!sub) return false;
  const endsAt = new Date();
  endsAt.setMonth(endsAt.getMonth() + (sub.billingCycle === "yearly" ? 12 : 1));
  let activated = false;
  await sequelize.transaction(async (t) => {
    const fresh = await PaymentAttempt.findByPk(attempt.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!fresh || PAID_OR_REFUNDED.includes(fresh.status)) return;
    // Cancel any other active subscription for this user.
    await Subscription.update(
      { status: "canceled", canceledAt: new Date() },
      {
        where: {
          UserId: sub.UserId,
          status: "active",
          id: { [Op.ne]: sub.id },
        },
        transaction: t,
      },
    );
    await sub.update(
      { status: "active", startsAt: new Date(), endsAt, provider: "mpgs" },
      { transaction: t },
    );
    await fresh.update(
      {
        status: "paid",
        failureCode: null,
        providerTransactionId: String(txn.id || "").slice(0, 64),
        rawResult: txn.raw || "{}",
      },
      { transaction: t },
    );
    await markCouponRedeemed(deps, attempt.id, t);
    activated = true;
  });
  return activated;
}

// Confirm a paid event seat: registration -> registered with a ticket code,
// attempt -> paid. Idempotent. A payment that lands after the seat hold
// expired is still honoured (the member paid), and logged for the organiser.
// Returns the registration on a fresh confirmation, else null.
async function confirmTicketFromPayment(deps, attempt, txn) {
  const { sequelize, PaymentAttempt, Registration, Event, User, notify, Op } = deps;
  if (PAID_OR_REFUNDED.includes(attempt.status)) return null;
  let confirmed = null;
  let lateNoSeat = false;
  await sequelize.transaction(async (t) => {
    const fresh = await PaymentAttempt.findByPk(attempt.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!fresh || PAID_OR_REFUNDED.includes(fresh.status)) return;
    const reg = await Registration.findByPk(attempt.RegistrationId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!reg) return;
    if (reg.status !== "pending_payment" && reg.status !== "registered") {
      // The hold was released. Honour the payment only when a seat is still
      // free and the event still runs; otherwise keep the money as a flagged,
      // refundable payment (status paid, no ticket) and tell the admins.
      const ev = await Event.findByPk(reg.EventId, { transaction: t });
      const taken = await Registration.count({
        where: {
          EventId: reg.EventId,
          id: { [Op.ne]: reg.id },
          [Op.or]: [{ status: "registered" }, { status: "pending_payment", paymentExpiresAt: { [Op.gt]: new Date() } }],
        },
        transaction: t,
      });
      if (!ev || ev.status === "cancelled" || taken >= ev.capacity) {
        await fresh.update(
          {
            status: "paid",
            failureCode: "captured_late_no_seat",
            providerTransactionId: String(txn.id || "").slice(0, 64),
            rawResult: txn.raw || "{}",
          },
          { transaction: t },
        );
        lateNoSeat = true;
        return;
      }
      logger.warn("events.late_payment_honoured", { registrationId: reg.id, was: reg.status });
    }
    const ticketCode = reg.ticketCode || crypto.randomBytes(10).toString("hex").toUpperCase();
    await reg.update(
      { status: "registered", ticketCode, paymentExpiresAt: null },
      { transaction: t },
    );
    await fresh.update(
      {
        status: "paid",
        failureCode: null,
        providerTransactionId: String(txn.id || "").slice(0, 64),
        rawResult: txn.raw || "{}",
      },
      { transaction: t },
    );
    await markCouponRedeemed(deps, attempt.id, t);
    confirmed = reg;
  });
  if (lateNoSeat && deps.flagPayment) await deps.flagPayment(null, attempt, "captured_late_no_seat", "late_capture", { registrationId: attempt.RegistrationId });
  if (confirmed) {
    try {
      const [user, event] = await Promise.all([
        User.findByPk(confirmed.UserId),
        Event.findByPk(confirmed.EventId),
      ]);
      if (user && event) {
        await enqueueEmail(user.email, "eventTicket", {
          name: user.name,
          eventTitle: event.title,
          startsAt: event.startsAt,
          eventId: event.id,
          ticketCode: confirmed.ticketCode,
        });
        await notify(user.id, "event_ticket", `Your ticket for ${event.title} is confirmed`, `/events/${event.id}`);
      }
    } catch (err) {
      logger.warn("events.ticket_notify_failed", { error: String(err) });
    }
  }
  return confirmed;
}

// -------------------------------------------------------------------------
// Scheduled maintenance (called by the in-process scheduler in jobs.js):
//   1. RECONCILE (only when payments are enabled): re-retrieve the gateway
//      order of every attempt pending longer than MPGS_RECONCILE_AFTER_MIN
//      and fix its status (activate / failed / expired), then resolve refunds
//      whose gateway answer was lost. Bounded per run, idempotent.
//   2. Expire abandoned pending_payment subscriptions after 24h.
//   3. Expire active paid subscriptions whose term has ended (+ email).
//   4. Send one renewal reminder per term, 7 days before the end.
// -------------------------------------------------------------------------
export async function runPaymentMaintenance(d) {
  const { sequelize, Op, User, Plan, Subscription, PaymentAttempt, PaymentRefund, Registration, notify } = d;
  const stats = { reconciled: 0, reconcileFailed: 0, reconcileExpired: 0, refundsResolved: 0, expiredPending: 0, expiredActive: 0, reminders: 0 };
  const now = new Date();

  if (mpgs.isConfigured() && d.settleAttempt) {
    const pending = await PaymentAttempt.findAll({
      where: {
        provider: "mpgs",
        status: { [Op.in]: ["created", "pending"] },
        createdAt: { [Op.lt]: new Date(Date.now() - config.mpgs.reconcileAfterMin * 60_000) },
        // Already flagged for an admin: do not re-check them every run.
        [Op.or]: [{ failureCode: null }, { failureCode: { [Op.notIn]: REVIEW_CODES } }],
      },
      order: [["createdAt", "ASC"]],
      limit: 20,
    });
    for (const attempt of pending) {
      try {
        const out = await d.settleAttempt(attempt.id, { source: "reconcile_job" });
        if (out.changed && out.state === "paid") stats.reconciled++;
        else if (out.changed && out.state === "failed") stats.reconcileFailed++;
        else if (out.state === "mismatch" || (out.state === "paid" && !out.changed)) {
          // The bank may hold money for this order. Never cancel it: settleAttempt
          // already flagged it for the admins (failureCode, audit row, alert).
          stats.reconcileFlagged = (stats.reconcileFlagged || 0) + 1;
        } else if (
          out.state === "pending" &&
          ["created", "pending"].includes(out.status) &&
          Date.now() - new Date(attempt.createdAt).getTime() > 24 * 3600_000
        ) {
          // Not captured after a day: the checkout expired.
          await PaymentAttempt.update({ status: "canceled" }, { where: { id: attempt.id, status: { [Op.in]: ["created", "pending"] } } });
          stats.reconcileExpired++;
        }
      } catch (err) {
        logger.warn("payments.maintenance_reconcile_failed", { attemptId: attempt.id, error: String(err?.message || err) });
      }
    }
    if (PaymentRefund && d.resolveRefund) {
      const open = await PaymentRefund.findAll({
        where: { status: { [Op.in]: ["pending", "unknown"] }, createdAt: { [Op.lt]: new Date(Date.now() - 5 * 60_000) } },
        order: [["createdAt", "ASC"]],
        limit: 20,
      });
      for (const row of open) {
        try {
          const r = await d.resolveRefund(row);
          if (r === "succeeded" || r === "failed") stats.refundsResolved++;
        } catch (err) {
          logger.warn("payments.maintenance_refund_failed", { refundId: row.id, error: String(err?.message || err) });
        }
      }
    }
  }

  // Release paid-event seat holds whose checkout window has passed.
  stats.releasedHolds = 0;
  if (Registration) {
    const holds = await Registration.findAll({
      where: { status: "pending_payment", paymentExpiresAt: { [Op.lt]: now } },
      attributes: ["id"],
      limit: 500,
    });
    if (holds.length) {
      const ids = holds.map((r) => r.id);
      await Registration.update({ status: "cancelled" }, { where: { id: { [Op.in]: ids }, status: "pending_payment" } });
      await PaymentAttempt.update(
        { status: "canceled" },
        {
          where: {
            RegistrationId: { [Op.in]: ids },
            status: { [Op.in]: ["created", "pending"] },
            // A flagged payment (bank may hold money) is never auto-cancelled.
            [Op.or]: [{ failureCode: null }, { failureCode: { [Op.notIn]: REVIEW_CODES } }],
          },
        },
      );
      stats.releasedHolds = ids.length;
    }
  }

  const stale = await Subscription.findAll({
    where: { status: "pending_payment", createdAt: { [Op.lt]: new Date(Date.now() - 24 * 3600_000) } },
    attributes: ["id"],
    limit: 200,
  });
  if (stale.length) {
    const ids = stale.map((s) => s.id);
    await Subscription.update({ status: "expired" }, { where: { id: { [Op.in]: ids } } });
    await PaymentAttempt.update(
      { status: "canceled" },
      {
        where: {
          SubscriptionId: { [Op.in]: ids },
          status: { [Op.in]: ["created", "pending", "failed"] },
          [Op.or]: [{ failureCode: null }, { failureCode: { [Op.notIn]: REVIEW_CODES } }],
        },
      },
    );
    stats.expiredPending = ids.length;
  }

  const ended = await Subscription.findAll({
    // Every paid-plan term ends, including ones granted by a 100% coupon.
    where: { status: "active", endsAt: { [Op.lt]: now } },
    include: [Plan, User],
    limit: 200,
  });
  for (const sub of ended) {
    await sub.update({ status: "expired" });
    stats.expiredActive++;
    if (sub.User) {
      await enqueueEmail(sub.User.email, "subscriptionExpired", {
        name: sub.User.name,
        planName: sub.Plan?.nameEn || "membership",
      });
      await notify(sub.User.id, "subscription_expired", "Your USAM membership has ended", "/pricing");
    }
  }

  const soon = await Subscription.findAll({
    where: {
      status: "active",
      renewalReminderSentAt: null,
      endsAt: { [Op.gt]: now, [Op.lt]: new Date(Date.now() + 7 * 86400_000) },
    },
    include: [Plan, User],
    limit: 200,
  });
  for (const sub of soon) {
    await sub.update({ renewalReminderSentAt: now });
    stats.reminders++;
    if (sub.User) {
      await enqueueEmail(sub.User.email, "subscriptionRenewal", {
        name: sub.User.name,
        planName: sub.Plan?.nameEn || "membership",
        endsAt: sub.endsAt,
      });
      await notify(sub.User.id, "subscription_renewal", "Your USAM membership ends soon", "/billing");
    }
  }
  return stats;
}

export default { registerPaymentRoutes, runPaymentMaintenance };
