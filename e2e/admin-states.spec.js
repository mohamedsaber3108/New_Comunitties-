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
  for (const group of ["Overview", "People", "Communities", "Content & moderation", "Billing", "Growth & CMS", "Security & ops"]) {
    await expect(nav.getByRole("group", { name: group })).toBeVisible();
  }
  await expect(nav.getByRole("group", { name: "Billing" }).getByRole("tab", { name: "Payments", exact: true })).toBeVisible();
  await nav.getByRole("tab", { name: "Users", exact: true }).click();
  await expect(nav.getByRole("tab", { name: "Users", exact: true })).toHaveAttribute("aria-selected", "true");
  // Charts have the same numbers as a table.
  await nav.getByRole("tab", { name: "Analytics", exact: true }).click();
  await page.getByText("Show as table").first().click();
  await expect(page.locator(".chart-table table").first()).toBeVisible();
  await ctx.close();
});

test("a failed refresh keeps the old numbers under a dated warning; a later 403 replaces them", async ({ browser }) => {
  const { ctx, page } = await admin(browser);
  let mode = "ok";
  await page.route("**/api/v1/admin/overview", (route) =>
    mode === "ok"
      ? route.continue()
      : route.fulfill({
          status: mode === "500" ? 500 : 403,
          contentType: "application/json",
          body: JSON.stringify({ error: mode === "500" ? "server_error" : "forbidden" }),
        }),
  );
  await page.goto("/admin");
  await expect(page.locator(".stat-card").first()).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Admin sections" });
  // Toggling a flag (and back) refreshes every admin load, the overview too.
  const flip = async () => {
    await nav.getByRole("tab", { name: "Feature flags", exact: true }).click();
    const box = page.locator(".toggle-row input[type=checkbox]").first();
    await box.click();
    await expect(page.getByText("Feature flag updated").first()).toBeVisible();
    await box.click();
    await nav.getByRole("tab", { name: "Overview", exact: true }).click();
  };
  mode = "500";
  await flip();
  await expect(page.getByText("Could not refresh. Showing data from")).toBeVisible();
  await expect(page.locator(".stat-card").first()).toBeVisible();
  mode = "403";
  await flip();
  await expect(page.getByText("You do not have access to this section")).toBeVisible();
  await expect(page.locator(".stat-card")).toHaveCount(0);
  await ctx.close();
});

test("a moderator sees only the Reports, Moderation and Content queue tabs", async ({ browser }) => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const email = uniqueEmail("states-mod");
  await signUp(page, { name: "State Mod", email });
  await verifyEmail(email);
  await makeAdmin(email, "moderator");
  await page.goto("/admin");
  const nav = page.getByRole("navigation", { name: "Admin sections" });
  // Moderators work the reports queue, Moderation (PR 34) and the content queue; nothing else, no Exports.
  await expect(nav.getByRole("tab")).toHaveCount(3);
  await expect(nav.getByRole("tab", { name: "Content queue", exact: true })).toBeVisible();
  await expect(nav.getByRole("tab", { name: "Reports", exact: true })).toBeVisible();
  await expect(nav.getByRole("tab", { name: "Moderation", exact: true })).toBeVisible();
  await expect(nav.getByRole("tab", { name: "Exports", exact: true })).toHaveCount(0);
  await ctx.close();
});

test("COM-ADM-05: analytics shows period, last update and a definition for each number", async ({ browser }) => {
  const { ctx, page } = await admin(browser);
  await page.goto("/admin");
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("tab", { name: "Analytics", exact: true }).click();
  await expect(page.locator(".kpi-meta")).toContainText("Period: last 30 days");
  await expect(page.locator(".kpi-meta")).toContainText("Last update");
  const card = page.locator(".stat-card", { hasText: "Total members" });
  await card.getByText("What is this?").click();
  await expect(card.locator(".kpi-def")).toContainText("Accounts that are not deleted");
  await expect(card.locator(".kpi-def")).toContainText("all time");
  await page.getByRole("button", { name: "7 days", exact: true }).click();
  await expect(page.locator(".kpi-meta")).toContainText("last 7 days");
  await ctx.close();
});
