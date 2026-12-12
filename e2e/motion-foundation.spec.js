// Motion PR 1 (foundation): the landing works at once, with and without
// reduced motion, in Arabic (RTL) and English (LTR), with no console errors.
// The lazy motion feature chunk must not delay or hide content.
/* global document, getComputedStyle */ // only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";

for (const lang of ["en", "ar"]) {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    test(`landing ready, ${lang}, ${reducedMotion}`, async ({ browser }) => {
      const ctx = await browser.newContext({ reducedMotion });
      await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.goto("/");

      // Direction follows the language.
      const dir = await page.evaluate(() => document.documentElement.dir);
      expect(dir).toBe(lang === "ar" ? "rtl" : "ltr");

      // The hero heading and its CTAs show within 1s. The old hero still
      // rises in, so the click check waits for it; the hero PR tightens
      // this to clickable within 1s.
      const h1 = page.locator("main h1").first();
      await expect(h1).toBeVisible({ timeout: 1000 });
      const cta = page.locator(".hero-actions a, .hero-actions button").first();
      await expect(cta).toBeVisible({ timeout: 1000 });
      await cta.click({ trial: true });

      // Content is fully opaque once the page settles.
      await expect.poll(() => h1.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");

      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
}
