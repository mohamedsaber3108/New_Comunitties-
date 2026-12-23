// -------------------------------------------------------------------------
// Local MOCK of the MPGS REST gateway, for tests and the e2e run. A plain
// http server on 127.0.0.1: no real network, no real credentials. It is
// shaped after the public MPGS REST API (session, order retrieve, REFUND
// transaction) and enforces the Basic auth the real gateway would, so the
// tests prove OUR logic (auth header, payloads, amount/currency/order checks,
// idempotency, refunds), not that the bank's live gateway accepts us.
//
// Control surface for tests:
//   gw.pay(orderId, { amount, currency, orderIdInOrder })  mark an order captured
//   gw.decline(orderId)                                      mark an order failed
//   gw.refundMode = "ok" | "4xx" | "5xx" | "network" | "lost"
//   gw.retrieveMode = "ok" | "5xx"
//   gw.inquiryMode = "ok" | "5xx" | "hang"   (GET .../paymentOptionsInquiry, the read-only connection test)
//   gw.calls                                                 every request seen
// -------------------------------------------------------------------------
import http from "node:http";

export const MOCK_MERCHANT = "TESTUSAM";
export const MOCK_PASSWORD = "fake-api-password";
export const MOCK_NOTIFY_SECRET = "fake-notify-secret";

const dec = (minor) => `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
const minorOf = (s) => {
  const [w, f = ""] = String(s).split(".");
  return Number(w) * 100 + Number((f + "00").slice(0, 2));
};

export async function startMockGateway() {
  const orders = new Map();
  const calls = [];
  let n = 0;
  const gw = {
    orders,
    calls,
    refundMode: "ok",
    retrieveMode: "ok",
    sessionMode: "ok",
    inquiryMode: "ok",
    reset() {
      orders.clear();
      calls.length = 0;
      gw.refundMode = "ok";
      gw.retrieveMode = "ok";
      gw.sessionMode = "ok";
      gw.inquiryMode = "ok";
    },
    callsTo(re) {
      return calls.filter((c) => re.test(`${c.method} ${c.path}`));
    },
    // Create the order as the session call would (for tests that skip the browser).
    ensureOrder(orderId, amountMinor, currency = "EGP") {
      if (!orders.has(orderId))
        orders.set(orderId, { id: orderId, amountMinor, currency, status: "INITIATED", result: "UNKNOWN", capturedMinor: 0, refundedMinor: 0, transactions: [], refunds: new Map() });
    },
    pay(orderId, opts = {}) {
      const o = orders.get(orderId);
      if (!o) throw new Error("mock_unknown_order");
      const amount = opts.amount ?? o.amountMinor;
      o.status = "CAPTURED";
      o.result = "SUCCESS";
      o.capturedMinor = amount;
      o.currencyOut = opts.currency || o.currency;
      o.idInOrder = opts.orderIdInOrder || null;
      o.transactions.push({ id: `pay-${++n}`, type: "PAYMENT", amountMinor: amount, result: "SUCCESS" });
      return o.transactions.at(-1).id;
    },
    decline(orderId) {
      const o = orders.get(orderId);
      o.status = "FAILED";
      o.result = "FAILURE";
      o.transactions.push({ id: `pay-${++n}`, type: "PAYMENT", amountMinor: o.amountMinor, result: "FAILURE", code: "DECLINED" });
    },
    orderJson(o) {
      return {
        id: o.idInOrder || o.id,
        amount: dec(o.amountMinor),
        currency: o.currencyOut || o.currency,
        status: o.status,
        result: o.result,
        totalCapturedAmount: dec(o.capturedMinor),
        totalRefundedAmount: dec(o.refundedMinor),
        transaction: o.transactions.map((t) => ({
          result: t.result,
          response: { gatewayCode: t.code || "APPROVED" },
          transaction: { id: t.id, type: t.type, amount: dec(t.amountMinor), currency: o.currency },
        })),
      };
    },
  };

  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const send = (status, obj) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(obj));
      };
      const url = new URL(req.url, "http://x");
      const body = raw ? JSON.parse(raw) : {};
      calls.push({ method: req.method, path: url.pathname, body, auth: req.headers.authorization || "" });

      if (req.method === "GET" && url.pathname === "/static/checkout/checkout.min.js") {
        res.writeHead(200, { "Content-Type": "application/javascript" });
        return res.end(
          "window.Checkout={configure:function(c){window.__mpgsConfig=c},showPaymentPage:function(){window.__mpgsShown=true}};",
        );
      }
      const m = /^\/api\/rest\/version\/(\d+)\/merchant\/([^/]+)(\/.*)$/.exec(url.pathname);
      if (!m) return send(404, { error: { cause: "INVALID_REQUEST", explanation: "no such route" } });
      const expected = `Basic ${Buffer.from(`merchant.${MOCK_MERCHANT}:${MOCK_PASSWORD}`).toString("base64")}`;
      if (req.headers.authorization !== expected || m[2] !== MOCK_MERCHANT)
        return send(401, { error: { cause: "INVALID_REQUEST", explanation: "bad credentials" } });
      const rest = m[3];

      if (req.method === "GET" && rest === "/paymentOptionsInquiry") {
        if (gw.inquiryMode === "hang") return; // never answers: the client must time out
        if (gw.inquiryMode === "5xx") return send(503, { error: { cause: "SERVER_BUSY" } });
        return send(200, { merchant: MOCK_MERCHANT, result: "SUCCESS", paymentTypes: { card: { cardTypes: { MASTERCARD: {}, VISA: {} } } } });
      }

      if (req.method === "POST" && rest === "/session") {
        if (gw.sessionMode === "5xx") return send(503, { error: { cause: "SERVER_BUSY" } });
        const id = body.order?.id;
        if (!id || !body.interaction?.returnUrl) return send(400, { error: { cause: "INVALID_REQUEST", explanation: "missing field" } });
        orders.set(id, {
          id,
          amountMinor: minorOf(body.order.amount),
          currency: body.order.currency,
          status: "INITIATED",
          result: "UNKNOWN",
          capturedMinor: 0,
          refundedMinor: 0,
          transactions: [],
          refunds: new Map(),
        });
        return send(200, {
          merchant: MOCK_MERCHANT,
          result: "SUCCESS",
          session: { id: `SESSION${++n}`, updateStatus: "SUCCESS", version: "1a2b3c" },
          ...(body.apiOperation === "CREATE_CHECKOUT_SESSION" ? { successIndicator: `ind${n}` } : {}),
        });
      }

      const om = /^\/order\/([^/]+)$/.exec(rest);
      if (req.method === "GET" && om) {
        if (gw.retrieveMode === "5xx") return send(503, { error: { cause: "SERVER_BUSY" } });
        const o = orders.get(decodeURIComponent(om[1]));
        if (!o) return send(404, { error: { cause: "INVALID_REQUEST", explanation: "order not found" } });
        return send(200, gw.orderJson(o));
      }

      const tm = /^\/order\/([^/]+)\/transaction\/([^/]+)$/.exec(rest);
      if (tm) {
        const o = orders.get(decodeURIComponent(tm[1]));
        const tid = decodeURIComponent(tm[2]);
        if (!o) return send(404, { error: { cause: "INVALID_REQUEST", explanation: "order not found" } });
        if (req.method === "GET") {
          const r = o.refunds.get(tid);
          if (!r) return send(404, { error: { cause: "INVALID_REQUEST", explanation: "transaction not found" } });
          return send(200, { result: "SUCCESS", response: { gatewayCode: "APPROVED" }, transaction: { id: tid, type: "REFUND", amount: dec(r) } });
        }
        if (req.method === "PUT" && body.apiOperation === "REFUND") {
          if (gw.refundMode === "network") return req.socket.destroy();
          if (gw.refundMode === "5xx") return send(503, { error: { cause: "SERVER_BUSY" } });
          if (gw.refundMode === "4xx") return send(400, { error: { cause: "INVALID_REQUEST", explanation: "refund not allowed" } });
          const amount = minorOf(body.transaction.amount);
          if (!o.refunds.has(tid)) {
            if (o.refundedMinor + amount > o.capturedMinor || body.transaction.currency !== o.currency)
              return send(400, { error: { cause: "INVALID_REQUEST", explanation: "refund exceeds captured amount" } });
            o.refunds.set(tid, amount);
            o.refundedMinor += amount;
            o.status = o.refundedMinor >= o.capturedMinor ? "REFUNDED" : "PARTIALLY_REFUNDED";
          }
          // "lost": the gateway did the refund but the answer never arrives.
          if (gw.refundMode === "lost") return send(503, { error: { cause: "SERVER_BUSY" } });
          return send(200, {
            result: "SUCCESS",
            response: { gatewayCode: "APPROVED" },
            transaction: { id: tid, type: "REFUND", amount: dec(o.refunds.get(tid)), currency: o.currency },
          });
        }
      }
      send(404, { error: { cause: "INVALID_REQUEST", explanation: "unsupported" } });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  gw.port = server.address().port;
  gw.url = `http://127.0.0.1:${gw.port}`;
  gw.close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
  return gw;
}

// Environment for a test process that talks to the mock. Call before
// importing server/config.js. The values are fake.
export function mockGatewayEnv(gw, extra = {}) {
  return {
    PAYMENTS_ENABLED: "true",
    MPGS_MERCHANT_ID: MOCK_MERCHANT,
    MPGS_API_PASSWORD: MOCK_PASSWORD,
    MPGS_GATEWAY_URL: gw.url,
    MPGS_WEBHOOK_SECRET: MOCK_NOTIFY_SECRET,
    MPGS_API_VERSION: "100",
    MPGS_CURRENCY: "EGP",
    ...extra,
  };
}
