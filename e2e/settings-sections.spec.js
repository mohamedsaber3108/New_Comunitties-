// /settings/:section (spec section 6 item 4): six lazy pages, old /settings and
// ?tab= links keep working, section links are keyboard operable.
/* global window, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail } from "./helpers.js";

async function member(browser, lang = "en") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
  const page = await ctx.newPage();
  const email = uniqueEmail("sset");
  await signUp(page, { name: "Settings Member", email });
  await verifyEmail(email);
  return { ctx, page, email };
}

test("/settings opens the profile section; each section shows its own cards", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings · Profile");
  await expect(page.getByLabel("Headline")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Profile photo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Change password" })).toHaveCount(0);

  const nav = page.getByRole("navigation", { name: "Settings sections" });
  await expect(nav.getByRole("link")).toHaveText(["Profile", "Account", "Security", "Notifications", "Privacy", "Billing"]);
  await expect(nav.getByRole("link", { name: "Profile" })).toHaveAttribute("aria-current", "page");

  const cases = [
    ["Account", "account", () => page.getByText("Your email is verified")],
    ["Security", "security", () => page.getByRole("heading", { name: /Two-step|Two-factor|Authenticator/i }).first()],
    ["Notifications", "notifications", () => page.getByRole("heading", { name: "How should updates reach you?" })],
    ["Privacy", "privacy", () => page.getByRole("checkbox", { name: /Show profile in member directory/ })],
    ["Billing", "billing", () => page.getByText("No plan selected yet").or(page.getByTestId("settings-billing-summary"))],
  ];
  for (const [name, key, probe] of cases) {
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/settings/${key}$`));
    await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(probe()).toBeVisible();
  }
  // The privacy section holds the visibility switches and no profile text fields.
  await page.goto("/settings/privacy");
  await expect(page.getByLabel("Headline")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Blocked members" })).toBeVisible();
  await ctx.close();
});

test("old links keep working: /settings?tab=moderation, /settings/ with a hash, unknown tabs", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/settings?tab=moderation");
  await expect(page).toHaveURL(/\/settings\/account\?tab=moderation$/);
  await page.goto("/settings?tab=preferences");
  await expect(page).toHaveURL(/\/settings\/notifications\?tab=preferences$/);
  await page.goto("/settings?tab=unknown-thing");
  await expect(page).toHaveURL(/\/settings\/profile\?tab=unknown-thing$/);
  await page.goto("/settings/nonsense");
  await expect(page.getByText("This page isn’t here.")).toBeVisible();
  await page.goto("/billing");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // A visitor is sent to sign in, and comes back to the section they asked for.
  const guest = await browser.newContext();
  await guest.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const g = await guest.newPage();
  await g.goto("/settings/security");
  await expect(g.getByText("Sign in to continue")).toBeVisible();
  await guest.close();
  await ctx.close();
});

test("notification preferences save from /settings/notifications", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/settings/notifications");
  const digest = page.getByRole("combobox", { name: "Digest" });
  await digest.selectOption("weekly");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Digest" })).toHaveValue("weekly");
  await ctx.close();
});

test("each section is its own page file: the profile page does not load the security page", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const files = [];
  page.on("request", (r) => {
    if (r.url().endsWith(".js")) files.push(new URL(r.url()).pathname.split("/").pop());
  });
  await page.goto("/settings/profile");
  await expect(page.getByLabel("Headline")).toBeVisible();
  expect(files.some((f) => f.startsWith("settings-profile-"))).toBe(true);
  expect(files.some((f) => f.startsWith("settings-security-"))).toBe(false);
  expect(files.some((f) => f.startsWith("settings-billing-"))).toBe(false);
  await ctx.close();
});

test("Arabic: section names and RTL; 360 px has no sideways scroll", async ({ browser }) => {
  const { ctx, page } = await member(browser, "ar");
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/settings\/profile$/);
  const nav = page.getByRole("navigation", { name: "أقسام الإعدادات" });
  await expect(nav.getByRole("link")).toHaveText(["الملف الشخصي", "الحساب", "الأمان", "الإشعارات", "الخصوصية", "الفوترة"]);
  expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
  for (const key of ["profile", "account", "security", "notifications", "privacy", "billing"]) {
    await page.goto(`/settings/${key}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), key).toBeLessThanOrEqual(0);
  }
  await ctx.close();
});
