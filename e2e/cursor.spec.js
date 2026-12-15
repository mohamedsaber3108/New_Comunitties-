// Cursor ring: desktop only, never blocks clicks or selection.
/* global document, window, getComputedStyle */ // only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";

async function open(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    localStorage.setItem("usam-motion-tier", "full");
  });
  const page = await ctx.newPage();
  await page.goto("/");
  return { ctx, page };
}

test("desktop: ring follows, grows on links, hides on inputs", async ({ browser }) => {
  const { ctx, page } = await open(browser, { reducedMotion: "no-preference" });
  const ring = page.getByTestId("cursor-ring");
  await expect(ring).toHaveCount(1);
  await expect(ring).toHaveAttribute("aria-hidden", "true");
  expect(await ring.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");

  await page.mouse.move(200, 200);
  await page.mouse.move(420, 300, { steps: 5 });
  await expect(ring).toHaveClass(/is-on/);
  const t1 = await ring.evaluate((el) => el.style.transform);
  await page.mouse.move(700, 500, { steps: 5 });
  await expect.poll(() => ring.evaluate((el) => el.style.transform)).not.toBe(t1);

  const link = page.locator("main#main a.button").first();
  await link.hover();
  await expect(ring).toHaveClass(/is-link|is-view/);

  await page.goto("/login");
  const input = page.locator("input[type=email], input[type=text], input:not([type])").first();
  await input.waitFor();
  await input.hover();
  await expect(ring).toHaveClass(/is-text/);
  await ctx.close();
});

test("desktop: text stays selectable and links still navigate", async ({ browser }) => {
  const { ctx, page } = await open(browser, { reducedMotion: "no-preference" });
  // main#main is the app (the first-paint shell has no id).
  const p = page.locator("main#main p").first();
  await p.waitFor();
  const box = await p.boundingBox();
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + Math.min(box.width - 2, 200), box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  const len = await page.evaluate(() => window.getSelection().toString().length);
  expect(len).toBeGreaterThan(0);

  const nav = page.locator("header a[href^='/']:not([href='/'])").first();
  const href = await nav.getAttribute("href");
  await nav.click();
  await expect(page).toHaveURL(new RegExp(href.replace(/[?#].*/, "")));
  await ctx.close();
});

test("reduced motion: no ring", async ({ browser }) => {
  const { ctx, page } = await open(browser, { reducedMotion: "reduce" });
  await expect(page.getByTestId("cursor-ring")).toHaveCount(0);
  await ctx.close();
});

test("touch 390px: no ring", async ({ browser }) => {
  const { ctx, page } = await open(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "no-preference",
  });
  await expect(page.getByTestId("cursor-ring")).toHaveCount(0);
  expect(await page.evaluate(() => document.querySelectorAll(".cursor-ring").length)).toBe(0);
  await ctx.close();
});
