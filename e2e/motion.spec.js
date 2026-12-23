// FE-05 (COM-FE-02): shared-kit motion tokens are loaded, pages fade in on
// every client-side page change, the side panel slides in, and reduced
// motion turns every duration down to 0.01ms.
/* global document, window, getComputedStyle */ // only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

const en = (ctx) => ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
const seconds = (v) => (v.endsWith("ms") ? parseFloat(v) / 1000 : parseFloat(v));

test("motion tokens load and a page change fades the page in", async ({ browser }) => {
  const ctx = await browser.newContext();
  await en(ctx);
  const page = await ctx.newPage();
  // Not "/": the landing first paints from the static shell, with no fade.
  await page.goto("/about");
  const root = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      hover: s.getPropertyValue("--usam-motion-duration-hover").trim(),
      fade: s.getPropertyValue("--usam-motion-duration-page-fade").trim(),
      drawer: s.getPropertyValue("--usam-motion-easing-drawer").trim(),
    };
  });
  // The build minifies values (160ms -> .16s), so compare numbers.
  expect(seconds(root.hover)).toBeCloseTo(0.16, 3);
  expect(seconds(root.fade)).toBeCloseTo(0.25, 3);
  expect(root.drawer.replace(/\s|0(?=\.)/g, "")).toBe("cubic-bezier(.32,.72,0,1)");
  const main = page.locator("main#main");
  await expect(main).toHaveClass(/page-fade/);
  expect(await main.evaluate((m) => getComputedStyle(m).animationName)).toBe("usam-fade-in");
  expect(seconds(await main.evaluate((m) => getComputedStyle(m).animationDuration))).toBeCloseTo(0.25, 3);

  // A client-side page change (no reload) restarts the fade.
  await page.evaluate(() => {
    window.__noReload = true;
    window.__fades = 0;
    // On the document (capture), not on the current <main>: a page change may swap the
    // <main> element itself (route layouts), and the new one must still fade in once.
    document.addEventListener(
      "animationstart",
      (e) => {
        if (e.target.id === "main" && e.animationName === "usam-fade-in") window.__fades++;
      },
      true,
    );
  });
  await page.locator("header a[href=\"/pricing\"]").first().click();
  await expect(page).toHaveURL(/\/pricing$/);
  expect(await page.evaluate(() => window.__noReload)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__fades)).toBe(1);
  // Motion PR 1: a client-side page change also rises 8px.
  await expect(main).toHaveClass(/page-rise/);
  expect(await main.evaluate((m) => getComputedStyle(m).animationName)).toBe("usam-fade-in, usam-page-rise");
  // After the fade, main keeps no opacity fill (no lasting stacking context).
  await expect.poll(() => main.evaluate((m) => getComputedStyle(m).opacity)).toBe("1");
  expect(await main.evaluate((m) => getComputedStyle(m).animationFillMode)).toBe("backwards, backwards");

  // Hover uses the token.
  const btn = page.locator(".button").first();
  expect(seconds(await btn.evaluate((b) => getComputedStyle(b).transitionDuration.split(",")[0].trim()))).toBeCloseTo(0.16, 3);
  if (process.env.E2E_DIR) await page.screenshot({ path: `${process.env.E2E_DIR}/motion-pricing.png` });
  await ctx.close();
});

test("reduced motion turns the fade and hover down to 0.01ms", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  await en(ctx);
  const page = await ctx.newPage();
  // Not "/": the landing first paints from the static shell, with no fade.
  await page.goto("/about");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--usam-motion-duration-page-fade").trim()).then(seconds)).toBeLessThan(0.001);
  const main = page.locator("main#main");
  await expect(main).toHaveClass(/page-fade/);
  expect(seconds(await main.evaluate((m) => getComputedStyle(m).animationDuration))).toBeLessThan(0.001);
  const btn = page.locator(".button").first();
  expect(seconds(await btn.evaluate((b) => getComputedStyle(b).transitionDuration.split(",")[0].trim()))).toBeLessThan(0.001);
  await ctx.close();
});

// The side panel (here the admin reason dialog, same .perk-apply-panel as the
// perk form): the form slides in from the inline end (mirrored in Arabic),
// the scrim fades, and the phone drawer uses the drawer curve. English runs
// with motion, Arabic with reduced motion.
test("side panel slides from the inline end, mirrored in Arabic; drawer curve; reduced motion", async ({ browser }) => {
  test.setTimeout(150_000);
  const mctx = await browser.newContext();
  await en(mctx);
  const m = await mctx.newPage();
  const memail = uniqueEmail("motion-member");
  await signUp(m, { name: "Motion Member", email: memail });
  await verifyEmail(memail);
  await m.goto("/checkout/plus?cycle=monthly");
  await m.getByRole("checkbox").check();
  await m.getByRole("button", { name: /continue to payment/i }).click();
  await m.waitForURL("**/billing");
  await mctx.close();

  for (const [lang, slide, reduce] of [["en", "usam-slide-in-end", false], ["ar", "usam-slide-in-end-rtl", true]]) {
    const ctx = await browser.newContext(reduce ? { reducedMotion: "reduce" } : {});
    await en(ctx);
    const page = await ctx.newPage();
    const email = uniqueEmail(`motion-admin-${lang}`);
    await signUp(page, { name: "Motion Admin", email });
    await verifyEmail(email);
    await makeAdmin(email, "admin");
    // Sign-up runs in English (its labels); then switch to the test language.
    await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
    await page.goto("/admin/billing");
    // The member's pending-payment row: its last button is "Request activation".
    await page.locator("tbody tr", { hasText: "Motion Member" }).first().locator("button").last().click();
    const form = page.locator(".perk-apply-panel > form");
    const scrim = page.locator(".perk-apply-panel > .perk-panel-scrim");
    await expect(form).toBeVisible();
    expect(await form.evaluate((f) => getComputedStyle(f).animationName)).toBe(slide);
    expect(await scrim.evaluate((s) => getComputedStyle(s).animationName)).toBe("usam-fade-in");
    const formDur = seconds(await form.evaluate((f) => getComputedStyle(f).animationDuration));
    const scrimDur = seconds(await scrim.evaluate((s) => getComputedStyle(s).animationDuration));
    if (reduce) {
      expect(formDur).toBeLessThan(0.001);
      expect(scrimDur).toBeLessThan(0.001);
    } else {
      expect(formDur).toBeCloseTo(0.2, 3);
      expect(scrimDur).toBeCloseTo(0.2, 3);
    }
    if (process.env.E2E_DIR) await page.screenshot({ path: `${process.env.E2E_DIR}/motion-panel-${lang}.png` });
    await page.keyboard.press("Escape");

    // Phone drawer: the drawer curve, 250 ms (0.01 ms when reduced).
    await page.setViewportSize({ width: 360, height: 760 });
    const side = page.locator(".sidebar");
    expect(await side.evaluate((s) => getComputedStyle(s).transitionTimingFunction)).toBe("cubic-bezier(0.32, 0.72, 0, 1)");
    const sideDur = seconds(await side.evaluate((s) => getComputedStyle(s).transitionDuration));
    if (reduce) expect(sideDur).toBeLessThan(0.001);
    else expect(sideDur).toBeCloseTo(0.25, 3);
    await ctx.close();
  }
});
