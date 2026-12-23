// FE-01, TST-06: browser Back returns to the previous page.
/* global window */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, dbAll, dismissTour } from "./helpers.js";

test.beforeEach(async ({ context }) =>
  context.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  }),
);

test("public pages: Back and Forward walk the visited pages", async ({ page }) => {
  await page.goto("/");
  await page.locator("header a[href=\"/pricing\"]").first().click();
  await expect(page).toHaveURL(/\/pricing$/);
  await page.locator("header a[href=\"/communities\"]").first().click();
  await expect(page).toHaveURL(/\/communities$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/pricing$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/pricing$/);
});

test("signed in: Back from a community page returns to the list; Back after sign-in skips the sign-in form", async ({ page }) => {
  const email = uniqueEmail("back");
  await signUp(page, { name: "Back Tester", email });
  await verifyEmail(email);
  await page.goto("/communities");
  await page.locator("a[href=\"/communities/launchpad\"]").first().click();
  await expect(page).toHaveURL(/\/communities\/launchpad$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/communities$/);
  // Sign out, open a page, then sign in: Back skips the sign-in form.
  await page.context().clearCookies();
  await page.goto("/pricing");
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("abcdef1234");
  await page.locator("button.auth-submit").click();
  await page.waitForURL("**/home");
  await dismissTour(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/pricing$/);
});

test("admin tabs: each tab is in the address, Back returns to the previous tab", async ({ page }) => {
  const email = uniqueEmail("back-admin");
  await signUp(page, { name: "Back Admin", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  await page.goto("/admin");
  await page.getByRole("tab", { name: "Analytics", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  await page.getByRole("tab", { name: "Audit log", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/ops\/audit$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/analytics$/);
  await expect(page.getByRole("tab", { name: "Analytics", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  // /admin with no ?tab= opens the default tab, Overview.
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("tab", { name: "Overview", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("FE-01b: /me/activity tabs are in the address; Back returns to the previous tab", async ({ page }) => {
  const email = uniqueEmail("back-part");
  await signUp(page, { name: "Back Member", email });
  await verifyEmail(email);
  // The old address redirects (replace, so Back does not return to it) and keeps the tab.
  await page.goto("/participation?tab=teams");
  await expect(page).toHaveURL(/\/me\/activity\?tab=teams$/);
  await page.goto("/me/activity");
  await page.getByRole("tab", { name: "Notification preferences", exact: true }).click();
  await expect(page).toHaveURL(/tab=preferences/);
  await page.getByRole("tab", { name: "Organization teams", exact: true }).click();
  await expect(page).toHaveURL(/tab=teams/);
  await page.goBack();
  await expect(page).toHaveURL(/tab=preferences/);
  await expect(page.getByRole("tab", { name: "Notification preferences", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(page).not.toHaveURL(/tab=/);
  await expect(page.getByRole("tab", { name: "My activity", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("FE-01b: a signed-out visitor who taps Register signs in inside the app and comes back to the event", async ({ browser }) => {
  // An admin publishes one free event.
  const adminCtx = await browser.newContext();
  await adminCtx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const admin = await adminCtx.newPage();
  const adminEmail = uniqueEmail("back-ev-admin");
  await signUp(admin, { name: "Back Events", email: adminEmail });
  await verifyEmail(adminEmail);
  await makeAdmin(adminEmail, "admin");
  const title = `Back Meetup ${Date.now()}`;
  const when = new Date(Date.now() + 5 * 86400_000);
  const local = new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  await admin.goto("/admin?tab=events");
  const form = admin.locator("form", { hasText: "Publish an event" });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Starts at").fill(local);
  await form.getByRole("button", { name: "Publish" }).click();
  await expect(admin.locator(".toast", { hasText: "Published" })).toBeVisible();
  const [{ id }] = await dbAll("SELECT id FROM Events WHERE title = ?", [title]);
  await adminCtx.close();

  // A member account exists, but this tab is signed out.
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const email = uniqueEmail("back-ev");
  const setup = await ctx.newPage();
  await signUp(setup, { name: "Back Visitor", email });
  await verifyEmail(email);
  await setup.close();
  await ctx.clearCookies();
  const page = await ctx.newPage();
  await page.goto(`/events/${id}`);
  await page.evaluate(() => (window.__noReload = true));
  await page.getByRole("button", { name: "Register now" }).click();
  await expect(page).toHaveURL(/\/login$/);
  // Same page, no reload: the marker is still there.
  expect(await page.evaluate(() => window.__noReload === true)).toBe(true);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("abcdef1234");
  await page.locator("button.auth-submit").click();
  await expect(page).toHaveURL(new RegExp(`/events/${id}$`));
  await dismissTour(page);
  await ctx.close();
});

test("FE-01b: after sign-in only a same-site path is used; //host and /\\host fall back to /home", async ({ browser }) => {
  const email = uniqueEmail("back-from");
  const setupCtx = await browser.newContext();
  await setupCtx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const setup = await setupCtx.newPage();
  await signUp(setup, { name: "Back From", email });
  await verifyEmail(email);
  await setupCtx.close();
  // A valid path proves the mechanism; the two bad ones must not be used.
  for (const [from, landing] of [
    ["/pricing", /\/pricing$/],
    ["//evil.example", /\/home$/],
    ["/\\evil.example", /\/home$/],
  ]) {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem("usam-lang", "en");
      sessionStorage.setItem("usam-intro-seen", "1");
    });
    const page = await ctx.newPage();
    await page.goto("/login");
    // React Router keeps navigate() state in history.state.usr.
    await page.evaluate((f) => window.history.replaceState({ usr: { from: f }, key: "e2e", idx: 0 }, "", "/login"), from);
    await page.reload();
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill("abcdef1234");
    await page.locator("button.auth-submit").click();
    await expect(page, from).toHaveURL(landing);
    await dismissTour(page);
    expect(new URL(page.url()).host).toBe(new URL(test.info().project.use.baseURL || page.url()).host);
    await ctx.close();
  }
});
