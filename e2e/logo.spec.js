// UI-01 (order 017): the official USAM logo PNG on every page, with
// width/height set and alt "USAM"; it loads in light and dark themes.
import { test, expect } from "@playwright/test";

for (const theme of ["light", "dark"]) {
  test(`official logo on public and auth pages (${theme})`, async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript((t) => {
      localStorage.setItem("usam-lang", "en");
      localStorage.setItem("usam-theme", t);
    }, theme);
    const page = await ctx.newPage();
    for (const url of ["/", "/pricing", "/login", "/signup", "/no-such-page"]) {
      await page.goto(url);
      const logo = page.locator("img.usam-logo[alt=\"USAM\"]").first();
      await expect(logo).toBeVisible();
      await expect(logo).toHaveAttribute("src", /^\/brand\/usam-(navigation-)?logo\.png$/);
      await expect(logo).toHaveAttribute("width", /\d+/);
      await expect(logo).toHaveAttribute("height", /\d+/);
      // The file really loaded (not a broken image).
      expect(await logo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
      // Kept with the run for a visual check of the blend on each theme.
      if (process.env.E2E_DIR) await page.screenshot({ path: `${process.env.E2E_DIR}/logo-${theme}${url.replace(/\W+/g, "-")}.png` });
    }
    await ctx.close();
  });
}
