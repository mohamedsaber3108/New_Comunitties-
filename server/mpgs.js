// -------------------------------------------------------------------------
// Mastercard Payment Gateway Services (MPGS) client, Bank of Alexandria.
//
// Hosted Checkout flow:
//   1. Server creates a checkout session (POST .../session). The browser gets
//      only { sessionId, merchant, successIndicator } and loads Checkout.js
//      from the gateway host.
//   2. After the return (and on every gateway notification) the server
//      RETRIEVES the order (GET .../order/{orderId}) and decides from that
//      answer only. Nothing the browser or the notification body says is
//      trusted.
//   3. Refunds are PUT .../order/{orderId}/transaction/{transactionId} with
//      apiOperation REFUND and a NEW transactionId per refund, so a repeat of
//      the same call with the same transactionId can never refund twice.
//
// Money: callers pass integer minor units (piasters). The gateway wants a
// decimal string such as "149.00". minorToDecimal / decimalToMinor convert
// with string math only; no floating point touches an amount.
//
// All configuration comes from the environment through server/config.js.
// The API password is only used to build the Basic auth header and is never
// logged or returned.
// -------------------------------------------------------------------------
import crypto from "node:crypto";
import { config } from "./config.js";

// 15 s by default; MPGS_TIMEOUT_MS (100-60000) exists only so tests can prove the timeout path quickly.
const TIMEOUT_MS = Math.min(60_000, Math.max(100, Number(process.env.MPGS_TIMEOUT_MS) || 15_000));

// In-memory record of the last successful and last failed gateway call, for
// the admin "Payment gateway" screen. Only a time and a SAFE code are kept
// (never a body, an explanation text or a credential). Resets on restart.
const health = { lastSuccess: null, lastFailure: null };
const markOk = (op) => {
  health.lastSuccess = { at: new Date().toISOString(), op };
};
const markFail = (op, code) => {
  health.lastFailure = { at: new Date().toISOString(), op, code: String(code).replace(/[^a-z0-9_]/gi, "").slice(0, 60) };
};
export function gatewayHealth() {
  return { lastSuccess: health.lastSuccess && { ...health.lastSuccess }, lastFailure: health.lastFailure && { ...health.lastFailure } };
}
export function resetGatewayHealth() {
  health.lastSuccess = null;
  health.lastFailure = null;
}

export function isConfigured() {
  return !!(config.mpgs.enabled && config.mpgs.configured);
}

// 14900 -> "149.00"
export function minorToDecimal(minor) {
  const n = Number(minor);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("invalid_minor_amount");
  const whole = Math.floor(n / 100);
  const frac = String(n % 100).padStart(2, "0");
  return `${whole}.${frac}`;
}

// "149.00" / 149 -> 14900. Returns null for anything that is not a plain
// non-negative amount with at most two significant decimals.
export function decimalToMinor(value) {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value).trim();
  const m = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(s);
  if (!m) return null;
  const frac = m[2] || "";
  if (/[1-9]/.test(frac.slice(2))) return null; // sub-piaster precision is not valid for EGP
  return Number(m[1]) * 100 + Number((frac + "00").slice(0, 2));
}

function gatewayBase() {
  const root = config.mpgs.gatewayUrl.replace(/\/+$/, "");
  return `${root}/api/rest/version/${encodeURIComponent(config.mpgs.apiVersion)}/merchant/${encodeURIComponent(config.mpgs.merchantId)}`;
}

// URL of Checkout.js on the gateway host (same host as MPGS_GATEWAY_URL).
export function checkoutScriptUrl() {
  const u = new URL(config.mpgs.gatewayUrl);
  return `${u.origin}/static/checkout/checkout.min.js`;
}

// Origin (https://host[:port]) of the gateway, or null when payments are off or
// the URL is not a valid https URL. Used for the CSP allowance. The only
// exception is a plain-http LOOPBACK URL outside production, so the local
// mock gateway of the tests and the e2e run can be reached; production never
// accepts it.
export function gatewayOrigin(cfg = config.mpgs, production = config.isProduction) {
  if (!cfg.enabled) return null;
  try {
    const u = new URL(cfg.gatewayUrl);
    if (u.username || u.password) return null;
    if (u.protocol === "https:") return u.origin;
    if (u.protocol === "http:" && !production && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return u.origin;
  } catch {
    // not a URL: no gateway origin
  }
  return null;
}

function authHeader() {
  const user = `merchant.${config.mpgs.merchantId}`;
  return `Basic ${Buffer.from(`${user}:${config.mpgs.apiPassword}`).toString("base64")}`;
}

// One HTTP call with a hard timeout. A network error or timeout is marked
// `ambiguous` (the gateway may or may not have acted); an HTTP error answer
// carries the status and the gateway's own cause/explanation, never secrets.
async function call(method, pathname, body) {
  const op = `${method} ${pathname.split("/")[1] || ""}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${gatewayBase()}${pathname}`, {
      method,
      headers: {
        Authorization: authHeader(),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
    });
  } catch (e) {
    const err = new Error(e?.name === "AbortError" ? "mpgs_timeout" : "mpgs_network_error");
    err.ambiguous = true;
    markFail(op, err.message);
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`mpgs_http_${res.status}`);
    err.mpgsStatus = res.status;
    err.mpgsCause = String(json?.error?.cause || "").slice(0, 60);
    err.mpgsExplanation = String(json?.error?.explanation || "").slice(0, 200);
    // 5xx and 408 leave the outcome unknown; other 4xx are clear refusals.
    err.ambiguous = res.status >= 500 || res.status === 408;
    // A 404 ("no such order") and other 4xx about OUR request mean the gateway
    // answered; only auth refusals, timeouts and 5xx count as a failed call.
    if (res.status === 401 || res.status === 403 || res.status >= 500 || res.status === 408) markFail(op, err.message);
    else markOk(op);
    throw err;
  }
  markOk(op);
  return json;
}

// Harmless read-only check of the credentials and the network path: the
// "Payment Options Inquiry" of the merchant (GET, no order, no charge, no
// session). Returns only { ok, code, httpStatus, ms }; no gateway text.
// Works while PAYMENTS_ENABLED=false and never changes that setting.
//   codes: ok | not_configured | invalid_gateway_url | unauthorized |
//          timeout | network_error | gateway_error | http_<n>
export async function testConnection() {
  const t0 = Date.now();
  const done = (ok, code, httpStatus = null) => ({ ok, code, httpStatus, ms: Date.now() - t0 });
  if (!config.mpgs.configured) return done(false, "not_configured");
  if (!gatewayOrigin({ ...config.mpgs, enabled: true })) return done(false, "invalid_gateway_url");
  try {
    await call("GET", "/paymentOptionsInquiry");
    return done(true, "ok", 200);
  } catch (e) {
    const status = e.mpgsStatus || null;
    if (e.message === "mpgs_timeout") return done(false, "timeout");
    if (e.message === "mpgs_network_error") return done(false, "network_error");
    if (status === 401 || status === 403) return done(false, "unauthorized", status);
    if (status >= 500) return done(false, "gateway_error", status);
    return done(false, `http_${status || 0}`, status);
  }
}

// API versions from 62 use INITIATE_CHECKOUT; older ones CREATE_CHECKOUT_SESSION.
export function sessionOperation(version = config.mpgs.apiVersion) {
  return Number.parseInt(version, 10) >= 62 ? "INITIATE_CHECKOUT" : "CREATE_CHECKOUT_SESSION";
}

// Creates a Hosted Checkout session for one payment attempt. orderId is OUR
// payment id, so the gateway order and our row can never drift apart.
export async function createCheckoutSession({ orderId, amountMinor, description, returnUrl, cancelUrl }) {
  const op = sessionOperation();
  const json = await call("POST", "/session", {
    apiOperation: op,
    ...(op === "INITIATE_CHECKOUT" ? { checkoutMode: "WEBSITE" } : {}),
    interaction: {
      operation: "PURCHASE",
      returnUrl,
      ...(cancelUrl ? { cancelUrl } : {}),
      merchant: { name: "USAM Communities" },
    },
    order: {
      id: orderId,
      amount: minorToDecimal(amountMinor),
      currency: config.mpgs.currency,
      description: String(description || "USAM Communities").slice(0, 120),
    },
  });
  const sessionId = json?.session?.id;
  if (json?.result !== "SUCCESS" || !sessionId) {
    const err = new Error("mpgs_session_rejected");
    err.ambiguous = false;
    throw err;
  }
  return {
    sessionId: String(sessionId),
    merchant: String(json.merchant || config.mpgs.merchantId),
    // Present for CREATE_CHECKOUT_SESSION only. Informational: the server
    // never activates anything from it.
    successIndicator: json.successIndicator ? String(json.successIndicator) : null,
  };
}

// Server-side order lookup. Returns null when the gateway has no such order.
export async function retrieveOrder(orderId) {
  try {
    return await call("GET", `/order/${encodeURIComponent(orderId)}`);
  } catch (e) {
    if (e.mpgsStatus === 404) return null;
    throw e;
  }
}

// One transaction of an order (used to settle a refund whose answer was lost).
export async function retrieveTransaction(orderId, transactionId) {
  try {
    return await call("GET", `/order/${encodeURIComponent(orderId)}/transaction/${encodeURIComponent(transactionId)}`);
  } catch (e) {
    if (e.mpgsStatus === 404) return null;
    throw e;
  }
}

// REFUND of a captured order. The caller supplies transactionId and MUST reuse
// the same id when it repeats this call; the gateway then treats it as the
// same request. This function itself never retries.
export async function refund({ orderId, transactionId, amountMinor }) {
  return call("PUT", `/order/${encodeURIComponent(orderId)}/transaction/${encodeURIComponent(transactionId)}`, {
    apiOperation: "REFUND",
    transaction: { amount: minorToDecimal(amountMinor), currency: config.mpgs.currency },
  });
}

// Notification authenticity: the gateway sends the shared secret configured in
// Merchant Administration in the X-Notification-Secret header. Compared in
// constant time (hashes first, so lengths never leak).
export function verifyNotificationSecret(provided) {
  const expected = config.mpgs.webhookSecret;
  if (!expected || !provided) return false;
  const h = (v) => crypto.createHash("sha256").update(String(v)).digest();
  return crypto.timingSafeEqual(h(expected), h(provided));
}

// Decides what a retrieved order means for one of our attempts.
//   paid     : captured, result SUCCESS, exact amount, our currency, our order id
//   failed   : the gateway says the payment failed or was cancelled
//   mismatch : captured but something does not match; never activate
//   pending  : nothing final yet (or the gateway has no such order)
export function assessOrder(order, { orderId, amountMinor, currency }) {
  if (!order) return { state: "pending", reason: "order_not_found" };
  if (String(order.id ?? "") !== String(orderId)) return { state: "mismatch", reason: "order_id_mismatch" };
  const status = String(order.status || "");
  const result = String(order.result || "");
  const captured = decimalToMinor(order.totalCapturedAmount);
  if (status === "CAPTURED" && result === "SUCCESS") {
    if (String(order.currency || "").toUpperCase() !== String(currency).toUpperCase())
      return { state: "mismatch", reason: "currency_mismatch" };
    if (captured !== amountMinor || decimalToMinor(order.amount) !== amountMinor)
      return { state: "mismatch", reason: "amount_mismatch" };
    const tx = (Array.isArray(order.transaction) ? order.transaction : []).find(
      (x) => x?.transaction?.type === "PAYMENT" && x?.result === "SUCCESS",
    );
    return { state: "paid", reason: "captured", transactionId: String(tx?.transaction?.id || orderId) };
  }
  if (["REFUNDED", "PARTIALLY_REFUNDED", "REFUND_REQUESTED"].includes(status))
    return { state: "mismatch", reason: "refunded_at_gateway" };
  if (status === "FAILED" || status === "CANCELLED" || result === "FAILURE") {
    const code = order.transaction?.[0]?.response?.gatewayCode;
    return { state: "failed", reason: String(code || status || "declined").slice(0, 100) };
  }
  return { state: "pending", reason: status ? status.toLowerCase() : "pending" };
}

// Small, card-free record of an order for the rawResult column.
export function summarizeOrder(order) {
  if (!order) return "{}";
  return JSON.stringify({
    id: order.id,
    status: order.status,
    result: order.result,
    amount: order.amount,
    currency: order.currency,
    totalCapturedAmount: order.totalCapturedAmount,
    totalRefundedAmount: order.totalRefundedAmount,
  }).slice(0, 2000);
}

export default {
  isConfigured,
  minorToDecimal,
  decimalToMinor,
  checkoutScriptUrl,
  gatewayOrigin,
  sessionOperation,
  createCheckoutSession,
  retrieveOrder,
  retrieveTransaction,
  refund,
  testConnection,
  gatewayHealth,
  resetGatewayHealth,
  verifyNotificationSecret,
  assessOrder,
  summarizeOrder,
};
