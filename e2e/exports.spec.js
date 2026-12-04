// COM-ADM-08: Admin > Exports is shown to a super admin only; a refusal is
// shown in plain words.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

test.beforeEach(async ({ context }) =>
  context.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  }),
);

test("an admin has no Exports tab; a super admin sees the form and a plain refusal without two-step", async ({ page }) => {
  const email = uniqueEmail("exports");
  await signUp(page, { name: "Export Tester", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  await page.goto("/admin");
  await expect(page.getByRole("button", { name: "Audit log", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Exports", exact: true })).toHaveCount(0);

  await makeAdmin(email, "super_admin");
  await page.goto("/admin?tab=exports");
  await expect(page.getByRole("button", { name: "Exports", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByLabel("What to export").selectOption("members");
  await page.getByLabel("Reason (saved in the audit log)").fill("Quarterly membership review");
  await page.getByLabel("Two-step or recovery code").fill("123456");
  await page.getByRole("button", { name: "Download CSV" }).click();
  const toast = page.locator(".toast.toast-error");
  await expect(toast).toHaveAttribute("role", "alert");
  await expect(toast).toContainText("Turn on two-step sign-in");
});
