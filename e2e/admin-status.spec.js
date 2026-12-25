// COM-ADM-04: system status (set or not, never a value) and the in-app
// admin inbox (what, impact, open link, mark as seen).
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, makeAdmin, verifyEmail } from "./helpers.js";

async function admin(browser) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const email = uniqueEmail("status-admin");
  await signUp(page, { name: "Status Admin", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  return { ctx, page };
}

test("inbox shows an open contact request; Open goes to the tab; Mark as seen hides it", async ({ browser }) => {
  const { ctx, page } = await admin(browser);
  const res = await page.request.post("/api/v1/contact", {
    data: { name: "Inbox Visitor", email: uniqueEmail("visitor"), topic: "general", message: "Please call me back about a partnership." },
  });
  expect(res.ok()).toBe(true);
  await page.goto("/admin");
  const inbox = page.locator("section.admin-inbox");
  await expect(inbox.getByRole("heading", { name: /Needs your attention/ })).toBeVisible();
  const row = inbox.locator(".inbox-row", { hasText: "Open contact requests" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Open: Open contact requests", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Admin sections" }).getByRole("tab", { name: "Contact", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("tab", { name: "Overview", exact: true }).click();
  await inbox.locator(".inbox-row", { hasText: "Open contact requests" }).getByRole("button", { name: "Mark as seen: Open contact requests", exact: true }).click();
  await expect(inbox.locator(".inbox-row", { hasText: "Open contact requests" })).toHaveCount(0);
  // Focus stays on the section heading after the row goes away.
  await expect(inbox.getByRole("heading", { name: /Needs your attention/ })).toBeFocused();
  // An unknown ?tab= value falls back to Overview.
  await page.goto("/admin?tab=nope");
  await expect(page.getByRole("navigation", { name: "Admin sections" }).getByRole("tab", { name: "Overview", exact: true })).toHaveAttribute("aria-selected", "true");
  // A deep link opens a tab directly.
  await page.goto("/admin?tab=status");
  await expect(page.getByRole("heading", { name: "System status", level: 2 })).toBeVisible();
  await ctx.close();
});

test("system status shows integrations as set or not, with env names, never values", async ({ browser }) => {
  const { ctx, page } = await admin(browser);
  await page.goto("/admin");
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("tab", { name: "System status", exact: true }).click();
  const table = page.locator(".admin-status table").filter({ hasText: "MPGS_API_PASSWORD" });
  await expect(table).toBeVisible();
  const payments = table.getByRole("row", { name: /Card payments \(MPGS\)/ });
  await expect(payments.getByRole("cell").first()).toHaveText("Not set");
  await expect(payments).toContainText("MPGS_API_PASSWORD");
  await expect(page.locator("body")).not.toContainText(/paymob/i);
  // The e2e server sets MFA_ENCRYPTION_KEY; its value must never reach the page.
  await expect(page.locator("body")).not.toContainText("00112233445566778899aabbccddeeff");
  await expect(page.getByText(/No backup found on this server|Backup folder not found|Last backup:/)).toBeVisible();
  await ctx.close();
});

test("system status shows request numbers, queue sizes and the CSP violations table", async ({ browser }) => {
  const { ctx, page } = await admin(browser);
  // A browser sends reports without a cookie or origin, as a plain POST.
  const report = await page.request.post("/api/v1/csp-report", {
    headers: { "Content-Type": "application/csp-report" },
    data: JSON.stringify({ "csp-report": { "effective-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js?token=abc", "document-uri": "http://127.0.0.1/" } }),
  });
  expect(report.status()).toBe(204);
  await page.goto("/admin?tab=status");
  const metrics = page.getByTestId("status-metrics");
  await expect(metrics).toBeVisible();
  await expect(metrics.getByRole("row", { name: /Latency p95/ })).toContainText(/\d+ ms/);
  await expect(metrics.getByRole("row", { name: /Background jobs failed/ })).toBeVisible();
  const csp = page.getByTestId("status-csp");
  await expect(csp.getByRole("row", { name: /script-src-elem.*evil\.example/ })).toBeVisible();
  // Only the host is kept, never the path or query.
  await expect(page.locator("body")).not.toContainText("token=abc");
  await ctx.close();
});
