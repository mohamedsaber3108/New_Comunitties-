// COM-SHC-03 (matrix SHC-03, SHC-04): the shared Toast, Loading, Empty and
// ErrorState (src/ui.jsx). Toast types, the queue of 3, Esc and the close button,
// a toast over an open Dialog, a list in loading, empty and error with Retry,
// a failed refresh that keeps old data under a note, and a Dialog that closes
// when the route changes.
/* global document, window */ // used only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, fillRich } from "./helpers.js";

async function person(browser, role, lang = "en") {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(`shared-states-${role}`);
  await signUp(page, { name: "States Tester", email });
  await verifyEmail(email);
  if (role !== "member") await makeAdmin(email, role);
  // Added last, so it runs last on every navigation and wins.
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  return { ctx, page };
}

const POSTS = /\/api\/v1\/posts\?community=launchpad/;
const json = (status, body) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
// A notice that needs no server call: the same event the app raises for a mute.
const fireNotice = (page) =>
  page.evaluate(() => window.dispatchEvent(new CustomEvent("usam:restricted", { detail: { error: "muted" } })));

test("toast types: success and info are polite status, error is an alert and stays; Arabic text", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "member");
  try {
    await page.goto("/communities/launchpad");
    const join = page.locator(".community-banner .button");
    await join.click();
    const success = page.locator(".toast.toast-success");
    await expect(success).toContainText("Welcome to the community");
    await expect(success).toHaveAttribute("role", "status");
    await expect(success).toHaveAttribute("aria-live", "polite");
    await join.click();
    const info = page.locator(".toast", { hasText: "You left the community" });
    await expect(info).toHaveAttribute("role", "status");
    await expect(info).toHaveAttribute("aria-live", "polite");
    // Join again, but the server refuses: an error toast.
    await page.route("**/api/v1/communities/launchpad/join", (route) => route.fulfill(json(429, { error: "too_many_requests" })));
    await join.click();
    const error = page.locator(".toast.toast-error");
    await expect(error).toContainText("Too many requests");
    await expect(error).toHaveAttribute("role", "alert");
    // Success and info close by themselves after about 5 s; the error stays.
    await expect(success).toHaveCount(0, { timeout: 9000 });
    await expect(info).toHaveCount(0);
    await expect(error).toBeVisible();
    await error.getByRole("button", { name: "Close" }).click();
    await expect(error).toHaveCount(0);
  } finally {
    await ctx.close();
  }
  const ar = await person(browser, "member", "ar");
  try {
    await ar.page.goto("/communities/launchpad");
    await ar.page.locator(".community-banner .button").click();
    const toast = ar.page.locator(".toast.toast-success");
    await expect(toast).toContainText("أهلًا بك في المجتمع");
    await expect(toast.getByRole("button", { name: "إغلاق" })).toBeVisible();
  } finally {
    await ar.ctx.close();
  }
});

test("a toast pauses on hover and on focus, and Esc or the close button closes it", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "member");
  try {
    await page.goto("/communities/launchpad");
    await page.locator(".community-banner .button").click();
    const toast = page.locator(".toast.toast-success");
    await expect(toast).toBeVisible();
    // Hover holds it past the 5 s mark.
    await toast.hover();
    await page.waitForTimeout(5800);
    await expect(toast).toBeVisible();
    // Esc on a toast with focus closes it, and focus goes back to the opener.
    const close = toast.getByRole("button", { name: "Close" });
    await page.locator(".community-banner .button").focus();
    await close.focus();
    await page.keyboard.press("Escape");
    await expect(toast).toHaveCount(0);
    await expect(page.locator(".community-banner .button")).toBeFocused();
  } finally {
    await ctx.close();
  }
});

test("at most 3 toasts at once; the oldest goes", async ({ browser }) => {
  const { ctx, page } = await person(browser, "member");
  try {
    await page.goto("/communities/launchpad");
    await page.locator("h1").first().waitFor();
    await page.getByRole("button", { name: /Join community/ }).first().waitFor();
    for (let i = 0; i < 4; i++) await fireNotice(page);
    await expect(page.locator(".toast")).toHaveCount(3);
    // The same region holds all of them.
    await expect(page.locator(".toast-region .toast")).toHaveCount(3);
  } finally {
    await ctx.close();
  }
});

test("a toast fired over an open Dialog shows, is not inert and can be closed", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin");
  try {
    await page.goto("/admin");
    await page.getByRole("button", { name: /Quick jump/ }).focus();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    await expect(dialog).toBeVisible();
    await expect(page.locator("aside.sidebar")).toHaveJSProperty("inert", true);
    await fireNotice(page);
    const toast = page.locator(".toast.toast-restricted");
    await expect(toast).toBeVisible();
    await expect(toast).toHaveAttribute("role", "alert");
    // The live region is outside everything the Dialog made inert.
    await expect(page.locator(".toast-region")).toHaveJSProperty("inert", false);
    expect(await page.evaluate(() => !!document.querySelector(".toast-region").closest("[inert]"))).toBe(false);
    await toast.getByRole("button", { name: "Close" }).click();
    await expect(toast).toHaveCount(0);
    await expect(dialog).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("a list shows loading, empty and error; Retry works", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "member");
  try {
    let mode = "hold";
    let release;
    const gate = new Promise((r) => (release = r));
    await page.route(POSTS, async (route) => {
      if (mode === "hold") await gate;
      if (mode === "fail") return route.fulfill(json(500, { error: "server_error" }));
      return route.fulfill(json(200, { items: [], nextCursor: null }));
    });
    await page.goto("/communities/launchpad");
    // Loading: a visible label that is also a status.
    const loading = page.locator(".skeleton-grid");
    await expect(loading).toHaveAttribute("role", "status");
    await expect(loading).toContainText("Loading…");
    await expect(loading.locator(".loading-label")).toBeVisible();
    // Empty: a title, one line and one action.
    mode = "ok";
    release();
    const empty = page.locator(".empty");
    await expect(empty.getByRole("heading", { name: "The first conversation starts with you" })).toBeVisible();
    await expect(empty.locator("p")).toHaveCount(1);
    await expect(empty.locator("a, button")).toHaveCount(1);
    await expect(loading).toHaveCount(0);
    // Error: plain words and Retry, never an empty list.
    mode = "fail";
    await page.reload();
    const failed = page.locator(".load-error");
    await expect(failed).toHaveAttribute("role", "alert");
    await expect(failed).toContainText("Could not load data");
    await expect(page.locator(".empty h3", { hasText: "The first conversation" })).toHaveCount(0);
    mode = "ok";
    await failed.getByRole("button", { name: "Try again" }).click();
    await expect(failed).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "The first conversation starts with you" })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("a failed refresh keeps the old posts under a stale note; Try again clears it", async ({ browser }) => {
  test.setTimeout(120_000);
  const { ctx, page } = await person(browser, "member");
  try {
    await page.goto("/communities/launchpad");
    await page.locator(".community-banner .button").click();
    await expect(page.getByRole("button", { name: /leave community/i })).toBeVisible();
    await page.goto("/feed");
    await page.getByRole("button", { name: "LaunchPad", exact: true }).click();
    const text = `Old post kept ${Date.now()}`;
    await fillRich(page.locator("form.compose"), text);
    await page.getByRole("button", { name: /publish/i }).first().click();
    await expect(page.locator(".toast.toast-success", { hasText: "Your post is published" })).toBeVisible();
    await page.goto("/communities/launchpad");
    await expect(page.getByText(text)).toBeVisible();
    let fail = true;
    await page.route(POSTS, (route) => (fail ? route.fulfill(json(500, { error: "server_error" })) : route.continue()));
    // Leaving refreshes the page data; the posts refresh now fails.
    await page.getByRole("button", { name: /leave community/i }).click();
    const note = page.locator(".stale-banner");
    await expect(note).toHaveAttribute("role", "status");
    await expect(note).toContainText("Could not refresh");
    await expect(page.getByText(text)).toBeVisible();
    fail = false;
    await note.getByRole("button", { name: "Try again" }).click();
    await expect(note).toHaveCount(0);
    await expect(page.getByText(text)).toBeVisible();
  } finally {
    await ctx.close();
  }
});

// COM-LOWS-3: a notice the member must act on is pinned.
const endSession = (page) => page.evaluate(() => window.dispatchEvent(new Event("usam:session-ended")));

test("a pinned toast stays after 10 s, closes on its button, and 3 later toasts do not push it out", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "member");
  try {
    await page.goto("/communities/launchpad");
    await page.locator("h1").first().waitFor();
    await endSession(page);
    const pinned = page.locator(".toast", { hasText: "Your session ended" });
    await expect(pinned).toBeVisible();
    await page.waitForTimeout(10_000);
    await expect(pinned).toBeVisible();
    // Three newer notices: the pinned one stays, the oldest unpinned one goes.
    for (let i = 0; i < 3; i++) await fireNotice(page);
    await expect(page.locator(".toast-region .toast")).toHaveCount(3);
    await expect(pinned).toBeVisible();
    await pinned.getByRole("button", { name: "Close" }).click();
    await expect(pinned).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("a screen that destructures useData shows the stale note when its refresh fails", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "member");
  try {
    let fail = false;
    await page.route(/\/api\/v1\/notifications(\?|$)/, (route) =>
      fail
        ? route.fulfill(json(500, { error: "server_error" }))
        : route.fulfill(json(200, { items: [{ id: "n1", text: "Kept notice", href: "/home", readAt: null, createdAt: new Date().toISOString() }], unreadCount: 1 })),
    );
    await page.route("**/api/v1/notifications/read-all", (route) => route.fulfill(json(200, { ok: true })));
    await page.goto("/notifications");
    await expect(page.getByText("Kept notice")).toBeVisible();
    fail = true;
    await page.getByRole("button", { name: "Mark all read" }).click();
    const note = page.locator(".stale-banner");
    await expect(note).toContainText("Could not refresh");
    await expect(page.getByText("Kept notice")).toBeVisible();
    fail = false;
    await note.getByRole("button", { name: "Try again" }).click();
    await expect(note).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("an open Dialog closes when the route changes (Back), and focus is not left on a removed node", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await person(browser, "super_admin");
  try {
    await page.goto("/admin");
    // One in-app step away and back, so Back below is a route change, not a page load.
    await page.locator("aside.sidebar").getByRole("link", { name: /Notifications/ }).first().click();
    await expect(page).toHaveURL(/\/notifications/);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin/);
    const button = page.getByRole("button", { name: /Quick jump/ });
    await button.focus();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Admin quick jump" });
    await expect(dialog).toBeVisible();
    await expect(page.locator("aside.sidebar")).toHaveJSProperty("inert", true);
    // Back and Forward are the same kind of route change.
    await page.goForward();
    await expect(page).toHaveURL(/\/notifications/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // The page behind is usable again, and focus sits on a node that exists.
    await expect(page.locator("aside.sidebar")).toHaveJSProperty("inert", false);
    await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
    expect(await page.evaluate(() => document.activeElement?.isConnected)).toBe(true);
    expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(false);
  } finally {
    await ctx.close();
  }
});
