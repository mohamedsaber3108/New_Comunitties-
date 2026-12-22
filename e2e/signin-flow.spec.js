// Sign-in flow: no auto-bounce, return to the page you came from, role-based
// landing, protected pages send you to /login and back, logout always ends.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

test.beforeEach(async ({ context }) =>
  context.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  }),
);

async function fillAndSubmit(page, email) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("abcdef1234");
  await page.locator("button.auth-submit").click();
}

test("signed-in visit to /login shows who you are; Continue and Sign out work", async ({ page, context }) => {
  const email = uniqueEmail("flow-in");
  await signUp(page, { name: "Flow Member", email });
  await verifyEmail(email);

  await page.goto("/login");
  const panel = page.getByTestId("signed-in-panel");
  await expect(panel).toContainText("You are signed in as Flow Member");
  // No automatic redirect: the address stays /login.
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("button.auth-submit")).toHaveCount(0);

  await panel.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/home$/);

  await page.goto("/login");
  await page.getByTestId("signed-in-panel").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("button.auth-submit")).toBeVisible();
  expect((await context.cookies()).some((c) => c.name.includes("session"))).toBe(false);
});

test("/perks -> Sign in -> back on /perks", async ({ page }) => {
  const email = uniqueEmail("flow-perks");
  await signUp(page, { name: "Flow Perks", email });
  await verifyEmail(email);
  await page.context().clearCookies();
  await page.goto("/perks");
  await page.locator("main a.button-accent", { hasText: "Sign in" }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await fillAndSubmit(page, email);
  await expect(page).toHaveURL(/\/perks$/);
});

test("admin login lands on /admin; a member lands on /home", async ({ page, context }) => {
  const admin = uniqueEmail("flow-admin");
  await signUp(page, { name: "Flow Admin", email: admin });
  await verifyEmail(admin);
  await makeAdmin(admin, "admin");
  await context.clearCookies();
  await page.goto("/login");
  await fillAndSubmit(page, admin);
  await expect(page).toHaveURL(/\/admin/);

  // /signup shows the same "already signed in" panel, so start signed out.
  await context.clearCookies();
  const member = uniqueEmail("flow-member");
  await signUp(page, { name: "Flow Plain", email: member });
  await verifyEmail(member);
  await context.clearCookies();
  await page.goto("/login");
  await fillAndSubmit(page, member);
  await expect(page).toHaveURL(/\/home$/);
});

test("guest opens /admin -> /login -> back to /admin", async ({ page, context }) => {
  const admin = uniqueEmail("flow-guard");
  await signUp(page, { name: "Flow Guard", email: admin });
  await verifyEmail(admin);
  await makeAdmin(admin, "super_admin");
  await context.clearCookies();

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText("Sign in to continue to this space.")).toBeVisible();
  await fillAndSubmit(page, admin);
  await expect(page).toHaveURL(/\/admin/);
  // The redirect replaced the protected entry, so Back does not loop to /login.
  await page.goBack();
  await expect(page).not.toHaveURL(/\/login$/);
});

test("logout completes and ends on /login even when the session already ended", async ({ page, context }) => {
  const email = uniqueEmail("flow-out");
  await signUp(page, { name: "Flow Out", email });
  await verifyEmail(email);
  // The server session ends behind the page's back.
  await context.clearCookies();
  await page.locator(".side-link.logout").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("button.auth-submit")).toBeVisible();

  // Same when the logout request fails outright.
  const email2 = uniqueEmail("flow-out2");
  await signUp(page, { name: "Flow Out Two", email: email2 });
  await page.route("**/auth/logout", (route) => route.abort());
  await page.locator(".side-link.logout").click();
  await expect(page).toHaveURL(/\/login$/);
});
