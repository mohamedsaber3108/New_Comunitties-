/* global document, window */ // used only inside page.evaluate() callbacks
// Admin ops pages: job scheduler, error log viewer, audit CSV export, backups
// and product events. Backups are never taken or restored here (no database
// tools on the test server); the page frame and the guards are checked.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

const STAMP = Date.now().toString(36);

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
  await makeAdmin(email, role);
  return { ctx, page, email };
}

const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test.describe.serial("admin ops", () => {
  let sa;
  let ad;

  test.beforeAll(async ({ browser }) => {
    sa = await person(browser, { role: "super_admin", label: "opssuper" });
    ad = await person(browser, { role: "admin", label: "opsadmin" });
  });
  test.afterAll(async () => {
    await sa.ctx.close();
    await ad.ctx.close();
  });

  test("jobs page lists the scheduled jobs; only a super admin can run housekeeping now", async () => {
    await sa.page.goto("/admin/ops/jobs");
    const table = sa.page.getByTestId("jobs-table");
    await expect(table).toBeVisible();
    const row = table.getByRole("row", { name: /Data housekeeping/ });
    await expect(row).toBeVisible();
    await expect(table.getByRole("row", { name: /Payment maintenance/ })).toBeVisible();
    await expect(table.getByTestId("run-now-payment_maintenance")).toHaveCount(0);
    await sa.page.getByTestId("run-now-housekeeping").click();
    await expect(sa.page.getByText("The job finished.")).toBeVisible();
    await expect(row.getByText("Succeeded")).toBeVisible();

    await ad.page.goto("/admin/ops/jobs");
    await expect(ad.page.getByTestId("jobs-table")).toBeVisible();
    await expect(ad.page.getByTestId("run-now-housekeeping")).toHaveCount(0);
    // The server refuses the call even if a button were forced.
    const denied = await ad.page.request.post("/api/v1/admin/ops/jobs/housekeeping/run", { data: {} });
    expect(denied.status()).toBe(403);
    const notAllowed = await sa.page.request.post("/api/v1/admin/ops/jobs/payment_maintenance/run", { data: {} });
    expect(notAllowed.status()).toBe(403);
  });

  test("log viewer is super admin only and its entries carry no email address", async () => {
    await sa.page.goto("/admin/ops/logs");
    await expect(sa.page.getByRole("button", { name: "Refresh" })).toBeVisible();
    await expect(sa.page.getByText(/last 500 warnings and errors/)).toBeVisible();
    const res = await sa.page.request.get("/api/v1/admin/ops/logs");
    expect(res.status()).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    await sa.page.getByLabel("Level").selectOption("error");
    await sa.page.getByRole("button", { name: "Filter" }).click();
    await expect(sa.page.getByRole("button", { name: "Refresh" })).toBeVisible();

    expect((await ad.page.request.get("/api/v1/admin/ops/logs")).status()).toBe(403);
    await ad.page.goto("/admin/ops/logs");
    await expect(ad.page.getByRole("button", { name: "Refresh" })).toHaveCount(0);
    await expect(ad.page.getByRole("navigation", { name: "Admin sections" }).getByRole("tab", { name: "Error log", exact: true })).toHaveCount(0);
  });

  test("audit export needs a reason and a range of at most 90 days", async () => {
    await ad.page.goto("/admin/ops/audit");
    const card = ad.page.getByTestId("audit-export");
    await expect(card).toBeVisible();
    let posted = 0;
    ad.page.on("request", (r) => r.url().endsWith("/api/v1/admin/audit/export") && posted++);
    await card.getByRole("button", { name: "Export CSV" }).click();
    await expect(card.getByRole("alert")).toContainText("Write a reason");
    expect(posted).toBe(0);
    // The server says the same when the page is bypassed.
    const noReason = await ad.page.request.post("/api/v1/admin/audit/export", { data: { from: "2026-01-01", to: "2026-01-10" } });
    expect(noReason.status()).toBe(400);
    const tooLong = await ad.page.request.post("/api/v1/admin/audit/export", { data: { reason: "quarterly access review", from: "2026-01-01", to: "2026-04-01" } });
    expect(tooLong.status()).toBe(400);
    expect((await tooLong.json()).error).toBe("range_too_long_90");

    await card.getByLabel(/Reason/).fill("quarterly access review");
    const reply = ad.page.waitForResponse((r) => r.url().endsWith("/api/v1/admin/audit/export"));
    await card.getByRole("button", { name: "Export CSV" }).click();
    const r = await reply;
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("text/csv");
    // The browser turns the reply into a download, so read the file through the API.
    const file = await ad.page.request.post("/api/v1/admin/audit/export", { data: { reason: "quarterly access review", from: "2026-01-01", to: "2026-01-31" } });
    expect(file.status()).toBe(200);
    expect((await file.text()).startsWith("createdAt,id,action")).toBe(true);
  });

  test("events page says product events are off and never offers to turn them on", async () => {
    await ad.page.goto("/admin/ops/events");
    await expect(ad.page.getByTestId("events-off")).toContainText("Product events are off");
    await expect(ad.page.getByRole("button", { name: /turn on|enable/i })).toHaveCount(0);
  });

  test("backups page warns that restore is never done here; an admin cannot open it", async () => {
    await sa.page.goto("/admin/ops/backups");
    await expect(sa.page.getByRole("note")).toContainText("never done from this page");
    await expect(sa.page.getByTestId("backup-now")).toBeEnabled();
    expect((await ad.page.request.get("/api/v1/admin/ops/backups")).status()).toBe(403);
    await ad.page.goto("/admin/ops/backups");
    await expect(ad.page).not.toHaveURL(/\/admin\/ops\/backups$/);
  });

  test("Arabic RTL and a 360px phone: no sideways scroll", async ({ browser }) => {
    const mobile = await person(browser, { role: "super_admin", lang: "ar", viewport: { width: 360, height: 740 }, label: "opsmobile" });
    for (const path of ["/admin/ops/jobs", "/admin/ops/backups", "/admin/ops/logs", "/admin/ops/events", "/admin/ops/audit"]) {
      await mobile.page.goto(path);
      await expect(mobile.page.getByRole("navigation", { name: /.+/ }).first()).toBeVisible();
      await expect(mobile.page.locator(".bill-page")).toBeVisible();
      await expect(mobile.page.getByText(/جارٍ التحميل/)).toHaveCount(0);
      expect(await noSideScroll(mobile.page), path).toBe(true);
    }
    await mobile.page.goto("/admin/ops/backups");
    await expect(mobile.page.getByRole("note")).toContainText("استعادة قاعدة البيانات");
    expect(await mobile.page.evaluate(() => document.documentElement.dir)).toBe("rtl");
    await mobile.ctx.close();
  });
});
