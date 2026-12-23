/* global document */ // used only inside page.evaluate() callbacks
// Admin user actions UI: ban and unban, soft delete and the restore request,
// read-only impersonation with its red banner, bulk confirm-count mismatch,
// CSV import practice check, and bulk tagging.
// Step-up (password + two-step code) uses one recovery code per action, because
// a one-time code can only be used once per 30-second step.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, dbAll, dismissTour } from "./helpers.js";
import { totpAt, currentStep } from "../server/mfa.js";

const PASSWORD = "abcdef1234";
const REASON = "Testing the admin action flow";

async function person(browser, role, { viewport, name } = {}) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(`aua-${role}`);
  await signUp(page, { name: name || `Actions ${role}`, email });
  await verifyEmail(email);
  if (role !== "member") await makeAdmin(email, role);
  await page.reload();
  return { ctx, page, email, codes: [] };
}
const idOf = async (email) => (await dbAll("SELECT id FROM Users WHERE email = ?", [email]))[0].id;

// Turn on two-step sign-in through the API and keep the recovery codes for step-up.
async function enableMfa(p) {
  const setup = await p.page.request.post("/api/v1/auth/mfa/setup", { data: {} });
  expect(setup.ok()).toBe(true);
  const { secret } = await setup.json();
  const on = await p.page.request.post("/api/v1/auth/mfa/enable", { data: { code: totpAt(secret, currentStep()) } });
  expect(on.ok()).toBe(true);
  p.codes = (await on.json()).recoveryCodes;
}
async function fillStepUp(p, page = p.page) {
  await page.getByTestId("dialog-password").fill(PASSWORD);
  await page.getByTestId("dialog-code").fill(p.codes.shift());
}

test("ban asks for reason and code, shows a Banned mark, and unban reverses it", async ({ browser }) => {
  const admin = await person(browser, "admin");
  await enableMfa(admin);
  const target = await person(browser, "member", { name: "Ban Target" });
  const id = await idOf(target.email);
  const { page } = admin;
  await page.goto(`/admin/users/${id}`);
  await expect(page.getByRole("heading", { level: 2, name: "Ban Target" })).toBeVisible();
  await expect(page.getByTestId("user-action-unban")).toHaveCount(0);

  await page.getByTestId("user-action-ban").click();
  // The confirm button waits for the password and the code.
  await expect(page.getByTestId("dialog-confirm")).toBeDisabled();
  await page.getByTestId("dialog-reason").fill("too short");
  await fillStepUp({ codes: ["000000"] }, page);
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByText("Write a reason of at least 10 characters.")).toBeVisible();
  // A wrong code is explained and the dialog stays open.
  await page.getByTestId("dialog-reason").fill(REASON);
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByTestId("dialog-error")).toContainText("The verification code is not right");
  expect((await dbAll("SELECT bannedAt FROM Users WHERE id = ?", [id]))[0].bannedAt).toBeNull();

  await page.getByTestId("dialog-reason").fill(REASON);
  await fillStepUp(admin);
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByText("Account banned and its sessions ended.")).toBeVisible();
  await expect(page.getByTestId("banned-pill")).toBeVisible();
  await expect(page.getByTestId("user-action-ban")).toHaveCount(0);
  const [row] = await dbAll("SELECT status, bannedAt FROM Users WHERE id = ?", [id]);
  expect(row.status).toBe("suspended");
  expect(row.bannedAt).not.toBeNull();

  // The banned member cannot use the site.
  await target.page.goto("/settings");
  await expect(target.page.getByText("Sign in to continue")).toBeVisible();

  // Unban needs a reason only.
  await page.getByTestId("user-action-unban").click();
  await expect(page.getByTestId("dialog-password")).toHaveCount(0);
  await page.getByTestId("dialog-reason").fill(REASON);
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByText("Ban lifted. The account is active again.")).toBeVisible();
  await expect(page.getByTestId("banned-pill")).toHaveCount(0);
  expect((await dbAll("SELECT status, bannedAt FROM Users WHERE id = ?", [id]))[0]).toEqual({ status: "active", bannedAt: null });
  await target.ctx.close();
  await admin.ctx.close();
});

test("soft delete, then a restore request waits for a second super admin", async ({ browser }) => {
  const boss = await person(browser, "super_admin");
  await enableMfa(boss);
  const target = await person(browser, "member", { name: "Delete Target" });
  const id = await idOf(target.email);
  const { page } = boss;
  await page.goto(`/admin/users/${id}`);
  await expect(page.getByTestId("user-action-restore")).toHaveCount(0);
  await expect(page.getByTestId("user-action-purge")).toHaveCount(0);

  await page.getByTestId("user-action-soft-delete").click();
  await expect(page.getByRole("alertdialog")).toContainText("a restore needs a second super admin's approval");
  await page.getByTestId("dialog-reason").fill(REASON);
  await fillStepUp(boss);
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByText(/Account deleted\./)).toBeVisible();
  expect((await dbAll("SELECT isDeleted, status FROM Users WHERE id = ?", [id]))[0]).toEqual({ isDeleted: 1, status: "deleted" });
  await expect(page.getByTestId("user-action-soft-delete")).toHaveCount(0);

  // Restore: the first call only creates the approval request.
  await page.getByTestId("user-action-restore").click();
  await expect(page.getByTestId("dialog-note")).toContainText("A second super admin must approve this");
  await page.getByTestId("dialog-reason").fill(REASON);
  await fillStepUp(boss);
  await page.getByRole("button", { name: "Send approval request" }).click();
  const waiting = page.getByTestId("approval-waiting-restore");
  await expect(waiting).toContainText("Waiting for a second super admin");
  await expect(waiting.getByTestId("open-approvals")).toHaveAttribute("href", "/admin/billing/approvals");
  const [req] = await dbAll("SELECT status, requestedById FROM ApprovalRequests WHERE action = 'restore_user' AND targetId = ?", [id]);
  expect(req.status).toBe("pending");
  expect((await dbAll("SELECT isDeleted FROM Users WHERE id = ?", [id]))[0].isDeleted).toBe(1);

  // Finishing before anyone approved is refused in words, and the notice stays.
  await waiting.getByTestId("approval-finish-restore").click();
  await page.getByTestId("dialog-reason").fill(REASON);
  await fillStepUp(boss);
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByTestId("dialog-error")).toContainText("still waiting for a second super admin");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(waiting).toBeVisible();

  // The notice survives a reload (kept for this browser tab).
  await page.reload();
  await expect(page.getByTestId("approval-waiting-restore")).toBeVisible();
  await target.ctx.close();
  await boss.ctx.close();
});

test("impersonation: red banner on member pages, writes refused in words, Exit returns to the admin", async ({ browser }) => {
  const admin = await person(browser, "admin");
  await enableMfa(admin);
  const target = await person(browser, "member", { name: "Viewed Member" });
  const id = await idOf(target.email);
  const { page } = admin;
  await page.goto(`/admin/users/${id}`);
  await expect(page.getByTestId("impersonation-banner")).toHaveCount(0);
  await page.getByTestId("user-action-impersonate").click();
  await expect(page.getByRole("alertdialog")).toContainText("read-only");
  await page.getByTestId("dialog-reason").fill(REASON);
  await fillStepUp(admin);
  await page.getByTestId("dialog-confirm").click();
  await expect(page).toHaveURL(/\/home$/);
  await dismissTour(page);

  const banner = page.getByTestId("impersonation-banner");
  await expect(banner).toBeVisible();
  await expect(banner.getByTestId("imp-who")).toHaveText("Viewed Member");
  await expect(banner.getByTestId("imp-left")).toContainText("min left");
  await expect(banner).toHaveCSS("background-color", "rgb(180, 35, 24)");
  // /me tells the page who is behind the session.
  const me = await (await page.request.get("/api/v1/me")).json();
  expect(me.impersonation).toMatchObject({ active: true, readOnly: true });

  // The banner follows the member to other pages. A save is refused with a sentence.
  await page.goto("/settings");
  await expect(banner).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Changed While Viewing");
  await page.getByLabel("Name", { exact: true }).press("Enter");
  await expect(page.getByTestId("imp-note")).toContainText("read-only mode, so nothing was saved");
  expect((await dbAll("SELECT name FROM Users WHERE id = ?", [id]))[0].name).toBe("Viewed Member");
  const audit = await dbAll("SELECT action FROM AuditLogs WHERE action = 'impersonation_write_refused' AND subjectId = ?", [id]);
  expect(audit.length).toBeGreaterThan(0);

  // Exit ends the viewing session and returns to the admin session.
  await banner.getByTestId("imp-exit").click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByTestId("impersonation-banner")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Users" })).toBeVisible();
  const after = await (await page.request.get("/api/v1/me")).json();
  expect(after.impersonation).toBeUndefined();
  expect(after.user.name).toBe("Actions admin");
  await target.ctx.close();
  await admin.ctx.close();
});

test("bulk: the typed count must match, then the action runs; a saved filter shows its member count", async ({ browser }) => {
  const admin = await person(browser, "admin");
  await enableMfa(admin);
  const tag = `bk${Date.now().toString(36)}`;
  const a = await person(browser, "member", { name: `${tag} Alpha` });
  const b = await person(browser, "member", { name: `${tag} Beta` });
  const { page } = admin;
  await page.goto("/admin/users");
  await page.getByLabel("Search name, email or username").fill(tag);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const rows = page.getByTestId("user-row");
  await expect(rows).toHaveCount(2);

  // Saved filter: the count shows next to the name, and the name button keeps its text.
  await page.getByLabel("Filter name").fill("Bulk group");
  await page.getByRole("button", { name: "Save current filter" }).click();
  await expect(page.getByRole("button", { name: "Bulk group", exact: true })).toBeVisible();
  await expect(page.getByTestId("preset-count").first()).toHaveText("2 members");

  await expect(page.getByTestId("bulk-bar")).toHaveCount(0);
  await page.getByTestId("select-page").check();
  await expect(page.getByTestId("bulk-count")).toHaveText("2 selected");
  await page.getByTestId("bulk-suspend").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Suspend 2 users");
  await page.getByTestId("dialog-reason").fill(REASON);
  const code = admin.codes[0];
  await fillStepUp({ codes: [code] }, page);
  await page.getByTestId("dialog-count").fill("3");
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByTestId("dialog-error")).toContainText("The number you typed (3) does not match the 2 selected users");
  expect(await dbAll("SELECT status FROM Users WHERE email IN (?, ?)", [a.email, b.email])).toEqual([{ status: "active" }, { status: "active" }]);

  // The same code is still unused (the count is checked before the code).
  await page.getByTestId("dialog-reason").fill(REASON);
  await fillStepUp({ codes: [code] }, page);
  await page.getByTestId("dialog-count").fill("2");
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByText("Suspended 2 of 2.")).toBeVisible();
  expect(await dbAll("SELECT status FROM Users WHERE email IN (?, ?)", [a.email, b.email])).toEqual([{ status: "suspended" }, { status: "suspended" }]);
  await expect(page.getByTestId("bulk-bar")).toHaveCount(0);
  await a.ctx.close();
  await b.ctx.close();
  await admin.ctx.close();
});

test("CSV import: practice check lists every row, then the real run creates only the valid ones", async ({ browser }) => {
  const admin = await person(browser, "admin");
  const { page } = admin;
  const good = uniqueEmail("csv-good");
  const csv = `name,email,username\r\nGood Person,${good},\r\nBad Email Person,not-an-email,\r\nTaken Person,${admin.email},\r\n`;
  await page.goto("/admin/users");
  await page.getByTestId("open-import").click();
  await expect(page.getByTestId("import-check")).toBeDisabled();
  await page.getByTestId("import-file").setInputFiles({ name: "people.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByTestId("import-check").click();
  await expect(page.getByTestId("import-summary")).toContainText("3 rows, 1 valid, 2 with a problem. Nothing has been created yet.");
  const rows = page.getByTestId("import-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveAttribute("data-ok", "true");
  await expect(rows.nth(1)).toContainText("Invalid email");
  await expect(rows.nth(2)).toContainText("Email already used");
  // The practice check created nothing.
  expect(await dbAll("SELECT id FROM Users WHERE email = ?", [good])).toHaveLength(0);

  await page.getByTestId("import-run").click();
  await expect(page.getByTestId("import-result")).toContainText("1 created, 2 failed");
  expect(await dbAll("SELECT role FROM Users WHERE email = ?", [good])).toEqual([{ role: "member" }]);
  await admin.ctx.close();
});

test("a CSV with a wrong header is explained and nothing is shown as checked", async ({ browser }) => {
  const admin = await person(browser, "admin");
  const { page } = admin;
  await page.goto("/admin/users");
  await page.getByTestId("open-import").click();
  await page.getByTestId("import-file").setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from("fullname,mail\r\nA B,a@example.test\r\n") });
  await page.getByTestId("import-check").click();
  await expect(page.getByTestId("import-error")).toContainText("The header row is not valid");
  await expect(page.getByTestId("import-report")).toHaveCount(0);
  await admin.ctx.close();
});

test("bulk tag: add a tag to the selected users (up to 100) through the tags route", async ({ browser }) => {
  const admin = await person(browser, "admin");
  const tag = `bt${Date.now().toString(36)}`;
  const a = await person(browser, "member", { name: `${tag} One` });
  const b = await person(browser, "member", { name: `${tag} Two` });
  const { page } = admin;
  const made = await page.request.post("/api/v1/admin/tags", { data: { name: `vip-${tag}` } });
  expect(made.ok()).toBe(true);
  const tagId = (await made.json()).id;
  await page.goto("/admin/users");
  await page.getByLabel("Search name, email or username").fill(tag);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const rows = page.getByTestId("user-row");
  await expect(rows).toHaveCount(2);
  await rows.nth(0).getByTestId("select-user").check();
  await rows.nth(1).getByTestId("select-user").check();
  await page.getByTestId("bulk-tag").click();
  await expect(page.getByRole("alertdialog")).toContainText("Add a tag to 2 users");
  await page.getByTestId("bulk-tag-select").selectOption({ label: `vip-${tag}` });
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByText("Tag added to 2 users. 0 already had it.")).toBeVisible();
  const links = await dbAll("SELECT UserId FROM UserTags WHERE TagId = ?", [tagId]);
  expect(links).toHaveLength(2);
  await expect(page.getByTestId("bulk-bar")).toHaveCount(0);
  await expect(rows.first()).toContainText(`vip-${tag}`);
  await a.ctx.close();
  await b.ctx.close();
  await admin.ctx.close();
});

test("on a 360 px phone the bulk bar and dialog fit, and Arabic is RTL", async ({ browser }) => {
  const admin = await person(browser, "admin", { viewport: { width: 360, height: 740 } });
  const member = await person(browser, "member", { name: "Phone Member" });
  const { page } = admin;
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  await page.goto("/admin/users");
  await page.getByLabel("Search name, email or username").fill("Phone Member");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByTestId("select-user-card").first().check();
  await expect(page.getByTestId("bulk-bar")).toBeVisible();
  expect(await wide()).toBe(false);
  await page.getByTestId("bulk-suspend").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect(await wide()).toBe(false);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("open-import").click();
  expect(await wide()).toBe(false);
  await page.keyboard.press("Escape");

  await admin.ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await page.goto("/admin/users");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByLabel("بحث بالاسم أو البريد أو اسم المستخدم").fill("Phone Member");
  await page.getByRole("button", { name: "بحث", exact: true }).click();
  await page.getByTestId("select-user-card").first().check();
  await expect(page.getByTestId("bulk-count")).toHaveText("1 محدَّد");
  await page.getByTestId("bulk-suspend").click();
  await expect(page.getByRole("alertdialog")).toContainText("إيقاف 1 مستخدم");
  expect(await wide()).toBe(false);
  await member.ctx.close();
  await admin.ctx.close();
});
