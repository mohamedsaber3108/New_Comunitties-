// FE-08 (COM-FE-05): the landing intro. About 5 s, plays once per tab
// session, can be skipped, the headline is never hidden, and it never plays
// under reduced motion. Screenshots go to $E2E_DIR.
/* global getComputedStyle, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";

const shot = (page, name) => (process.env.E2E_DIR ? page.screenshot({ path: `${process.env.E2E_DIR}/intro-${name}.png` }) : null);
const secs = (v) => (v.endsWith("ms") ? parseFloat(v) / 1000 : parseFloat(v));

async function open(browser, lang, opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  const page = await ctx.newPage();
  await page.goto("/");
  return { ctx, page, hero: page.locator("section.hero") };
}

test("intro plays on the first visit, keeps the headline visible, ends by itself, and not again this session", async ({ browser }) => {
  const { ctx, page, hero } = await open(browser, "en");
  await expect(hero).toHaveClass(/\bintro\b/);
  await expect(page.getByRole("button", { name: "Skip intro" })).toBeVisible();
  // The headline is never hidden (only rises), so it paints at once.
  expect(await page.locator(".hero h1").evaluate((h) => getComputedStyle(h).opacity)).toBe("1");
  // The last chip waits until 3.6 s into the 5 s intro.
  expect(secs(await page.locator(".chip-d").evaluate((c) => getComputedStyle(c).animationDelay))).toBeCloseTo(3.6, 2);
  if (process.env.E2E_DIR) {
    await page.waitForTimeout(900);
    await shot(page, "en-1s");
    await page.waitForTimeout(1600);
    await shot(page, "en-2.5s");
  }
  await expect(hero).not.toHaveClass(/\bintro\b/, { timeout: 6000 });
  await expect(page.getByRole("button", { name: "Skip intro" })).toHaveCount(0);
  await shot(page, "en-end");
  await page.reload();
  await expect(page.locator(".hero h1")).toBeVisible();
  await expect(hero).not.toHaveClass(/\bintro\b/);
  await ctx.close();
});

test("Skip ends the intro at once, with every chip in place (Arabic, button at the inline end)", async ({ browser }) => {
  const { ctx, page, hero } = await open(browser, "ar");
  const skip = page.getByRole("button", { name: "تخطي المقدمة" });
  await expect(skip).toBeVisible();
  // RTL: the inline end is the left side of the hero.
  const [b, h] = [await skip.boundingBox(), await hero.boundingBox()];
  expect(b.x + b.width / 2).toBeLessThan(h.x + h.width / 2);
  // Above the fold at 1280x720.
  expect(b.y + b.height).toBeLessThan(720);
  await shot(page, "ar-skip");
  await skip.click();
  await expect(hero).not.toHaveClass(/\bintro\b/);
  await expect(skip).toHaveCount(0);
  for (const c of [".chip-a", ".chip-b", ".chip-c", ".chip-d"]) {
    expect(await page.locator(c).evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    expect(await page.locator(c).evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  }
  await ctx.close();
});

test("keyboard: Tab reaches Skip, Enter ends the intro, focus moves to the first hero action", async ({ browser }) => {
  const { ctx, page, hero } = await open(browser, "en");
  const skip = page.getByRole("button", { name: "Skip intro" });
  await expect(skip).toBeVisible();
  for (let i = 0; i < 40 && !(await skip.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(hero).not.toHaveClass(/\bintro\b/);
  await expect(page.locator(".hero-actions a").first()).toBeFocused();
  await ctx.close();
});

test("Esc ends the intro like Skip; the curve is the shared-kit easing", async ({ browser }) => {
  const { ctx, page, hero } = await open(browser, "en");
  await expect(hero).toHaveClass(/\bintro\b/);
  expect(await page.locator(".chip-a").evaluate((c) => getComputedStyle(c).animationTimingFunction)).toBe("cubic-bezier(0.22, 1, 0.36, 1)");
  expect(secs(await page.locator(".chip-d").evaluate((c) => getComputedStyle(c).animationDelay))).toBeCloseTo(3.6, 2);
  await page.keyboard.press("Escape");
  await expect(hero).not.toHaveClass(/\bintro\b/);
  await expect(page.getByRole("button", { name: "Skip intro" })).toHaveCount(0);
  expect(await page.locator(".chip-d").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await ctx.close();
});

test("focus: moved to the first hero action only if Skip has focus when the timer ends", async ({ browser }) => {
  // Skip focused at the end -> focus goes to the first hero action.
  let { ctx, page, hero } = await open(browser, "en");
  await page.getByRole("button", { name: "Skip intro" }).focus();
  await expect(hero).not.toHaveClass(/\bintro\b/, { timeout: 8000 });
  await expect(page.locator(".hero-actions a").first()).toBeFocused();
  await ctx.close();
  // Skip focused, then the user clicks empty page -> focus is left alone.
  ({ ctx, page, hero } = await open(browser, "en"));
  await page.getByRole("button", { name: "Skip intro" }).focus();
  await page.mouse.click(5, 400);
  await expect(hero).not.toHaveClass(/\bintro\b/, { timeout: 8000 });
  await expect(page.locator(".hero-actions a").first()).not.toBeFocused();
  await ctx.close();
});

test("reduced motion: no intro and no Skip button", async ({ browser }) => {
  const { ctx, page, hero } = await open(browser, "en", { reducedMotion: "reduce" });
  await expect(page.locator(".hero h1")).toBeVisible();
  await expect(hero).not.toHaveClass(/\bintro\b/);
  await expect(page.getByRole("button", { name: "Skip intro" })).toHaveCount(0);
  expect(await page.locator(".chip-d").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await ctx.close();
});
