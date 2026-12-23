// COM-ADM-09 (matrix ADM-09): the admin Cmd+K / Ctrl+K jump palette.
/* global document, KeyboardEvent */ // used only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

async function person(browser, role, lang = "en", opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(`palette-${role}`);
  await signUp(page, { name: "Palette Tester", email });
  await verifyEmail(email);
  await makeAdmin(email, role);
  // Added last, so it runs last on every navigation and wins.
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  return { ctx, page };
}

test("Ctrl+K opens, typing audit then Enter opens the audit tab; Esc returns focus", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin");
  try {
    await page.goto("/admin");
    const button = page.getByRole("button", { name: /Quick jump/ });
    await expect(button).toBeVisible();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    await expect(dialog).toBeVisible();
    // Ctrl+K inside Admin opens the palette, not the search page.
    await expect(page).toHaveURL(/\/admin/);
    const box = dialog.getByRole("combobox");
    await expect(box).toBeFocused();
    await box.fill("audit");
    await expect(dialog.getByRole("option")).toHaveCount(1);
    await expect(box).toHaveAttribute("aria-activedescendant", "admin-palette-opt-active");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/ops\/audit$/);
    await expect(dialog).toHaveCount(0);

    // Esc closes and focus goes back to where it was (the header button).
    await button.focus();
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    // Opened from the page body: focus still lands on the button.
    await page.locator("body").click({ position: { x: 2, y: 2 } });
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
  } finally {
    await ctx.close();
  }
});

test("IME: Enter that confirms a composition does not open a section", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin");
  try {
    await page.goto("/admin");
    await expect(page.getByRole("button", { name: /Quick jump/ })).toBeVisible();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    const box = dialog.getByRole("combobox");
    await box.fill("audit");
    // isComposing, or Safari's keyCode 229 after compositionend: nothing happens.
    await box.evaluate((el) => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true }));
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, keyCode: 229 }));
    });
    await expect(dialog).toBeVisible();
    await expect(page).not.toHaveURL(/\/admin\/ops\/audit$/);
    // A real Enter still opens it.
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/ops\/audit$/);
  } finally {
    await ctx.close();
  }
});

test("a moderator is not offered Exports; only the tabs the role can open", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "moderator");
  try {
    await page.goto("/admin");
    await expect(page.getByRole("button", { name: /Quick jump/ })).toBeVisible();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("option")).toHaveText([/Content queue/, /Reports/, /Moderation/]);
    await dialog.getByRole("combobox").fill("export");
    await expect(dialog.getByRole("option")).toHaveCount(0);
    await expect(dialog.getByRole("status")).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("arrows move and wrap around", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "admin");
  try {
    await page.goto("/admin");
    // An admin (not super admin) has no Exports tab.
    await expect(page.getByRole("button", { name: /Quick jump/ })).toBeVisible();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    const options = dialog.getByRole("option");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    const n = await options.count();
    await page.keyboard.press("ArrowUp");
    await expect(options.nth(n - 1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("option", { name: /Exports/ })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("Arabic name matches while the page is English, and the Arabic page lists Arabic names", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin");
  try {
    await page.goto("/admin");
    await expect(page.getByRole("button", { name: /Quick jump/ })).toBeVisible();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    await dialog.getByRole("combobox").fill("التدقيق");
    await expect(dialog.getByRole("option")).toHaveCount(1);
    await expect(dialog.getByRole("option")).toContainText("Audit log");
  } finally {
    await ctx.close();
  }
  const ar = await person(browser, "super_admin", "ar");
  try {
    await ar.page.goto("/admin");
    await expect(ar.page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(ar.page.getByRole("button", { name: /انتقال سريع/ })).toBeVisible();
    await ar.page.keyboard.press("Control+k");
    const dialog = ar.page.getByRole("dialog");
    await dialog.getByRole("combobox").fill("audit");
    await expect(dialog.getByRole("option")).toContainText("سجل التدقيق");
    await ar.page.keyboard.press("Enter");
    await expect(ar.page).toHaveURL(/\/admin\/ops\/audit$/);
  } finally {
    await ar.ctx.close();
  }
});

test("the header button opens it at 320 px without sideways scroll", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "admin");
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/admin");
    await page.getByRole("button", { name: /Quick jump/ }).click();
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await dialog.getByRole("option", { name: /Users/ }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);
  } finally {
    await ctx.close();
  }
});

test("the list is named Matching sections; a touch screen has no Ctrl K hint; typing is folded", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin");
  try {
    await page.goto("/admin");
    await expect(page.getByRole("button", { name: /Quick jump/ })).toBeVisible();
    // A mouse pointer shows the hint.
    await expect(page.locator(".admin-palette-btn kbd")).toBeVisible();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    await expect(dialog.getByRole("listbox", { name: "Matching sections" })).toBeVisible();
    // Only the section bar is named "Admin sections".
    await expect(page.getByRole("navigation", { name: "Admin sections" })).toHaveCount(1);
    await expect(page.getByRole("listbox", { name: "Admin sections" })).toHaveCount(0);
    // Ctrl+K again closes it (and resets the box).
    await dialog.getByRole("combobox").fill("zzz");
    await page.keyboard.press("Control+k");
    await expect(dialog).toHaveCount(0);
    await page.keyboard.press("Control+k");
    await expect(dialog.getByRole("combobox")).toHaveValue("");
  } finally {
    await ctx.close();
  }
  const touch = await person(browser, "super_admin", "en", { hasTouch: true, isMobile: true });
  try {
    await touch.page.goto("/admin");
    await expect(touch.page.getByRole("button", { name: /Quick jump/ })).toBeVisible();
    await expect(touch.page.locator(".admin-palette-btn kbd")).toBeHidden();
  } finally {
    await touch.ctx.close();
  }
});

test("a moderator who types ?tab=exports gets no export panel and no data", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "moderator");
  try {
    await page.goto("/admin?tab=exports");
    await expect(page.getByRole("button", { name: /Quick jump/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Exports?$/i })).toHaveCount(0);
    const origin = new URL(page.url()).origin;
    const r = await page.request.fetch("/api/v1/admin/exports", { method: "POST", data: {}, headers: { Origin: origin } });
    expect(r.status()).toBeGreaterThanOrEqual(401);
    expect(r.status()).toBeLessThan(500);
  } finally {
    await ctx.close();
  }
});

test("Ctrl+K outside Admin still opens search", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "admin");
  try {
    await page.goto("/home");
    await page.keyboard.press("Control+k");
    await expect(page).toHaveURL(/\/search/);
  } finally {
    await ctx.close();
  }
});
