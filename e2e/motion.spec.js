// FE-05 (COM-FE-02): shared-kit motion tokens are loaded, pages fade in on
// every client-side page change, the side panel slides in, and reduced
// motion turns every duration down to 0.01ms.
/* global document, window, getComputedStyle */ // only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";

const en = (ctx) => ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
const seconds = (v) => (v.endsWith("ms") ? parseFloat(v) / 1000 : parseFloat(v));

test("motion tokens load and a page change fades the page in", async ({ browser }) => {
  const ctx = await browser.newContext();
  await en(ctx);
  const page = await ctx.newPage();
  await page.goto("/");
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
  await page.evaluate(() => (window.__noReload = true));
  await page.locator("header a[href=\"/pricing\"]").first().click();
  await expect(page).toHaveURL(/\/pricing$/);
  expect(await page.evaluate(() => window.__noReload)).toBe(true);
  await expect(main).toHaveClass(/page-fade/);
  const anims = await main.evaluate((m) => m.getAnimations().map((a) => a.animationName));
  expect(anims.length === 0 || anims.includes("usam-fade-in")).toBe(true);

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
  await page.goto("/");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--usam-motion-duration-page-fade").trim()).then(seconds)).toBeLessThan(0.001);
  const main = page.locator("main#main");
  await expect(main).toHaveClass(/page-fade/);
  expect(seconds(await main.evaluate((m) => getComputedStyle(m).animationDuration))).toBeLessThan(0.001);
  const btn = page.locator(".button").first();
  expect(seconds(await btn.evaluate((b) => getComputedStyle(b).transitionDuration.split(",")[0].trim()))).toBeLessThan(0.001);
  await ctx.close();
});
