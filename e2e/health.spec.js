// COM-ADM-10: Admin > Community health shows the three baseline numbers with
// their definitions and the weekly table.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

test.beforeEach(async ({ context }) =>
  context.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  }),
);

test("an admin sees the community health baseline with definitions and a weekly table", async ({ page }) => {
  const email = uniqueEmail("health");
  await signUp(page, { name: "Health Admin", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  await page.goto("/admin");
  await page.getByRole("tab", { name: "Community health", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/health$/);
  const panel = page.locator(".health-panel");
  await expect(panel.getByText("Weekly active members")).toBeVisible();
  await expect(panel.getByText("Week-4 return")).toBeVisible();
  await expect(panel.getByText("Reports per 100 posts")).toBeVisible();
  await expect(panel.getByText("Baseline only: no target is set.")).toBeVisible();
  await expect(panel.getByText("Dates are in UTC.")).toBeVisible();
  await expect(panel.locator("th", { hasText: "Week (UTC)" })).toHaveCount(1);
  await expect(panel.locator(".kpi-def")).toHaveCount(3);
  await panel.getByText("Show weekly table").click();
  await expect(panel.locator("table tbody tr")).toHaveCount(8);
});
