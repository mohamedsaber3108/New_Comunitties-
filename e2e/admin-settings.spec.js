// Admin site settings (/admin/settings) and feature flags (/admin/growth/flags).
// Settings are global, so every test puts back what it changed before it ends.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, useEnglish } from "./helpers.js";

const rand = () => Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6) || "abcdef";

async function person(browser, name, role) {
  const ctx = await browser.newContext();
  await useEnglish(ctx);
  await ctx.addInitScript(() => sessionStorage.setItem("usam-intro-seen", "1"));
  const page = await ctx.newPage();
  const email = uniqueEmail("admset");
  await signUp(page, { name, email });
  await verifyEmail(email);
  await makeAdmin(email, role);
  await page.reload();
  return { ctx, page };
}
async function guest(browser) {
  const ctx = await browser.newContext();
  await useEnglish(ctx);
  await ctx.addInitScript(() => sessionStorage.setItem("usam-intro-seen", "1"));
  return { ctx, page: await ctx.newPage() };
}
const toast = (page, text) => expect(page.locator(".toast", { hasText: text }).first()).toBeVisible();
const openTab = async (page, name) => {
  await page.getByRole("tab", { name, exact: true }).click();
  await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
};

test("an admin who is not a super admin cannot open settings", async ({ browser }) => {
  const { ctx, page } = await person(browser, "Plain Admin", "admin");
  await page.goto("/admin/settings");
  await expect(page).not.toHaveURL(/\/admin\/settings$/);
  const r = await page.evaluate(() => fetch("/api/v1/admin/settings").then((x) => x.status));
  expect(r).toBe(403);
  await ctx.close();
});

test("saving the site name shows it in the header and footer; clearing it restores the default", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "Settings Boss", "super_admin");
  const visitor = await guest(browser);
  const name = `Acme ${rand()}`;
  try {
    await page.goto("/admin/settings");
    await expect(page.getByRole("heading", { name: "Site settings" })).toBeVisible();
    await page.getByLabel("Site name (English)").fill(name);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await toast(page, "Settings saved");

    await visitor.page.goto("/pricing");
    const brand = visitor.page.locator(".site-header .brand");
    await expect(brand).toHaveAttribute("aria-label", name);
    await expect(brand.locator(".brand-type")).toHaveText(name);
    await expect(visitor.page.locator(".footer-bottom")).toContainText(name);

    // The admin's own tab updates without a reload too.
    await page.goto("/pricing");
    await expect(page.locator(".brand").first()).toHaveAttribute("aria-label", name);

    // A bad value is refused with a message on the field and nothing is saved.
    await page.goto("/admin/settings");
    await openTab(page, "Social");
    await page.getByLabel("LinkedIn").fill("http://www.linkedin.com/company/x");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "not valid" })).toBeVisible();
    await expect(page.getByLabel("LinkedIn")).toHaveAttribute("aria-invalid", "true");
  } finally {
    await page.goto("/admin/settings");
    await page.getByLabel("Site name (English)").fill("");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await toast(page, "Settings saved");
  }
  await visitor.page.goto("/pricing");
  await expect(visitor.page.locator(".site-header .brand")).toHaveAttribute("aria-label", "USAM Communities");
  await expect(visitor.page.locator(".site-header .brand .brand-type")).toHaveText("COMMUNITIES");
  await visitor.ctx.close();
  await ctx.close();
});

test("the announcement banner shows when switched on, and goes away when switched off", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "Banner Boss", "super_admin");
  const visitor = await guest(browser);
  const text = `Maintenance ${rand()}`;
  try {
    await page.goto("/admin/settings");
    await openTab(page, "Banner");
    await page.getByLabel("Text (English)", { exact: true }).fill(text);
    await page.getByLabel("Link (optional)").fill("/pricing");
    await page.getByLabel("Show the banner").check();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await toast(page, "Settings saved");

    await visitor.page.goto("/");
    const banner = visitor.page.locator(".announcement-banner");
    await expect(banner).toContainText(text);
    await expect(banner.getByRole("link")).toHaveAttribute("href", "/pricing");

    // A window in the future hides it.
    await page.getByLabel("Starts (optional)").fill("2099-01-01T10:00");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await toast(page, "Settings saved");
    await visitor.page.reload();
    await expect(visitor.page.locator(".announcement-banner")).toHaveCount(0);

    // Back inside the window (no start date), then switched off.
    await page.getByLabel("Starts (optional)").fill("");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await visitor.page.reload();
    await expect(visitor.page.locator(".announcement-banner")).toContainText(text);
    await page.getByLabel("Show the banner").uncheck();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await visitor.page.reload();
    await expect(visitor.page.locator(".announcement-banner")).toHaveCount(0);
  } finally {
    await page.goto("/admin/settings");
    await openTab(page, "Banner");
    await page.getByLabel("Show the banner").uncheck();
    await page.getByLabel("Text (English)", { exact: true }).fill("");
    await page.getByLabel("Link (optional)").fill("");
    await page.getByRole("button", { name: "Save", exact: true }).click();
  }
  await visitor.ctx.close();
  await ctx.close();
});

test("feature flags: create with roles and a percentage, edit, protect built-ins, delete with a confirm", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "Flag Boss", "admin");
  const key = `e2e_${rand()}`;
  await page.goto("/admin/growth/flags");
  await expect(page.getByRole("heading", { name: "Feature flags", level: 2 })).toBeVisible();

  // Built-in flags (read by the site) cannot be deleted.
  const builtIn = page.locator("tr", { hasText: "saved_searches" });
  await expect(builtIn.getByRole("button", { name: "Delete" })).toBeDisabled();

  await page.getByRole("button", { name: "New flag" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Key").fill("Bad Key");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Key:");
  await dialog.getByLabel("Key").fill(key);
  await dialog.getByLabel("Description (English)").fill("Made by an e2e test");
  await dialog.getByLabel("Enabled").check();
  await dialog.getByLabel("Moderator").check();
  await dialog.getByLabel("Rollout percentage").fill("150");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("0 to 100");
  await dialog.getByLabel("Rollout percentage").fill("25");
  await dialog.getByRole("button", { name: "Save" }).click();
  await toast(page, "Feature flag created");

  const row = page.locator("tr", { hasText: key });
  await expect(row).toContainText("Moderator · 25%");
  await expect(row).toContainText("Made by an e2e test");

  // Edit: everyone, 100%.
  await row.getByRole("button", { name: "Edit" }).click();
  await dialog.getByLabel("Moderator").uncheck();
  await dialog.getByLabel("Rollout percentage").fill("100");
  await dialog.getByRole("button", { name: "Save" }).click();
  await toast(page, "Feature flag saved");
  await expect(row).toContainText("All roles · 100%");

  // Cancel keeps it; confirm deletes it.
  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await toast(page, "Feature flag deleted");
  await expect(page.locator("tr", { hasText: key })).toHaveCount(0);
  await ctx.close();
});

test("settings: hints are linked to inputs, edits survive a tab switch and show as unsaved", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "Settings A11y", "super_admin");
  try {
    await page.goto("/admin/settings");
    await openTab(page, "SEO");
    const title = page.getByLabel("Title (English)");
    await expect(title).toHaveAttribute("aria-describedby", "f-seoTitleEn-hint");
    await title.fill("Unsaved title");
    await expect(page.getByRole("status").filter({ hasText: "Unsaved changes in: SEO" })).toBeVisible();
    await openTab(page, "Social");
    await openTab(page, "SEO (unsaved)");
    await expect(page.getByLabel("Title (English)")).toHaveValue("Unsaved title");
    // A server error is linked to its field.
    await page.getByLabel("Title (English)").fill("<b>x</b>");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByLabel("Title (English)")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Title (English)")).toHaveAttribute("aria-describedby", "f-seoTitleEn-hint f-seoTitleEn-error");
  } finally {
    await ctx.close();
  }
});
