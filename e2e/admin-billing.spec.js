/* global document */ // used only inside page.evaluate() callbacks
// Admin billing pages: plans (create, archive), subscriptions (comp, extend, cancel),
// payments (printable receipt) and revenue. The payment provider is never called.
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, dbAll, dbRun } from "./helpers.js";

const STAMP = Date.now().toString(36);
const CODE = `e2e-${STAMP}`;
const sqlDate = (d) => `${d.toISOString().replace("T", " ").replace("Z", "")} +00:00`;

async function person(browser, { role, lang = "en", viewport, label }) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  await ctx.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
  const page = await ctx.newPage();
  const email = uniqueEmail(label);
  await signUp(page, { name: `${label} ${STAMP}`, email });
  await verifyEmail(email);
  if (role) await makeAdmin(email, role);
  return { ctx, page, email };
}

const fillReason = (page, text = "e2e test reason for this action") => page.getByLabel(/Reason/).fill(text);

test.describe.serial("admin billing", () => {
  let admin;
  let member;
  let memberId;
  let planId;
  let subId;
  let payId;

  test.beforeAll(async ({ browser }) => {
    member = await person(browser, { role: null, label: "billmember" });
    admin = await person(browser, { role: "admin", label: "billadmin" });
    memberId = (await dbAll("SELECT id FROM Users WHERE email = ?", [member.email]))[0].id;
  });
  test.afterAll(async () => {
    await admin?.ctx.close();
    await member?.ctx.close();
  });

  test("a new plan has no price: badge in the list, hidden from the public plans until a price is set", async () => {
    const { page } = admin;
    await page.goto("/admin/billing/plans");
    await expect(page.getByRole("heading", { level: 1, name: "Plans" })).toBeVisible();
    await page.getByRole("button", { name: "New plan" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Plan code").fill(CODE);
    await dlg.getByLabel("Name (Arabic)").fill("خطة اختبار");
    await dlg.getByLabel("Name (English)").fill(`E2E plan ${STAMP}`);
    await dlg.getByLabel("Features, English (one per line)").fill("One\nTwo");
    await dlg.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan created" })).toBeVisible();
    const row = page.getByRole("row", { name: new RegExp(`E2E plan ${STAMP}`) });
    await expect(row).toContainText("Active");
    await expect(row).toContainText("No price - hidden from the site");
    await expect(row).toContainText("Not set");
    planId = (await dbAll("SELECT id FROM Plans WHERE code = ?", [CODE]))[0].id;
    let pub = await (await page.request.get("/api/v1/plans")).json();
    expect(pub.items.some((p) => p.code === CODE)).toBe(false);
    // The pricing page does not list it either.
    await page.goto("/pricing");
    await expect(page.getByRole("heading", { level: 2, name: `E2E plan ${STAMP}` })).toHaveCount(0);
    // Edit: the price fields start empty (not 0); setting a price puts it on sale.
    await page.goto("/admin/billing/plans");
    await row.getByRole("button", { name: "Edit" }).click();
    const edit = page.getByRole("dialog");
    await expect(edit.getByLabel("Monthly price (EGP)")).toHaveValue("");
    await edit.getByLabel("Monthly price (EGP)").fill("10");
    await edit.getByLabel("Yearly price (EGP)").fill("100");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan saved" })).toBeVisible();
    await expect(row).not.toContainText("No price - hidden from the site");
    pub = await (await page.request.get("/api/v1/plans")).json();
    expect(pub.items.some((p) => p.code === CODE)).toBe(true);
  });

  test("comp the free plan to a member (the plan with code free)", async () => {
    const { page } = admin;
    await page.goto("/admin/billing");
    await page.getByRole("button", { name: "Comp a plan" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Search by name or username").fill(`billmember ${STAMP}`);
    await dlg.getByRole("button", { name: "Search" }).click();
    await dlg.getByLabel("Choose the member").selectOption({ index: 1 });
    await dlg.locator("select").nth(1).selectOption({ label: "Free" });
    await expect(dlg).toContainText("A free plan is granted right away");
    await fillReason(dlg);
    await dlg.getByRole("button", { name: "Grant" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan granted" })).toBeVisible();
    await expect(page.getByRole("row", { name: /billmember/ }).filter({ hasText: "Free" })).toBeVisible();
  });

  test("a paid comp shows the second-approver note with a link", async () => {
    const { page } = admin;
    await page.goto("/admin/billing");
    await page.getByRole("button", { name: "Comp a plan" }).click();
    const dlg = page.getByRole("dialog");
    // Any seeded paid plan makes the note appear.
    const paid = (await dbAll("SELECT code, nameEn FROM Plans WHERE monthlyEgp > 0 AND active = 1 LIMIT 1"))[0];
    test.skip(!paid, "no paid plan seeded");
    await dlg.locator("select").nth(0).selectOption({ label: paid.nameEn });
    await expect(dlg).toContainText("second super admin");
    await expect(dlg.getByRole("link", { name: "Open approvals" })).toHaveAttribute("href", "/admin/billing/approvals");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("extend and cancel an active subscription; the reason is required", async () => {
    const now = new Date();
    const end = new Date(now.getTime() + 20 * 86400_000);
    subId = randomUUID();
    await dbRun(
      `INSERT INTO Subscriptions (id, billingCycle, status, amountEgp, provider, startsAt, endsAt, createdAt, updatedAt, UserId, PlanId)
       VALUES (?, 'monthly', 'active', 100, 'paymob', ?, ?, ?, ?, ?, ?)`,
      [subId, sqlDate(now), sqlDate(end), sqlDate(now), sqlDate(now), memberId, planId],
    );
    payId = randomUUID();
    await dbRun(
      `INSERT INTO PaymentAttempts (id, idempotencyKey, amountEgp, currency, status, provider, merchantOrderId, refundedAmountEgp, createdAt, updatedAt, UserId, SubscriptionId)
       VALUES (?, ?, 100, 'EGP', 'paid', 'paymob', ?, 0, ?, ?, ?, ?)`,
      [payId, `e2e-${payId}`, `e2e-order-${payId}`, sqlDate(now), sqlDate(now), memberId, subId],
    );
    const { page } = admin;
    await page.goto("/admin/billing");
    await page.getByLabel("Status").selectOption("active");
    await page.getByRole("button", { name: "Apply" }).click();
    // The list reloads with the filter; wait until the member's Free row is gone.
    await expect(page.getByRole("row", { name: /billmember.*Free/ })).toHaveCount(0);
    const row = page.getByRole("row", { name: /billmember/ });
    await expect(row).toContainText("Active");
    await row.getByRole("button", { name: "Extend" }).click();
    let dlg = page.getByRole("dialog");
    await dlg.getByLabel(/Days/).fill("10");
    await expect(dlg.getByRole("button", { name: "Extend" })).toBeDisabled();
    await fillReason(dlg, "too short");
    await expect(dlg.getByRole("button", { name: "Extend" })).toBeDisabled();
    await fillReason(dlg);
    await dlg.getByRole("button", { name: "Extend" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Subscription extended" })).toBeVisible();
    const after = (await dbAll("SELECT endsAt FROM Subscriptions WHERE id = ?", [subId]))[0].endsAt;
    expect(new Date(after).getTime()).toBeGreaterThan(end.getTime() + 9 * 86400_000);

    await page.getByRole("row", { name: /billmember/ }).getByRole("button", { name: "Cancel" }).click();
    dlg = page.getByRole("dialog");
    await expect(dlg.getByLabel("At the end of the paid term")).toBeChecked();
    await fillReason(dlg);
    await dlg.getByRole("button", { name: "Cancel subscription" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Subscription canceled" })).toBeVisible();
    await expect(page.getByRole("row", { name: /billmember/ })).toContainText("Cancels at term end");
    const s = (await dbAll("SELECT status, canceledAt FROM Subscriptions WHERE id = ?", [subId]))[0];
    expect(s.status).toBe("active");
    expect(s.canceledAt).toBeTruthy();
  });

  test("payments list opens the printable receipt in a new tab", async () => {
    const { page } = admin;
    await page.goto("/admin/billing/payments");
    const row = page.getByRole("row", { name: /billmember/ });
    await expect(row).toContainText("Paid");
    const [popup] = await Promise.all([page.context().waitForEvent("page"), row.getByRole("link", { name: /receipt/i }).click()]);
    await popup.waitForLoadState();
    await expect(popup).toHaveURL(new RegExp(`/api/v1/admin/payments/${payId}/receipt.html$`));
    await expect(popup.locator("body")).toContainText("Payment receipt");
    await popup.close();
  });

  test("revenue page shows totals, the chart and the by-plan table; CSV needs a reason", async () => {
    const { page } = admin;
    await page.goto("/admin/billing/revenue");
    await expect(page.getByRole("heading", { level: 1, name: "Revenue" })).toBeVisible();
    await expect(page.getByText("Gross", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("img", { name: /Bar chart/ })).toBeVisible();
    await expect(page.getByRole("cell", { name: `E2E plan ${STAMP}` })).toBeVisible();
    await page.getByRole("button", { name: "Month" }).click();
    await expect(page.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("img", { name: /Bar chart/ })).toBeVisible();
    await page.getByRole("button", { name: "Export CSV" }).click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.getByRole("button", { name: "Download" })).toBeDisabled();
    await fillReason(dlg);
    const [download] = await Promise.all([page.waitForEvent("download"), dlg.getByRole("button", { name: "Download" }).click()]);
    expect(download.suggestedFilename()).toBe("usam-revenue.csv");
  });

  test("archive hides the plan from the public plans; restore brings it back", async () => {
    const { page } = admin;
    await page.goto("/admin/billing/plans");
    const row = page.getByRole("row", { name: new RegExp(`E2E plan ${STAMP}`) });
    await row.getByRole("button", { name: "Archive" }).click();
    await fillReason(page.getByRole("dialog"));
    await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan archived" })).toBeVisible();
    await expect(row).toContainText("Archived");
    let pub = await (await page.request.get("/api/v1/plans")).json();
    expect(pub.items.some((p) => p.code === CODE)).toBe(false);
    await row.getByRole("button", { name: "Restore" }).click();
    await fillReason(page.getByRole("dialog"));
    await page.getByRole("dialog").getByRole("button", { name: "Restore" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan restored" })).toBeVisible();
    pub = await (await page.request.get("/api/v1/plans")).json();
    expect(pub.items.some((p) => p.code === CODE)).toBe(true);
  });
});

test("billing pages work on a 360px phone (cards, no sideways scroll) and in Arabic", async ({ browser }) => {
  const { ctx, page } = await person(browser, { role: "admin", lang: "ar", viewport: { width: 360, height: 740 }, label: "billphone" });
  for (const path of ["/admin/billing", "/admin/billing/plans", "/admin/billing/payments", "/admin/billing/revenue"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator(".bill-page")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
  // Arabic numbers on the revenue page.
  await expect(page.locator(".bill-card").first()).toContainText(/[٠-٩]/);
  await ctx.close();
});
