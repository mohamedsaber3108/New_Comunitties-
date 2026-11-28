// COM-ADM-02: admin screen states and grouped navigation.
// A failed load shows an error with a retry, never zeros; a refused section
// says so; the tabs sit in labelled groups.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, makeAdmin, verifyEmail } from "./helpers.js";

async function admin(browser) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const email = uniqueEmail("states-admin");
  await signUp(page, { name: "State Admin", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  return { ctx, page };
}

test("a failing overview shows an error and a retry, never zeros; retry recovers", async ({ browser }) => {
  const { ctx, page } = await admin(browser);
  let fail = true;
  await page.route("**/api/v1/admin/overview", (route) =>
    fail ? route.fulfill({ status: 500, contentType: "application/json", body: "{\"error\":\"server_error\"}" }) : route.continue(),
  );
  await page.goto("/admin");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".stat-card")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".stat-card").first()).toBeVisible();
  // Real numbers, not dashes, once the data is there.
  await expect(page.locator(".stat-card strong").first()).toHaveText(/^\d+$/);
  await ctx.close();
});

test("a refused section says so instead of an error", async ({ browser }) => {
  const { ctx, page } = await admin(browser);
  await page.route("**/api/v1/admin/overview", (route) =>
    route.fulfill({ status: 403, contentType: "application/json", body: "{\"error\":\"forbidden\"}" }),
  );
  await page.goto("/admin");
  await expect(page.getByText("You do not have access to this section")).toBeVisible();
  await ctx.close();
});

test("admin tabs are grouped and keep their names", async ({ browser }) => {
  const { ctx, page } = await admin(browser);
  await page.goto("/admin");
  const nav = page.getByRole("navigation", { name: "Admin sections" });
  for (const group of ["Community", "Events and offers", "Money", "Platform"]) {
    await expect(nav.getByRole("group", { name: group })).toBeVisible();
  }
  await expect(nav.getByRole("group", { name: "Money" }).getByRole("button", { name: "Payments", exact: true })).toBeVisible();
  await nav.getByRole("button", { name: "Users", exact: true }).click();
  await expect(nav.getByRole("button", { name: "Users", exact: true })).toHaveAttribute("aria-current", "page");
  // Charts have the same numbers as a table.
  await nav.getByRole("button", { name: "Analytics", exact: true }).click();
  await page.getByText("Show as table").first().click();
  await expect(page.locator(".chart-table table").first()).toBeVisible();
  await ctx.close();
});
