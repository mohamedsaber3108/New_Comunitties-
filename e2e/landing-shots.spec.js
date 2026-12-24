// Visual check of the landing: three tiers x Arabic/English x five widths.
// Runs only when SHOTS_DIR is set (it writes PNG files there).
/* global document */ // only inside evaluate() callbacks
import { test } from "@playwright/test";

const DIR = process.env.SHOTS_DIR;
const WIDTHS = [360, 800, 1024, 1280, 1536];

test.skip(!DIR, "set SHOTS_DIR to take screenshots");
test.setTimeout(240_000);

for (const tier of ["full", "lite", "reduced"]) {
  for (const lang of ["ar", "en"]) {
    test(`shots ${tier} ${lang}`, async ({ browser }) => {
      for (const width of WIDTHS) {
        // Full needs a wide viewport; narrower widths are Lite by design.
        const ctx = await browser.newContext({
          viewport: { width, height: 900 },
          reducedMotion: tier === "reduced" ? "reduce" : "no-preference",
        });
        await ctx.addInitScript(
          ([l, c]) => {
            localStorage.setItem("usam-lang", l);
            localStorage.setItem("usam-lenis", "off");
            Object.defineProperty(navigator, "hardwareConcurrency", { get: () => c });
          },
          [lang, tier === "full" ? 8 : 2],
        );
        const page = await ctx.newPage();
        await page.goto("/");
        await page.locator(".landing-stats").waitFor({ state: "attached" });
        await page.waitForTimeout(2500);
        // Show every reveal, then take the whole page.
        await page.evaluate(() => document.querySelectorAll("[data-reveal]").forEach((e) => e.setAttribute("data-revealed", "")));
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${DIR}/${tier}-${lang}-${width}.png`, fullPage: true });
        await ctx.close();
      }
    });
  }
}
