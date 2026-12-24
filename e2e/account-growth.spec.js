// Account growth (spec section 10, features 42, 47, 35, 34): the browser side of passkeys, invite
// links, web push and PWA completion. The WebAuthn ceremony itself is covered by
// server/passkeys.test.js with a software authenticator: Chromium refuses a passkey on an IP-address
// origin (the e2e server is http://127.0.0.1), so a real ceremony needs the real domain (see hand-off).
/* global window, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

async function member(browser, { lang = "en", width = 1280 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  await ctx.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
  const page = await ctx.newPage();
  const email = uniqueEmail("agrow");
  await signUp(page, { name: "Growth Member", email });
  await verifyEmail(email);
  return { ctx, page, email };
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("Settings -> Security lists passkeys, asks for the password, and fits 360px in Arabic", async ({ browser }) => {
  const { ctx, page } = await member(browser, { lang: "ar", width: 360 });
  await page.goto("/settings/security");
  const card = page.getByTestId("passkeys-card");
  await expect(card).toBeVisible();
  const add = card.getByRole("button", { name: "إضافة مفتاح مرور" });
  await expect(add).toBeDisabled();
  await card.locator('input[type="password"]').fill("abcdef1234");
  await expect(add).toBeEnabled();
  await add.focus();
  await expect(add).toBeFocused();
  expect(await noSideScroll(page)).toBe(true);
  await ctx.close();
});

test("sign-in page offers a passkey button and keeps the password fallback", async ({ page }) => {
  await page.goto("/login");
  const btn = page.getByTestId("passkey-signin");
  await expect(btn).toBeVisible();
  await expect(page.getByLabel(/Email address|البريد الإلكتروني/)).toHaveAttribute("autocomplete", "username webauthn");
  await btn.click();
  // No authenticator here: a plain message points to the password, the page stays.
  await expect(page.getByRole("alert")).toContainText(/password|كلمة المرور/);
  await expect(page).toHaveURL(/\/login$/);
});

test("/join?ref= keeps the code and sign-up sends it", async ({ page }) => {
  await page.goto("/join?ref=AbCdEfGh123");
  await expect(page).toHaveURL(/\/signup$/);
  expect(await page.evaluate(() => localStorage.getItem("usam-ref"))).toBe("AbCdEfGh123");
  const sent = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/v1/auth/signup")) sent.push(r.postDataJSON());
  });
  await page.getByLabel(/Full name|الاسم الكامل/).fill("Invited Person");
  await page.getByLabel(/Email address|البريد الإلكتروني/).fill(uniqueEmail("invited"));
  await page.getByLabel(/Password|كلمة المرور/).fill("abcdef1234");
  await page.locator("button.auth-submit").click();
  await page.getByTestId("signup-check-email").waitFor();
  expect(sent[0].ref).toBe("AbCdEfGh123");
  expect(await page.evaluate(() => localStorage.getItem("usam-ref"))).toBeNull();
  // A junk code is never kept.
  await page.goto("/join?ref=../../x");
  expect(await page.evaluate(() => localStorage.getItem("usam-ref"))).toBeNull();
});

test("invite page: personal link, copy and WhatsApp share, count, 360px", async ({ browser }) => {
  const { ctx, page } = await member(browser, { width: 360 });
  await page.goto("/invite");
  const link = page.getByTestId("invite-link");
  await expect(link).toContainText("/join?ref=");
  await expect(page.getByTestId("invite-count")).toContainText("Invited members: 0");
  await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
  const first = await link.textContent();
  await page.getByRole("button", { name: "Cancel link and make a new one" }).click();
  await expect(link).not.toHaveText(first);
  expect(await noSideScroll(page)).toBe(true);
  await ctx.close();
});

test("admin: referrals page shows the switch and the totals", async ({ browser }) => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail("refadm");
  await signUp(page, { name: "Referral Admin", email });
  await verifyEmail(email);
  await makeAdmin(email);
  await page.reload();
  await page.goto("/admin/growth/referrals");
  await expect(page.getByTestId("referrals-switch")).toContainText("Referrals are on");
  await page.getByRole("button", { name: "Turn referrals off" }).click();
  await expect(page.getByTestId("referrals-switch")).toContainText("Referrals are off");
  await page.getByRole("button", { name: "Turn referrals on" }).click();
  await expect(page.getByTestId("referrals-switch")).toContainText("Referrals are on");
  await ctx.close();
});

test("push card is hidden while push is off, and asks for permission only after a click", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/settings/notifications");
  await expect(page.getByRole("heading", { name: "How should updates reach you?" })).toBeVisible();
  await expect(page.getByTestId("push-card")).toHaveCount(0);

  // Push switched on (mocked config) with a fake browser push service.
  await page.addInitScript(() => {
    window.__asked = 0;
    Notification.requestPermission = async () => {
      window.__asked++;
      return "granted";
    };
    const sub = { endpoint: "https://push.example.net/e2e", toJSON: () => ({ endpoint: "https://push.example.net/e2e", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } }), unsubscribe: async () => true };
    let current = null;
    const reg = { pushManager: { getSubscription: async () => current, subscribe: async () => (current = sub) } };
    navigator.serviceWorker.getRegistration = async () => reg;
  });
  await page.route("**/api/v1/push/config", (r) => r.fulfill({ json: { enabled: true, publicKey: "B".repeat(87) } }));
  const posted = [];
  await page.route("**/api/v1/push/subscriptions", (r) => {
    if (r.request().method() === "POST") posted.push(r.request().postDataJSON());
    return r.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto("/settings/notifications");
  const card = page.getByTestId("push-card");
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => window.__asked)).toBe(0);
  await card.getByRole("checkbox").click();
  await expect(card.getByRole("checkbox")).toBeChecked();
  expect(await page.evaluate(() => window.__asked)).toBe(1);
  expect(posted[0].endpoint).toBe("https://push.example.net/e2e");
  await ctx.close();
});

test("install button appears only when the browser offers installation", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/settings/account");
  await expect(page.getByRole("heading", { name: "Verify your email" }).or(page.getByText("Your email is verified"))).toBeVisible();
  await expect(page.getByTestId("install-card")).toHaveCount(0);
  await page.evaluate(() => {
    window.__installPrompt = { prompt: async () => (window.__prompted = true) };
    window.dispatchEvent(new Event("usam:install-ready"));
  });
  const card = page.getByTestId("install-card");
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Install" }).click();
  await expect.poll(() => page.evaluate(() => window.__prompted === true)).toBe(true);
  await expect(card).toHaveCount(0);
  await ctx.close();
});

test("update toast: shown when a new worker waits, reloads only after the click", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/home");
  await page.evaluate(() => {
    window.__marker = "same-page";
    window.__msgs = [];
    window.__swReg = { waiting: { postMessage: (m) => window.__msgs.push(m) } };
    window.dispatchEvent(new Event("usam:sw-update"));
  });
  const notice = page.getByTestId("update-notice");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("A new version is available.");
  // Typing is never interrupted: nothing reloads by itself.
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.__marker)).toBe("same-page");
  expect(await page.evaluate(() => window.__msgs.length)).toBe(0);
  await notice.getByRole("button", { name: "Reload" }).click();
  expect(await page.evaluate(() => window.__msgs)).toEqual([{ type: "SKIP_WAITING" }]);
  await ctx.close();
});

test("manifest offers Feed and Messages shortcuts and separate maskable icons", async ({ request }) => {
  const m = await (await request.get("/site.webmanifest")).json();
  expect(m.shortcuts.map((s) => s.url).sort()).toEqual(["/feed", "/messages"]);
  const mask = m.icons.filter((i) => i.purpose === "maskable");
  expect(mask.length).toBeGreaterThanOrEqual(2);
  for (const i of mask) expect((await request.get(i.src)).status()).toBe(200);
});
