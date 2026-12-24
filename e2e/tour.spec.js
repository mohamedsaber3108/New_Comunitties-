// COM-FE-06b (FE-10): first-run tour. 3 steps, once per signed-in member,
// seen flag in localStorage per user id, never on admin pages or signed out.
/* global document, window */ // only inside browser callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, logIn, makeAdmin, verifyEmail, useEnglish } from "./helpers.js";

const tour = (page) => page.getByTestId("tour");

async function newMember(browser, { lang = "en", theme = "", ...opts } = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  // Set before the first page load, so the app starts in that theme.
  if (theme) await ctx.addInitScript((th) => localStorage.setItem("usam-theme", th), theme);
  const page = await ctx.newPage();
  const email = uniqueEmail("tour");
  await signUp(page, { name: "Tour Member", email, keepTour: true });
  await verifyEmail(email);
  // The /welcome wizard comes before the tour and holds it back while it is pending: skip it, so
  // these tests keep covering the tour itself (the ordering has its own test in welcome.spec.js).
  const skipped = await page.request.post("/api/v1/me/onboarding/skip");
  expect(skipped.ok()).toBe(true);
  await page.reload();
  return { ctx, page, email };
}

test("new member sees step 1, goes Next, Next, Done, and reload shows no tour", async ({ browser }) => {
  const { ctx, page } = await newMember(browser);
  await expect(tour(page)).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Join a community" });
  await expect(dialog).toBeVisible();
  await expect(tour(page)).toContainText("Step 1 of 3");
  // Focus moved into the dialog.
  await expect(tour(page).getByRole("button", { name: "Next" })).toBeFocused();
  await expect(tour(page).getByRole("button", { name: "Back" })).toHaveCount(0);
  await tour(page).getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("dialog", { name: "Write a post" })).toBeVisible();
  await expect(tour(page)).toContainText("Step 2 of 3");
  await tour(page).getByRole("button", { name: "Back" }).click();
  await expect(tour(page)).toContainText("Step 1 of 3");
  await tour(page).getByRole("button", { name: "Next" }).click();
  await tour(page).getByRole("button", { name: "Next" }).click();
  await expect(tour(page)).toContainText("Step 3 of 3");
  await expect(tour(page).getByRole("button", { name: "Next" })).toHaveCount(0);
  await tour(page).getByRole("button", { name: "Done" }).click();
  await expect(tour(page)).toHaveCount(0);
  await page.reload();
  await page.locator("main").waitFor();
  await expect(tour(page)).toHaveCount(0);
  await ctx.close();
});

test("Skip closes the tour and reload shows none; Tab stays inside; the page behind is inert; the seen key holds the user id", async ({ browser }) => {
  const { ctx, page } = await newMember(browser);
  // The tour opens after the member loads; wait for it, or Tab hits the page.
  await expect(tour(page)).toBeVisible();
  // The page behind cannot be reached while the tour is open.
  await expect(page.locator("main")).toHaveJSProperty("inert", true);
  await expect(page.locator("header").first()).toHaveJSProperty("inert", true);
  const me = await page.request.fetch("/api/v1/me");
  const id = (await me.json()).user.id;
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  const skip = tour(page).getByRole("button", { name: "Skip" });
  // Tab many times: focus never leaves the dialog.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement.closest("[data-testid=tour]"))).toBe(true);
  }
  await skip.click();
  await expect(tour(page)).toHaveCount(0);
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  expect(await page.evaluate((k) => localStorage.getItem(k), `usam-tour-seen-${id}`)).toBe("1");
  await page.reload();
  await page.locator("main").waitFor();
  await expect(tour(page)).toHaveCount(0);
  await ctx.close();
});

test("Esc closes the tour and it stays closed", async ({ browser }) => {
  const { ctx, page } = await newMember(browser);
  await expect(tour(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tour(page)).toHaveCount(0);
  await page.reload();
  await page.locator("main").waitFor();
  await expect(tour(page)).toHaveCount(0);
  await ctx.close();
});

test("Help: Show the tour again opens it, and signed-out visitors have no button", async ({ browser }) => {
  const { ctx, page } = await newMember(browser);
  await page.keyboard.press("Escape");
  await page.goto("/help");
  await page.getByRole("button", { name: "Show the tour again" }).click();
  await expect(tour(page)).toContainText("Step 1 of 3");
  await page.keyboard.press("Escape");
  await expect(tour(page)).toHaveCount(0);
  // Focus goes back to the button that opened it.
  await expect(page.getByRole("button", { name: "Show the tour again" })).toBeFocused();
  await ctx.close();

  const out = await browser.newContext();
  await useEnglish(out);
  const anon = await out.newPage();
  await anon.goto("/help");
  await anon.getByRole("heading", { level: 1 }).waitFor();
  await expect(anon.getByRole("button", { name: "Show the tour again" })).toHaveCount(0);
  await expect(tour(anon)).toHaveCount(0);
  await out.close();
});

test("never on admin pages", async ({ browser }) => {
  const { ctx, page, email } = await newMember(browser);
  await makeAdmin(email, "admin");
  await page.goto("/admin");
  await page.locator("h1:visible, h2:visible").first().waitFor();
  await expect(tour(page)).toHaveCount(0);
  await ctx.close();
});

test("Arabic text and RTL, at 320 px, dark theme", async ({ browser }) => {
  const { ctx, page } = await newMember(browser, { lang: "ar", theme: "dark", viewport: { width: 320, height: 640 } });
  await expect(tour(page)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("dialog", { name: "انضم إلى مجتمع" })).toBeVisible();
  await expect(tour(page)).toContainText("الخطوة 1 من 3");
  await expect(tour(page).getByRole("button", { name: "التالي" })).toBeVisible();
  await expect(tour(page).getByRole("button", { name: "تخطي" })).toBeVisible();
  const box = await tour(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await tour(page).getByRole("button", { name: "التالي" }).click();
  await tour(page).getByRole("button", { name: "التالي" }).click();
  await expect(tour(page).getByRole("button", { name: "تم" })).toBeVisible();
  await ctx.close();
});

test("reduced motion: the tour does not animate", async ({ browser }) => {
  const { ctx, page } = await newMember(browser, { reducedMotion: "reduce" });
  await expect(tour(page)).toBeVisible();
  const ms = await page.evaluate(() => parseFloat(window.getComputedStyle(document.querySelector(".tour-overlay")).animationDuration) * 1000);
  expect(ms).toBeLessThan(1);
  await ctx.close();
});

test("a returning member who already saw it gets no tour", async ({ browser }) => {
  const { ctx, page, email } = await newMember(browser);
  // Escape only counts once the tour is open; otherwise nothing is marked seen.
  await expect(tour(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tour(page)).toHaveCount(0);
  await page.context().clearCookies();
  await logIn(page, { email, keepTour: true });
  await expect(tour(page)).toHaveCount(0);
  await ctx.close();
});
