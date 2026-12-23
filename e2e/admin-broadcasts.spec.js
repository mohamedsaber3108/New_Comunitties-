/* global document */ // used only inside page.evaluate() callbacks
// Admin broadcasts: template, segment builder with live count and preview, send
// in-app to a test member (who sees the notification), schedule and cancel. The
// email channel is off by default and says why.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, useEnglish, dbAll } from "./helpers.js";

const rand = () => Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6) || "abcdef";

async function person(browser, name, role, viewport) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  await useEnglish(ctx);
  await ctx.addInitScript(() => sessionStorage.setItem("usam-intro-seen", "1"));
  const page = await ctx.newPage();
  const email = uniqueEmail("bcast");
  await signUp(page, { name, email });
  await verifyEmail(email);
  if (role) await makeAdmin(email, role);
  await page.reload();
  return { ctx, page, email };
}
const toast = (page, text) => expect(page.locator(".toast", { hasText: text }).first()).toBeVisible();

test("template, segment, send in-app and see it; schedule and cancel; email says it is off", async ({ browser }) => {
  test.setTimeout(150_000);
  const tag = rand();
  const member = await person(browser, `Bcast Member ${tag}`, null);
  const { ctx, page } = await person(browser, `Bcast Admin ${tag}`, "admin");

  // A tag that only the test member has, so the segment holds exactly one person.
  const tagName = `bc-${tag}`;
  const made = await (await page.request.post("/api/v1/admin/tags", { data: { name: tagName } })).json();
  const [row] = await dbAll("SELECT id FROM Users WHERE email = ?", [member.email]);
  expect((await page.request.post(`/api/v1/admin/users/${row.id}/tags`, { data: { tagId: made.id } })).status()).toBe(201);

  // Template
  await page.goto("/admin/growth/broadcasts");
  await expect(page.getByRole("heading", { level: 1, name: "Broadcasts" })).toBeVisible();
  await page.getByRole("link", { name: "Templates" }).click();
  await page.getByLabel("Template name").fill(`Welcome ${tag}`);
  await page.getByLabel("Subject (English)").fill(`News ${tag}`);
  await page.getByLabel("Body (English)").fill(`Hello {{name}}, this is the ${tag} update`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await toast(page, "Template added");
  await expect(page.locator(`tr[data-name="Welcome ${tag}"]`)).toBeVisible();
  // HTML is refused by the server.
  await page.getByLabel("Template name").fill(`Bad ${tag}`);
  await page.getByLabel("Body (English)").fill("<b>no html</b>");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".toast", { hasText: /Plain text only/ }).first()).toBeVisible();

  // Composer: template, segment by tag, live count, preview, email off.
  await page.goto("/admin/growth/broadcasts/new");
  await expect(page.getByRole("radio", { name: "Email" })).toBeDisabled();
  await expect(page.locator("#bc-email-off")).toContainText("disabled");
  await page.locator("select", { has: page.locator("option", { hasText: "No template" }) }).selectOption({ label: `Welcome ${tag}` });
  await expect(page.getByLabel("Body (English)")).toHaveValue(new RegExp(`${tag} update`));
  await page.getByRole("checkbox", { name: tagName }).check();
  await expect(page.getByTestId("bc-count")).toContainText("Matching recipients: 1");
  await page.getByRole("button", { name: "Preview 20 members" }).click();
  const preview = page.getByTestId("bc-preview");
  await expect(preview.locator("tbody tr")).toHaveCount(1);
  await expect(preview).not.toContainText(member.email);
  await expect(preview).not.toContainText("Bcast Member");

  // Test to me, then send now with the count named.
  await page.getByRole("button", { name: "Send test to me" }).click();
  await toast(page, "Test sent");
  await page.getByRole("button", { name: "Send now" }).click();
  const dlg = page.getByRole("alertdialog");
  await expect(dlg).toContainText("1 members");
  await expect(dlg.getByRole("button", { name: "Send now" })).toBeDisabled();
  await dlg.getByLabel(/Type the recipient count/).fill("1");
  await dlg.getByRole("button", { name: "Send now" }).click();
  await expect(page).toHaveURL(/\/admin\/growth\/broadcasts\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("bc-progress")).toContainText("Sent: 1");

  // The member sees the notification, with their own name filled in.
  await member.page.goto("/notifications");
  await expect(member.page.getByText(`Hello Bcast Member ${tag}, this is the ${tag} update`, { exact: false }).first()).toBeVisible();

  // Schedule for tomorrow, see it in the list, cancel it.
  await page.goto("/admin/growth/broadcasts/new");
  await page.getByLabel("Body (English)").fill(`Scheduled ${tag} for {{name}}`);
  await page.getByLabel("Subject (English)").fill(`Later ${tag}`);
  await page.getByRole("checkbox", { name: tagName }).check();
  await expect(page.getByTestId("bc-count")).toContainText("Matching recipients: 1");
  await page.getByRole("button", { name: "Schedule" }).click();
  const sd = page.getByRole("alertdialog");
  const t = new Date(Date.now() + 26 * 3600_000);
  const pad = (x) => String(x).padStart(2, "0");
  await sd.getByLabel("Send at").fill(`${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${pad(t.getHours())}:${pad(t.getMinutes())}`);
  await sd.getByLabel(/Type the recipient count/).fill("1");
  await sd.getByRole("button", { name: "Schedule" }).click();
  await expect(page).toHaveURL(/\/admin\/growth\/broadcasts\/[0-9a-f-]{36}$/);
  await expect(page.locator(".comm-badge", { hasText: "Scheduled" })).toBeVisible();
  const id = page.url().split("/").pop();
  await page.goto("/admin/growth/broadcasts");
  await expect(page.locator(`tr[data-id="${id}"]`)).toContainText("Scheduled");
  await page.locator(`tr[data-id="${id}"]`).getByRole("link").click();
  await page.getByRole("button", { name: "Cancel broadcast" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel broadcast" }).click();
  await expect(page.locator(".comm-badge", { hasText: "Canceled" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel broadcast" })).toHaveCount(0);
  await expect(page.locator(".bc-trail")).toContainText("broadcast_cancel");

  // The API refuses email while the flag is off, and a member cannot reach it.
  expect((await page.request.post("/api/v1/admin/broadcasts", { data: { channel: "email", segment: {}, bodyEn: "x" } })).status()).toBe(409);
  expect((await member.page.request.get("/api/v1/admin/broadcasts")).status()).toBe(403);
  await member.page.goto("/admin/growth/broadcasts");
  await expect(member.page.getByText("You do not have access")).toBeVisible();

  await ctx.close();
  await member.ctx.close();
});

test("the composer fits a 360px phone and works right-to-left", async ({ browser }) => {
  const { ctx, page } = await person(browser, "Bcast Mobile", "admin", { width: 360, height: 740 });
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await page.goto("/admin/growth/broadcasts/new");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("bc-count")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await ctx.close();
});
