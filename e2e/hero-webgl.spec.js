// Landing hero WebGL layer: loads after first paint on capable desktops and
// fades in over the CSS mesh; never loads under reduced motion, on low-end
// devices or on narrow screens, where the CSS mesh stays.
/* global document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";

async function open(browser, { tier = "full", ...opts } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  await ctx.addInitScript((t) => {
    localStorage.setItem("usam-lang", "en");
    localStorage.setItem("usam-motion-tier", t);
  }, tier);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  return { ctx, page, errors };
}
const hasWebGL = (page) =>
  page.evaluate(() => {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  });

test("desktop: the WebGL layer loads after first paint and the hero stays usable", async ({ browser }) => {
  const { ctx, page, errors } = await open(browser);
  // The hero is usable before the layer arrives.
  await page.locator("main#main .hero-actions .button-accent").click({ trial: true, timeout: 1000 });
  if (await hasWebGL(page)) {
    await expect(page.locator(".hero-gl canvas")).toHaveCount(1, { timeout: 10000 });
    await expect(page.locator(".hero-scene")).toHaveClass(/gl-on/, { timeout: 10000 });
    await expect(page.locator(".hero-gl")).toHaveAttribute("aria-hidden", "true");
  }
  // The CSS mesh is always there underneath.
  await expect(page.locator(".hero-mesh .mesh-grain")).toHaveCount(1);
  await page.locator("main#main .hero-actions .button-accent").click({ trial: true });
  expect(errors).toEqual([]);
  await ctx.close();
});

for (const [name, opts] of [
  ["reduced motion", { reducedMotion: "reduce" }],
  ["low-end device", { tier: "low" }],
  ["narrow screen", { viewport: { width: 390, height: 844 } }],
]) {
  test(`no WebGL layer: ${name}`, async ({ browser }) => {
    const { ctx, page } = await open(browser, opts);
    await page.waitForTimeout(3000);
    await expect(page.locator(".hero-gl")).toHaveCount(0);
    await expect(page.locator(".hero-mesh .mesh-blob")).toHaveCount(3);
    await ctx.close();
  });
}
