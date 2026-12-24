// Admin "Payment gateway" screen (MPGS, Bank of Alexandria). SUPER ADMIN only.
//   GET  /api/v1/admin/payment-gateway        status: switch, which MPGS_* values are set
//                                             ("configured" / "missing", never a value), gateway origin,
//                                             API version, currency, notification URL, last good / last
//                                             failed call, counts needing attention, last reconcile run
//   POST /api/v1/admin/payment-gateway/test   {password, code}: step-up, rate limited, audited. One
//                                             read-only gateway call (Payment Options Inquiry). It never
//                                             creates an order, a session or a charge and never changes
//                                             PAYMENTS_ENABLED.
// Secrets: the API password, the notification secret and the merchant id are only
// ever reported as set or not set. Nothing from the gateway body is passed on.
import { config } from "../config.js";
import mpgs from "../mpgs.js";
import { listScheduled } from "../jobs.js";
import { createLimiter } from "../ratelimit.js";
import { REVIEW_CODES } from "../payments.js";

export const SETTING_NAMES = ["MPGS_MERCHANT_ID", "MPGS_API_PASSWORD", "MPGS_GATEWAY_URL", "MPGS_WEBHOOK_SECRET"];

const testLimiter = createLimiter({
  name: "admin-gateway-test",
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_GATEWAY_TEST_PER_10MIN) || 5,
  key: (req) => `u:${req.user?.id || req.ip}`,
  skip: (req) => !req.user,
});

export function registerAdminGatewayRoutes(app, deps) {
  const { auth, admin, fail, audit, denyStaff, Op, PaymentAttempt, PaymentRefund } = deps;
  const needSuper = (req, res) => (req.user.role === "super_admin" ? true : (denyStaff(req, res, "super_admin_required"), false));

  // Origin only (scheme + host + port). Anything that is not a plain URL is "invalid".
  const originOf = (raw) => {
    if (!raw) return { origin: null, valid: false };
    try {
      const u = new URL(raw);
      return { origin: u.origin, valid: !u.username && !u.password && /^https?:$/.test(u.protocol) };
    } catch {
      return { origin: null, valid: false };
    }
  };

  app.get("/api/v1/admin/payment-gateway", auth, admin, async (req, res, next) => {
    try {
      if (!needSuper(req, res)) return;
      const m = config.mpgs;
      const values = { MPGS_MERCHANT_ID: m.merchantId, MPGS_API_PASSWORD: m.apiPassword, MPGS_GATEWAY_URL: m.gatewayUrl, MPGS_WEBHOOK_SECRET: m.webhookSecret };
      const settings = SETTING_NAMES.map((name) => ({ name, state: values[name] ? "configured" : "missing" }));
      const host = originOf(m.gatewayUrl);
      const [flagged, refundsOpen] = await Promise.all([
        PaymentAttempt.count({ where: { failureCode: { [Op.in]: REVIEW_CODES }, status: { [Op.ne]: "refunded" } } }),
        PaymentRefund.findAll({ where: { status: { [Op.in]: ["pending", "unknown"] } }, attributes: ["status"], limit: 1000 }),
      ]);
      const job = listScheduled().find((j) => j.name === "payment_maintenance");
      const health = mpgs.gatewayHealth();
      res.set("Cache-Control", "no-store");
      res.json({
        paymentsEnabled: !!m.enabled,
        configured: !!m.configured,
        settings,
        gatewayOrigin: host.valid ? host.origin : null,
        gatewayUrlValid: host.valid,
        apiVersion: m.apiVersion,
        currency: m.currency,
        notificationUrl: `${String(config.appOrigin).replace(/\/+$/, "")}/api/v1/payments/mpgs/notify`,
        notificationHeader: "X-Notification-Secret",
        lastSuccess: health.lastSuccess,
        lastFailure: health.lastFailure,
        needsReview: flagged,
        refunds: {
          pending: refundsOpen.filter((r) => r.status === "pending").length,
          unknown: refundsOpen.filter((r) => r.status === "unknown").length,
        },
        lastReconcile: job
          ? { at: job.lastFinishedAt, status: job.lastStatus, running: !!job.running, everyMs: job.intervalMs }
          : null,
      });
    } catch (e) {
      next(e);
    }
  });

  app.post("/api/v1/admin/payment-gateway/test", auth, admin, testLimiter, async (req, res, next) => {
    try {
      if (!needSuper(req, res)) return;
      if (!req.body || typeof req.body !== "object") req.body = {};
      if (!deps.stepUp) return fail(res, 500, "step_up_unavailable");
      if (!(await deps.stepUp(req, res))) return;
      const result = await mpgs.testConnection();
      // Audit with a safe summary only: no URL path, no credentials, no gateway text.
      await audit(req, "payment_gateway_test", "payment_gateway", "mpgs", {
        ok: result.ok,
        code: result.code,
        httpStatus: result.httpStatus,
        paymentsEnabled: !!config.mpgs.enabled,
      });
      res.set("Cache-Control", "no-store");
      res.json({ ...result, paymentsEnabled: !!config.mpgs.enabled });
    } catch (e) {
      next(e);
    }
  });
}

export default { registerAdminGatewayRoutes };
