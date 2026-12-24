// UI-01 (order 017): the official USAM logo PNG on every page, with
// width/height set and alt "USAM"; it loads in light and dark themes.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail } from "./helpers.js";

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
      await expect(logo).toHaveAttribute("src", /^\/brand\/usam-(navigation-)?logo\.webp$/);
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

// Signed-in app shell: the sidebar logo (desktop) and the mobile drawer, both
// themes. Screenshots go to $E2E_DIR for the visual check.
for (const theme of ["light", "dark"]) {
  test(`official logo in the app sidebar and mobile drawer (${theme})`, async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript((t) => {
      localStorage.setItem("usam-lang", "en");
      localStorage.setItem("usam-theme", t);
    }, theme);
    const page = await ctx.newPage();
    const email = uniqueEmail(`logo-${theme}`);
    await signUp(page, { name: "Logo Tester", email });
    await verifyEmail(email);
    await page.goto("/home");
    const side = page.locator(".sidebar img.usam-logo[alt=\"USAM\"]");
    await expect(side).toBeVisible();
    expect(await side.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
    if (process.env.E2E_DIR) {
      await page.screenshot({ path: `${process.env.E2E_DIR}/logo-${theme}-app.png` });
      await page.locator(".sidebar .sidebar-logo").screenshot({ path: `${process.env.E2E_DIR}/logo-${theme}-sidebar-zoom.png`, scale: "device" });
    }
    // Mobile: open the drawer and check the logo there too.
    await page.setViewportSize({ width: 360, height: 760 });
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.locator(".sidebar.open img.usam-logo")).toBeVisible();
    if (process.env.E2E_DIR) await page.screenshot({ path: `${process.env.E2E_DIR}/logo-${theme}-drawer.png` });
    // Footer (dark in both themes) on a public page.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/about");
    const foot = page.locator(".footer img.usam-logo");
    await foot.scrollIntoViewIfNeeded();
    await expect(foot).toBeVisible();
    if (process.env.E2E_DIR) await foot.screenshot({ path: `${process.env.E2E_DIR}/logo-${theme}-footer-zoom.png` });
    await ctx.close();
  });
}
