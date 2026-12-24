/* global document, window */ // used only inside page.evaluate() callbacks
// Live DMs (spec section 10, features 22-24), two real browser contexts, in English and Arabic:
// request -> accept, live delivery, typing indicator (expires), "Seen", image thumbnails and the
// large view, decline (silent), block from a thread, and axe on the messages pages at 360 px.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { uniqueEmail, signUp, verifyEmail, dbAll, makePng } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const TEXT = {
  en: { compose: "Write your message", send: "Send", typing: /is typing/, seen: "Seen", accept: "Accept", decline: "Decline", block: "Block", requests: /^Requests/, none: "No conversations yet", attach: "Attach photos" },
  ar: { compose: "اكتب رسالتك", send: "إرسال", typing: /يكتب/, seen: "شوهدت", accept: "قبول", decline: "رفض", block: "حظر", requests: /^الطلبات/, none: "لا توجد محادثات بعد", attach: "إرفاق صور" },
};

async function member(browser, name, lang, patch = {}) {
  const ctx = await browser.newContext();
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  const page = await ctx.newPage();
  const email = uniqueEmail(name.toLowerCase());
  await signUp(page, { name, email });
  await verifyEmail(email);
  const origin = new URL(page.url()).origin;
  for (const [url, method, data] of [
    ["/api/v1/me", "PATCH", { messagesEnabled: true, discoverable: true, ...patch }],
    ["/api/v1/communities/launchpad/join", "POST", undefined],
  ]) {
    const r = await page.request.fetch(url, { method, data, headers: { Origin: origin } });
    expect(r.ok(), `${method} ${url} -> ${r.status()}`).toBeTruthy();
  }
  const [row] = await dbAll(`SELECT username FROM Users WHERE email = ?`, [email]);
  return { ctx, page, origin, username: row.username };
}
async function startWith(from, to) {
  const r = await from.page.request.fetch("/api/v1/messages/start", { method: "POST", data: { username: to.username }, headers: { Origin: from.origin } });
  expect(r.ok()).toBeTruthy();
  return (await r.json()).id;
}
async function checkAxe(page, label) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {}))));
  await page.evaluate(axeSource);
  const bad = await page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ["violations"] });
    return r.violations.filter((v) => v.impact === "critical").map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
  });
  expect(bad, `axe on ${label}`).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `sideways scroll on ${label}`).toBeLessThanOrEqual(0);
}

for (const lang of ["en", "ar"]) {
  const T = TEXT[lang];
  test(`live DMs with requests, typing, seen, images, decline and block (${lang})`, async ({ browser }) => {
    test.setTimeout(150_000);
    const amal = await member(browser, "Amal", lang);
    const badr = await member(browser, "Badr", lang);
    const cora = await member(browser, "Cora", lang);

    // --- request: not in the inbox, no unread badge, only a request count ---
    const convId = await startWith(amal, badr);
    await badr.page.goto("/messages");
    await expect(badr.page.getByText(T.none)).toBeVisible();
    await amal.page.goto(`/messages/${convId}`);
    await amal.page.getByLabel(T.compose).fill("Hello Badr, first message");
    await amal.page.getByRole("button", { name: T.send }).click();
    await expect(amal.page.locator(".message-bubble.mine", { hasText: "Hello Badr, first message" })).toBeVisible();
    await expect(badr.page.getByRole("tab", { name: T.requests })).toContainText("(1)");
    await expect(badr.page.getByTestId("badge-messages")).toHaveCount(0);
    await badr.page.getByRole("tab", { name: T.requests }).click();
    await badr.page.locator(".message-peer", { hasText: "Amal" }).click();
    await expect(badr.page.locator(".msg-request-bar")).toBeVisible();
    await expect(badr.page.getByLabel(T.compose)).toHaveCount(0);
    await checkAxe(badr.page, `request thread ${lang}`);
    await badr.page.getByRole("button", { name: T.accept }).click();
    await expect(badr.page.getByLabel(T.compose)).toBeVisible();
    await expect(badr.page.getByLabel(T.compose)).toBeFocused();

    // --- live delivery into an open thread, de-duplicated ---
    await amal.page.getByLabel(T.compose).fill("Second message, live");
    await amal.page.getByRole("button", { name: T.send }).click();
    await expect(badr.page.locator(".message-bubble:not(.mine)", { hasText: "Second message, live" })).toHaveCount(1);
    await expect(badr.page.locator(".message-bubble", { hasText: "Second message, live" })).toHaveCount(1);

    // --- "Seen" shows on the sender's side because Badr has the thread open ---
    await expect(amal.page.locator(".message-bubble.mine", { hasText: T.seen })).toHaveCount(1);

    // --- typing: appears for the other member and goes away by itself (6 s) ---
    await amal.page.waitForTimeout(2600); // the composer sends at most one typing signal per 2.5 s
    await amal.page.getByLabel(T.compose).pressSequentially("typing a reply", { delay: 40 });
    await expect(badr.page.locator(".msg-typing")).toContainText(T.typing);
    await expect(badr.page.locator(".msg-typing")).not.toContainText(T.typing, { timeout: 12_000 });
    await amal.page.getByLabel(T.compose).fill("");

    // --- reply flows back live, with the unread badge while away ---
    await badr.page.goto("/messages");
    await amal.page.getByLabel(T.compose).fill("Are you there?");
    await amal.page.getByRole("button", { name: T.send }).click();
    await expect(badr.page.getByTestId("badge-messages")).toHaveText("1");
    await expect(badr.page.locator(".message-peer", { hasText: "Amal" }).locator(".message-preview")).toContainText("Are you there?");

    // --- image: thumbnail with size, opens in a dialog, only participants can fetch it ---
    await amal.page.locator('input[type="file"]').setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: makePng(24, 12) });
    await expect(amal.page.locator(".msg-uploads li")).toHaveCount(1);
    await expect(amal.page.locator(".msg-uploads li .muted")).toHaveCount(0);
    await amal.page.locator(".msg-alt").fill("A small chart");
    await amal.page.getByRole("button", { name: T.send }).click();
    await badr.page.locator(".message-peer", { hasText: "Amal" }).click();
    const thumb = badr.page.locator(".msg-thumb img").first();
    await expect(thumb).toBeVisible();
    await expect(thumb).toHaveAttribute("width", "24");
    await expect(thumb).toHaveAttribute("alt", "A small chart");
    const src = await thumb.getAttribute("src");
    expect(src).toMatch(/^\/api\/v1\/messages\/[0-9a-f-]{36}\/images\//);
    await badr.page.locator(".msg-thumb").first().click();
    await expect(badr.page.locator(".msg-dialog .msg-full")).toBeVisible();
    await badr.page.keyboard.press("Escape");
    await expect(badr.page.locator(".msg-dialog")).toHaveCount(0);
    expect((await cora.page.request.get(src)).status(), "an outsider cannot fetch a DM image").toBe(404);
    expect((await badr.page.request.get(src)).status()).toBe(200);
    await badr.page.setViewportSize({ width: 360, height: 740 });
    await checkAxe(badr.page, `thread ${lang}`);
    await badr.page.goto("/messages");
    await checkAxe(badr.page, `inbox ${lang}`);

    // --- decline is silent for the sender ---
    const coraConv = await startWith(cora, badr);
    await cora.page.goto(`/messages/${coraConv}`);
    await cora.page.getByLabel(T.compose).fill("Hi from Cora");
    await cora.page.getByRole("button", { name: T.send }).click();
    await expect(cora.page.locator(".message-bubble.mine", { hasText: "Hi from Cora" })).toBeVisible();
    await badr.page.goto(`/messages/${coraConv}?tab=requests`);
    await badr.page.getByRole("button", { name: T.decline }).click();
    await expect(badr.page.getByRole("tab", { name: T.requests })).not.toContainText("(");
    await cora.page.getByLabel(T.compose).fill("Please read this");
    await cora.page.getByRole("button", { name: T.send }).click();
    await expect(cora.page.locator(".message-bubble.mine", { hasText: "Please read this" })).toBeVisible();
    await expect(cora.page.locator(".message-bubble.is-failed")).toHaveCount(0);
    await badr.page.goto("/messages?tab=requests");
    await expect(badr.page.locator(".message-peer")).toHaveCount(0);

    // --- block from the thread: both sides lose the conversation ---
    await badr.page.goto(`/messages/${convId}`);
    await badr.page.getByRole("button", { name: T.block, exact: true }).first().click();
    await badr.page.locator(".msg-dialog").getByRole("button", { name: T.block, exact: true }).click();
    await badr.page.waitForURL(/\/messages$/);
    await amal.page.reload();
    await expect(amal.page.getByText("Hello Badr, first message")).toHaveCount(0);
    await amal.page.goto(`/messages/${convId}`);
    await expect(amal.page.getByLabel(T.compose)).toHaveCount(0);

    for (const x of [amal, badr, cora]) await x.ctx.close();
  });
}
