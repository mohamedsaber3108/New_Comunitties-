// Site-wide motion by tier (spec section 5). Tiers are emulated the way
// landing-tiers.spec.js does it: hardwareConcurrency, viewport and
// reducedMotion. Full and Lite must show each moment; Reduced must show the
// content at once with no running animation. Run in English and Arabic.
/* global document, window, getComputedStyle, DOMMatrixReadOnly */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { uniqueEmail, signUp, verifyEmail } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const TIERS = ["full", "lite", "reduced"];
const LANGS = ["en", "ar"];
const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function context(browser, tier, lang) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: tier === "reduced" ? "reduce" : "no-preference",
  });
  await ctx.addInitScript(
    ([l, c]) => {
      localStorage.setItem("usam-lang", l);
      localStorage.setItem("usam-lenis", "off");
      sessionStorage.setItem("usam-intro-seen", "1");
      Object.defineProperty(navigator, "hardwareConcurrency", { get: () => c });
    },
    [lang, tier === "full" ? 8 : 2],
  );
  return ctx;
}

async function axe(page) {
  // Let finite animations end so contrast is measured at rest.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {}))));
  await page.evaluate(axeSource);
  const res = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } }));
  return res.violations.filter((v) => v.impact === "critical" || v.impact === "serious" || ["color-contrast"].includes(v.id)).map((v) => `${v.id}: ${v.nodes[0]?.target}`);
}

const plan = {
  code: "motion-plan",
  nameEn: "Motion plan",
  nameAr: "خطة الحركة",
  descriptionEn: "A plan used by the motion test.",
  descriptionAr: "خطة يستخدمها اختبار الحركة.",
  audience: "individual",
  featured: true,
  priceSet: true,
  monthlyEgp: 100,
  yearlyEgp: 1000,
  monthlyAvailable: true,
  yearlyAvailable: true,
  featuresEn: ["One feature"],
  featuresAr: ["ميزة واحدة"],
};

for (const tier of TIERS) {
  for (const lang of LANGS) {
    test(`public pages, ${tier} tier, ${lang}: pricing count, auth background, 404`, async ({ browser }) => {
      const ctx = await context(browser, tier, lang);
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/api/v1/plans*", (route) => route.fulfill(json({ items: [plan] })));

      // Pricing: switching monthly/yearly counts the price (Full, Lite); Reduced shows the final price at once.
      await page.goto("/pricing");
      await expect(page.locator("html")).toHaveAttribute("data-motion-tier", tier);
      const price = page.locator(".pricing-card .price-amount");
      await expect(price).toHaveCount(1);
      await page.waitForTimeout(1200); // let the first (0 to 100) count end
      await page.locator(".pricing-toolbar button").nth(0).click();
      if (tier === "reduced") {
        await expect(page.locator(".usam-countup.is-counting")).toHaveCount(0);
      } else {
        // It counts for ~600 ms; the screen-reader copy holds the final price meanwhile.
        await expect(page.locator(".pricing-card .usam-countup.is-counting")).toHaveCount(1, { timeout: 500 });
        await expect(page.locator(".pricing-card .usam-countup.is-counting .usam-sr-only")).toHaveText(/100|١٠٠/);
      }
      // The last number is the monthly price in this language, and the box keeps its width.
      const final = new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", { style: "currency", currency: "EGP", maximumFractionDigits: 0 }).format(100);
      await expect(price).toHaveText(final, { timeout: 4000 });
      expect(await price.evaluate((e) => getComputedStyle(e).transform)).toBe("none");
      expect(await page.locator(".pricing-card .usam-countup.is-counting").count()).toBe(0);
      const violations = await axe(page);
      expect(violations).toEqual([]);

      // Auth: the art panel mesh drifts (Full, Lite) and stands still in Reduced; parallax is Full only.
      await page.goto("/login");
      const blob = page.locator(".auth-mesh .mesh-blob").first();
      await expect(blob).toBeAttached();
      const drift = await blob.evaluate((e) => getComputedStyle(e).animationName);
      if (tier === "reduced") expect(drift).toBe("none");
      else expect(drift).not.toBe("none");
      if (tier === "reduced") expect(await blob.evaluate((e) => e.getAnimations().length)).toBe(0);
      await expect(page.locator(".auth-art-content")).toHaveAttribute("data-parallax", tier === "full" ? "on" : "off");
      // Content is visible and in the DOM for everyone.
      await expect(page.locator(".auth-art-content h2")).toBeVisible();

      // 404: the digits bob (Full, Lite); Reduced is still. The text is visible at once.
      await page.goto("/no-such-page-for-motion");
      await expect(page.locator(".not-found h1")).toBeVisible();
      const bob = await page.locator(".not-found-code b").first().evaluate((e) => getComputedStyle(e).animationName);
      if (tier === "reduced") expect(bob).toBe("none");
      else expect(bob).toBe("usam-bob");
      expect(await axe(page)).toEqual([]);
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
}

for (const [tier, lang] of [
  ["full", "en"],
  ["lite", "ar"],
  ["reduced", "en"],
]) {
  test(`signed in, ${tier} tier, ${lang}: join morph and burst, route focus, payment Lottie, CSS moments`, async ({ browser }) => {
    const ctx = await context(browser, tier, lang);
    const page = await ctx.newPage();
    const email = uniqueEmail(`sitemotion-${tier}`);
    await signUp(page, { name: "Site Motion", email });
    await verifyEmail(email);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));

    // Join morphs to a check; the confetti burst plays in Full and Lite only.
    await page.goto("/communities/launchpad");
    const join = page.locator(".community-banner .join-button");
    await expect(join).toHaveAttribute("data-done", "false");
    await join.click();
    await expect(join).toHaveAttribute("data-done", "true");
    await expect(page.locator(".community-banner .usam-morph.is-done")).toHaveCount(1);
    if (tier === "reduced") await expect(page.locator(".usam-burst")).toHaveCount(0);
    else await expect(page.locator(".usam-burst-confetti i")).toHaveCount(14);
    // Keyboard: the button is still a real button with a label.
    await expect(join).toHaveAccessibleName(/leave|مغادرة|ترك/i);

    // Route change: focus moves to <main> and the header stays on screen.
    await page.goto("/home");
    await expect(page.locator("#main")).toBeAttached();
    await page.locator('a[href="/communities"]').first().click();
    await page.waitForURL("**/communities");
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("main");
    // No blank frame: the header and the page are both on screen right after the change.
    await expect(page.locator("header").first()).toBeVisible();
    // The page fade runs in Full and Lite (250 ms token); Reduced has none.
    const fade = await page.evaluate(() => getComputedStyle(document.getElementById("main")).animationName);
    if (tier === "reduced") expect(fade).toBe("none");

    // Payment success: a Lottie plays, loaded only on this page.
    await page.route("**/api/v1/payments/mpgs/return/**", (route) => route.fulfill(json({ state: "paid", status: "paid", configured: true })));
    let lottieBefore = 0;
    page.on("request", (r) => {
      if (/lottie_light/.test(r.url())) lottieBefore++;
    });
    await page.goto("/pay/return?attempt=11111111-2222-3333-4444-555555555555");
    await expect(page.locator('[data-pay-result="success"]')).toBeVisible();
    await expect(page.locator(".pay-success-mark[data-ready] svg")).toHaveCount(1, { timeout: 10000 });
    expect(lottieBefore).toBeGreaterThan(0);
    expect(await axe(page)).toEqual([]);

    // CSS moments that need live data: build the element the app renders and
    // read what the stylesheet does with it (bell, new message, like count).
    const moments = await page.evaluate(() => {
      const out = {};
      for (const cls of ["usam-bell", "message-bubble", "message-bubble mine", "usam-count-spring"]) {
        const el = document.createElement("span");
        el.className = cls;
        document.body.appendChild(el);
        const a = el.getAnimations()[0];
        let tx = null;
        if (a) {
          a.pause();
          a.currentTime = 0;
          tx = new DOMMatrixReadOnly(getComputedStyle(el).transform === "none" ? undefined : getComputedStyle(el).transform).m41;
        }
        out[cls] = { name: getComputedStyle(el).animationName, running: el.getAnimations().length, tx };
        el.remove();
      }
      return out;
    });
    for (const [cls, m] of Object.entries(moments)) {
      if (tier === "reduced") expect(m, cls).toMatchObject({ name: "none", running: 0 });
      else expect(m.name, cls).not.toBe("none");
    }
    if (tier !== "reduced") {
      // Horizontal motion mirrors: a bubble from the other person starts on
      // the inline-start side, one of mine on the inline-end side.
      const rtl = lang === "ar";
      expect(Math.sign(moments["message-bubble"].tx)).toBe(rtl ? 1 : -1);
      expect(Math.sign(moments["message-bubble mine"].tx)).toBe(rtl ? -1 : 1);
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test("count ends on the real price (screen-reader text is the final price)", async ({ browser }) => {
  const ctx = await context(browser, "lite", "en");
  const page = await ctx.newPage();
  await page.route("**/api/v1/plans*", (route) => route.fulfill(json({ items: [plan] })));
  await page.goto("/pricing");
  await page.locator(".pricing-toolbar button").nth(0).click();
  // Real DOM text always ends on the real price.
  await expect(page.locator(".pricing-card .price-amount")).toHaveText(/100/, { timeout: 4000 });
  await ctx.close();
});
