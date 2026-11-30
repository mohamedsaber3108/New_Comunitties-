// FE-01, TST-06: browser Back returns to the previous page.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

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
  await page.goBack();
  await expect(page).toHaveURL(/\/pricing$/);
});

test("admin tabs: each tab is in the address, Back returns to the previous tab", async ({ page }) => {
  const email = uniqueEmail("back-admin");
  await signUp(page, { name: "Back Admin", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  await page.goto("/admin");
  await page.getByRole("button", { name: "Analytics", exact: true }).click();
  await expect(page).toHaveURL(/tab=analytics/);
  await page.getByRole("button", { name: "Audit log", exact: true }).click();
  await expect(page).toHaveURL(/tab=audit/);
  await page.goBack();
  await expect(page).toHaveURL(/tab=analytics/);
  await expect(page.getByRole("button", { name: "Analytics", exact: true })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  // /admin with no ?tab= opens the default tab, Overview.
  await expect(page).not.toHaveURL(/tab=/);
  await expect(page.getByRole("button", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
});
