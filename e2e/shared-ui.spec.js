// COM-SHC-02 (matrix SHC-02): the shared Dialog and Tabs (src/ui.jsx).
// One screen per part: the admin quick-jump palette (Dialog), the admin tab bar
// and the participation tabs (Tabs). The Menu has no screen yet, so it has no spec.
/* global document */ // used only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

async function person(browser, role, lang = "en") {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(`shared-ui-${role}`);
  await signUp(page, { name: "Shared UI Tester", email });
  await verifyEmail(email);
  if (role !== "member") await makeAdmin(email, role);
  // Added last, so it runs last on every navigation and wins.
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  return { ctx, page };
}

test("Dialog: Esc closes, focus returns, Tab stays inside, the page behind is inert and does not scroll", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin");
  try {
    await page.goto("/admin");
    const button = page.getByRole("button", { name: /Quick jump/ });
    await button.focus();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByRole("combobox")).toBeFocused();
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement.closest("[role=dialog]"))).toBe(true);
      await page.keyboard.press("Shift+Tab");
      expect(await page.evaluate(() => !!document.activeElement.closest("[role=dialog]"))).toBe(true);
    }
    // The palette lives inside main, so the side menu is the part behind it.
    await expect(page.locator("aside.sidebar")).toHaveJSProperty("inert", true);
    await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(page.locator("aside.sidebar")).toHaveJSProperty("inert", false);
    await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
  } finally {
    await ctx.close();
  }
});

test("Dialog in Arabic (RTL): Esc closes and focus returns", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin", "ar");
  try {
    await page.goto("/admin");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const button = page.getByRole("button", { name: /انتقال سريع/ });
    await button.focus();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement.closest("[role=dialog]"))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
  } finally {
    await ctx.close();
  }
});

async function checkArrows(page, list, forward, back) {
  const tabs = list.getByRole("tab");
  // The page is lazy-loaded: wait for the tabs before counting them.
  await expect(tabs.first()).toBeVisible();
  const n = await tabs.count();
  expect(n).toBeGreaterThan(2);
  await tabs.first().focus();
  await page.keyboard.press(forward);
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press(back);
  await expect(tabs.first()).toBeFocused();
  // Wraps around.
  await page.keyboard.press(back);
  await expect(tabs.nth(n - 1)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs.nth(n - 1)).toBeFocused();
}

test("Tabs (admin): roles, roving tabindex, arrows, Home and End, ?tab= with Back and Forward", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin");
  try {
    await page.goto("/admin?tab=audit");
    const open = page.getByRole("tab", { selected: true });
    await expect(open).toHaveCount(1);
    await expect(open).toHaveText("Audit log");
    await expect(open).toHaveAttribute("tabindex", "0");
    await expect(page.getByRole("tabpanel")).toBeVisible();
    // Only the open tab is in the Tab order of its list.
    const list = page.getByRole("tablist").filter({ has: open });
    await expect(list.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
    // Every other list still offers one tab stop.
    for (const other of await page.getByRole("tablist").all()) {
      await expect(other.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
    }
    await checkArrows(page, list, "ArrowRight", "ArrowLeft");
    // Arrows only move focus; Enter opens the focused tab.
    await expect(open).toHaveText("Audit log");
    // Read the name before pressing Enter, so the expected tab never depends on
    // when the page redraws (the URL changes a moment before the selected tab).
    const firstTab = list.getByRole("tab").first();
    const first = (await firstTab.textContent()).trim();
    await firstTab.focus();
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(/\/admin\/ops\/audit$/);
    await expect(page.getByRole("tab", { selected: true })).toHaveText(first);
    await expect(page.getByRole("tab", { selected: true })).toHaveCount(1);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/ops\/audit$/);
    await expect(page.getByRole("tab", { selected: true })).toHaveText("Audit log");
    await page.goForward();
    await expect(page.getByRole("tab", { selected: true })).toHaveText(first);
  } finally {
    await ctx.close();
  }
});

test("Tabs (admin) in Arabic (RTL): the arrows are mirrored", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin", "ar");
  try {
    await page.goto("/admin");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await checkArrows(page, page.getByRole("tablist").first(), "ArrowLeft", "ArrowRight");
  } finally {
    await ctx.close();
  }
});

test("Tabs (/me/activity): tablist, selected tab, arrows, panel and Back", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "member");
  try {
    // /participation is now a set of tabs of /me/activity.
    await page.goto("/me/activity?tab=groups");
    const list = page.getByRole("tablist", { name: "Activity sections" });
    await expect(list.getByRole("tab", { selected: true })).toHaveText("Groups & chapters");
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await checkArrows(page, list, "ArrowRight", "ArrowLeft");
    await list.getByRole("tab", { name: "Notification preferences" }).click();
    await expect(page).toHaveURL(/tab=preferences/);
    await expect(list.getByRole("tab", { selected: true })).toHaveText("Notification preferences");
    await page.goBack();
    await expect(list.getByRole("tab", { selected: true })).toHaveText("Groups & chapters");
  } finally {
    await ctx.close();
  }
});
