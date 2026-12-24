// Page files load per route. A page file that cannot load (a deploy removed
// it while the tab was open) reloads the tab once, then shows a friendly
// "Reload" screen inside the layout instead of a blank app.
import { test, expect } from "@playwright/test";

test("the entry script does not carry the page files; /pricing loads only its own", async ({ page }) => {
  const scripts = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".js")) scripts.push(new URL(r.url()).pathname);
  });
  await page.goto("/pricing");
  await expect(page.locator("main h1")).toBeVisible();
  const names = scripts.map((s) => s.split("/").pop());
  expect(names.some((n) => n.startsWith("pricing-"))).toBe(true);
  for (const other of ["checkout-", "settings-", "feed-", "messages-", "admin-", "HeroGL-", "lottie_light-"]) {
    expect(names.some((n) => n.startsWith(other)), `${other} must not load on /pricing`).toBe(false);
  }
});

test("a missing page file reloads once, then shows Reload (Arabic and English) with the header kept", async ({ page }) => {
  let documentLoads = 0;
  page.on("request", (r) => {
    if (r.resourceType() === "document") documentLoads++;
  });
  await page.route(/\/assets\/pricing-[^/]+\.js$/, (route) => route.abort());
  await page.goto("/pricing");
  const crash = page.locator(".page-crash");
  await expect(crash).toBeVisible();
  await expect(crash.getByRole("button", { name: "أعد التحميل" })).toBeVisible();
  await expect(crash).toContainText("يتوفر إصدار جديد");
  await expect(crash).not.toContainText(/server|الخادم/i);
  await expect(page.locator("header.site-header")).toBeVisible();
  expect(documentLoads).toBe(2); // the first load plus exactly one reload
  await page.evaluate(() => localStorage.setItem("usam-lang", "en"));
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await expect(page.locator(".page-crash")).toContainText("A new version of the site is available.");
  await expect(page.locator(".page-crash").getByRole("button", { name: "Reload" })).toBeVisible();
});
