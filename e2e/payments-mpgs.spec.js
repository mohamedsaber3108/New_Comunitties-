/* global window, document */
// Card payments through the bank's MPGS Hosted Checkout, end to end in a real
// browser, against the local MOCK gateway (server/mpgs-mock.js). No real
// network, no real credentials.
//
// This spec starts its OWN app server with PAYMENTS_ENABLED=true (its own
// database) next to the default e2e server, which keeps payments off. The
// "Checkout.js" the page loads is the mock's tiny stub; it records what the
// page passed to Checkout.configure() and that showPaymentPage() was called.
// The bank step is simulated by marking the order paid / declined in the mock
// and then opening the return URL, exactly where the bank would send the member.
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { startMockGateway, mockGatewayEnv } from "../server/mpgs-mock.js";
import { signUp, useEnglish } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
// Serious or critical axe findings on the current page (our CSP stays on:
// evaluate() goes through the browser protocol).
async function axeProblems(page) {
  // The page fade blends colours while it runs; measure after it ends.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  await page.waitForTimeout(500);
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ["violations"] });
    return r.violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  });
}

const PORT = Number(process.env.E2E_PORT || 3111) + 1;
const BASE = `http://127.0.0.1:${PORT}`;
let gw;
let child;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  gw = await startMockGateway();
  child = spawn("node", ["server/index.js"], {
    stdio: "ignore",
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(PORT),
      DB_DIALECT: "sqlite",
      SQLITE_PATH: path.join(process.env.E2E_DIR, "mpgs.sqlite"),
      APP_ORIGIN: BASE,
      FRONTEND_URL: BASE,
      REQUIRE_EMAIL_VERIFICATION: "false",
      REGISTRATION_ENABLED: "true",
      EMAIL_PROVIDER: "console",
      WORKER_ENABLED: "false",
      RATE_LIMIT_DISABLED: "true",
      ONBOARDING_REDIRECT: "false", // new members land on /home, not on the /welcome wizard
      MFA_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
      STORAGE_DRIVER: "local",
      MEDIA_ROOT: path.join(process.env.E2E_DIR, "mpgs-media"),
      ...mockGatewayEnv(gw),
    },
  });
  const deadline = Date.now() + 50_000;
  for (;;) {
    try {
      const r = await fetch(`${BASE}/api/v1/health`);
      if (r.ok) break;
    } catch {
      // server not up yet: keep polling until the deadline
    }
    if (Date.now() > deadline) throw new Error("mpgs e2e server did not start");
    await new Promise((r) => setTimeout(r, 400));
  }
});
test.afterAll(async () => {
  child?.kill("SIGTERM");
  await gw?.close();
});

let n = 0;
async function member(browser, lang = "en") {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1100, height: 800 } });
  if (lang === "en") await useEnglish(ctx);
  else await ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  const page = await ctx.newPage();
  const csp = [];
  page.on("console", (m) => {
    if (/Content Security Policy|violat/i.test(m.text())) csp.push(m.text());
  });
  await signUp(page, { name: `Pay Member ${++n}`, email: `mpgs-e2e-${Date.now()}-${n}@example.test` });
  return { ctx, page, csp };
}

// Sign-in, choose Plus monthly, accept the terms, continue to payment.
async function startCheckout(page) {
  await page.goto("/checkout/plus?cycle=monthly");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /continue to payment|المتابعة إلى الدفع/i }).click();
  await page.waitForURL(/\/pay\/[0-9a-f-]{36}$/);
  // The pay page created the session through our server and handed over to the (stub) bank page.
  await page.waitForFunction(() => window.__mpgsShown === true);
  return page.url().split("/pay/")[1];
}

test("checkout hands over to the bank page: Checkout.js comes from the gateway host only, no card field on our pages", async ({ browser }) => {
  const { ctx, page, csp } = await member(browser);
  const attemptId = await startCheckout(page);
  await page.waitForFunction(() => window.__mpgsShown === true);
  const cfg = await page.evaluate(() => window.__mpgsConfig);
  expect(cfg.session.id).toMatch(/^SESSION/);
  // The session was created by our server with our payment id as the order id.
  const call = gw.callsTo(/^POST .*\/session$/).at(-1);
  expect(call.body.order.id).toBe(attemptId);
  expect(call.body.order.amount).toBe("149.00");
  expect(call.body.order.currency).toBe("EGP");
  // The only script from outside is the gateway's Checkout.js.
  const scripts = await page.evaluate(() => [...document.scripts].map((s) => s.src).filter((s) => s && !s.startsWith(window.location.origin)));
  expect(scripts).toEqual([`${gw.url}/static/checkout/checkout.min.js`]);
  // No card field anywhere on our page.
  await expect(page.locator('input[autocomplete^="cc-"], input[name*="card" i], input[name*="cvv" i]')).toHaveCount(0);
  await expect(page.locator("[data-pay-state]")).toContainText(/secure payment page/i);
  // The bank page opens again from a button if the redirect was blocked.
  await page.evaluate(() => { window.__mpgsShown = false; });
  await page.getByRole("button", { name: /open the payment page/i }).click();
  expect(await page.evaluate(() => window.__mpgsShown)).toBe(true);
  expect(csp).toEqual([]);
  // Nothing is activated by reaching the bank page.
  await page.goto("/billing");
  await expect(page.getByText(/Payment confirmation pending|Payment is not complete yet/i).first()).toBeVisible();
  await ctx.close();
});

test("success: the return page shows it only after the server verified the order; billing shows Active", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const attemptId = await startCheckout(page);
  // A forged return (the bank has not captured anything) is not a success.
  await page.goto(`/pay/return?attempt=${attemptId}`);
  await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "pending");
  await expect(page.getByRole("heading", { name: /being confirmed/i })).toBeVisible();
  // The bank captures the payment; the next check turns it into success.
  gw.pay(attemptId);
  await page.goto(`/pay/return?attempt=${attemptId}`);
  await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "success");
  await expect(page.getByRole("heading", { name: "Payment successful" })).toBeVisible();
  await expect(page.getByText(attemptId)).toBeVisible();
  await page.getByRole("link", { name: "Billing" }).first().click();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await expect(page.getByText(/Paid/).first()).toBeVisible();
  await ctx.close();
});

test("failure: a declined card shows a clear message and no membership", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const attemptId = await startCheckout(page);
  gw.decline(attemptId);
  await page.goto(`/pay/return?attempt=${attemptId}`);
  await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "failure");
  await expect(page.getByRole("heading", { name: "Payment was not completed" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(/nothing was charged/i);
  await page.goto("/billing");
  await expect(page.getByText(/Payment confirmation pending/i)).toBeVisible();
  await ctx.close();
});

test("cancelled link: ?cancelled=1 alone never says nothing was charged; it keeps checking and follows the server", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const attemptId = await startCheckout(page);
  const returnCalls = () => gw.callsTo(/^GET .*\/order\//).length;
  await page.goto(`/pay/return?attempt=${attemptId}&cancelled=1`);
  await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "cancel_check");
  await expect(page.getByRole("heading", { name: "Checking your payment" })).toBeVisible();
  await expect(page.locator("[data-pay-result]")).not.toContainText(/nothing was charged/i);
  // It keeps polling while pending: a capture that lands now is picked up without a reload.
  const calls = returnCalls();
  gw.pay(attemptId);
  await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "success", { timeout: 15_000 });
  expect(returnCalls()).toBeGreaterThan(calls);
  await ctx.close();
});

test("cancelled: the bank reports the order cancelled, so the page may say nothing was charged", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const attemptId = await startCheckout(page);
  gw.decline(attemptId);
  await page.goto(`/pay/return?attempt=${attemptId}&cancelled=1`);
  await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "cancelled");
  await expect(page.getByRole("heading", { name: "Payment cancelled" })).toBeVisible();
  await expect(page.locator("[data-pay-result]")).toContainText(/nothing was charged/i);
  await ctx.close();
});

test("pending: no 'Complete payment' next to 'do not pay again'; focus moves to the result heading; one live-region role", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const attemptId = await startCheckout(page);
  await page.goto(`/pay/return?attempt=${attemptId}`);
  await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "pending");
  await expect(page.getByRole("heading", { name: "Payment is being confirmed" })).toBeFocused();
  await expect(page.locator("[data-pay-result]")).toContainText(/do not pay again/i);
  await expect(page.getByRole("link", { name: /complete payment/i })).toHaveCount(0);
  await expect(page.locator("[data-pay-result]")).not.toHaveAttribute("aria-live", /.*/);
  // The state changes from pending to success: focus follows the new heading.
  gw.pay(attemptId);
  await page.goto(`/pay/return?attempt=${attemptId}`);
  await expect(page.getByRole("heading", { name: "Payment successful" })).toBeFocused();
  await ctx.close();
});

test("a crafted attempt id never reaches another API route", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const apiCalls = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/") && /payments|admin|subscriptions/.test(r.url())) apiCalls.push(`${r.method()} ${r.url()}`);
  });
  for (const bad of ["../../admin/payments/x/reconcile", "..%2F..%2Fsubscriptions", "not-a-uuid", "00000000-0000-4000-8000-000000000000/../../x"]) {
    apiCalls.length = 0;
    await page.goto(`/pay/return?attempt=${encodeURIComponent(bad)}`);
    await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "not_found");
    await page.waitForTimeout(400);
    expect(apiCalls, bad).toEqual([]);
  }
  apiCalls.length = 0;
  await page.goto("/pay/not-a-uuid");
  await expect(page.locator("[data-pay-state]")).toHaveAttribute("data-pay-state", "not_found");
  await page.waitForTimeout(400);
  expect(apiCalls).toEqual([]);
  await ctx.close();
});

test("axe: the pay and return pages (pending, failure, review, not found) have no serious problem, in English and Arabic", async ({ browser }) => {
  for (const lang of ["en", "ar"]) {
    const { ctx, page } = await member(browser, lang);
    const attemptId = await startCheckout(page);
    expect(await axeProblems(page), `${lang} /pay`).toEqual([]);
    await page.goto(`/pay/return?attempt=${attemptId}`);
    await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "pending");
    expect(await axeProblems(page), `${lang} pending`).toEqual([]);
    if (lang === "ar") await expect(page.getByRole("heading", { name: "الدفع قيد التأكيد" })).toBeVisible();
    await page.goto(`/pay/return?attempt=${attemptId}&cancelled=1`);
    await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "cancel_check");
    expect(await axeProblems(page), `${lang} cancel_check`).toEqual([]);
    gw.pay(attemptId, { amount: 100 }); // wrong amount: under review
    await page.goto(`/pay/return?attempt=${attemptId}`);
    await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "review");
    expect(await axeProblems(page), `${lang} review`).toEqual([]);
    if (lang === "ar") await expect(page.getByRole("heading", { name: "الدفع تحت المراجعة" })).toBeVisible();
    // A second member whose card is declined.
    const other = await member(browser, lang);
    const second = await startCheckout(other.page);
    gw.decline(second);
    await other.page.goto(`/pay/return?attempt=${second}`);
    await expect(other.page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "failure");
    expect(await axeProblems(other.page), `${lang} failure`).toEqual([]);
    const failPage = other.page;
    if (lang === "ar") {
      await expect(failPage.getByRole("heading", { name: "لم تتم عملية الدفع" })).toBeVisible();
      expect(await failPage.evaluate(() => document.documentElement.dir)).toBe("rtl");
    }
    await other.ctx.close();
    await page.goto("/pay/not-a-uuid");
    await expect(page.locator("[data-pay-state]")).toHaveAttribute("data-pay-state", "not_found");
    expect(await axeProblems(page), `${lang} not found`).toEqual([]);
    await ctx.close();
  }
});

test("Arabic: the cancelled and success states read right to left, and nothing overflows at 360px", async ({ browser }) => {
  const { ctx, page } = await member(browser, "ar");
  await page.setViewportSize({ width: 360, height: 740 });
  const attemptId = await startCheckout(page);
  await page.goto(`/pay/return?attempt=${attemptId}&cancelled=1`);
  await expect(page.getByRole("heading", { name: "نتأكد من حالة الدفع" })).toBeVisible();
  gw.decline(attemptId);
  await page.goto(`/pay/return?attempt=${attemptId}&cancelled=1`);
  await expect(page.getByRole("heading", { name: "أُلغيت عملية الدفع" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  gw.pay(attemptId);
  await page.goto(`/pay/return?attempt=${attemptId}`);
  await expect(page.getByRole("heading", { name: "تم الدفع بنجاح" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await ctx.close();
});

test("a payment id that is not ours is refused cleanly", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/pay/00000000-0000-4000-8000-000000000000");
  await expect(page.locator("[data-pay-state]")).toHaveAttribute("data-pay-state", "not_found");
  await page.goto("/pay/return?attempt=00000000-0000-4000-8000-000000000000");
  await expect(page.locator("[data-pay-result]")).toHaveAttribute("data-pay-result", "error");
  await ctx.close();
});
