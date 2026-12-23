// Admin -> Billing -> Payment gateway: super admin only, settings shown as
// configured/missing (the e2e server has no MPGS values and PAYMENTS_ENABLED=false),
// and "Test connection" is behind a step-up. The gateway itself is covered with
// the mock gateway in server/admin-gateway.test.js.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

const STAMP = Date.now().toString(36);

async function person(browser, role, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(label);
  await signUp(page, { name: `${label} ${STAMP}`, email });
  await verifyEmail(email);
  await makeAdmin(email, role);
  return { ctx, page };
}

test("super admin sees the gateway status without any secret value", async ({ browser }) => {
  const { ctx, page } = await person(browser, "super_admin", "gwsuper");
  await page.goto("/admin/billing/gateway");
  await expect(page.getByRole("heading", { level: 1, name: "Payment gateway" })).toBeVisible();
  await expect(page.getByText("Payments: OFF (PAYMENTS_ENABLED=false)")).toBeVisible();
  for (const name of ["MPGS_MERCHANT_ID", "MPGS_API_PASSWORD", "MPGS_GATEWAY_URL", "MPGS_WEBHOOK_SECRET"]) {
    await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText("Missing");
  }
  await expect(page.getByText(/\/api\/v1\/payments\/mpgs\/notify$/)).toBeVisible();
  await expect(page.getByText("X-Notification-Secret")).toBeVisible();
  await expect(page.getByText("Not run since the server started").or(page.getByText(/·\s*ok/))).toBeVisible();
  // The wide table and long URL stay inside the page at phone width.
  await page.setViewportSize({ width: 360, height: 800 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await ctx.close();
});

test("test connection needs a step-up: without two-step verification it is refused with a clear message", async ({ browser }) => {
  const { ctx, page } = await person(browser, "super_admin", "gwstep");
  await page.goto("/admin/billing/gateway");
  await page.getByRole("button", { name: "Test connection" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("Read-only");
  await dlg.getByLabel("Password").fill("abcdef1234");
  await dlg.getByLabel("Verification or recovery code").fill("123456");
  await dlg.getByRole("button", { name: "Run test" }).click();
  await expect(dlg.getByRole("alert")).toContainText("two-step verification");
  await expect(page.getByTestId("gw-result")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await ctx.close();
});

test("a plain admin does not get the gateway page", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin", "gwadmin");
  await page.goto("/admin/billing/gateway");
  await expect(page).not.toHaveURL(/\/admin\/billing\/gateway/);
  await expect(page.getByRole("heading", { level: 1, name: "Payment gateway" })).toHaveCount(0);
  await ctx.close();
});
