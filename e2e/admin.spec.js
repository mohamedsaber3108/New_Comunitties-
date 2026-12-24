// Admin and super-admin actions in the real UI: suspend/reinstate (the
// member's live session ends), role change by a super admin, plan pricing that
// flows to the public pricing page, the audit trail of those actions, and the
// event list with cancellation.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, logIn, makeAdmin, verifyEmail, dbAll } from "./helpers.js";

test.beforeEach(async ({ context }) => context.addInitScript(() => localStorage.setItem("usam-lang", "en")));

async function person(browser, name, role) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const email = uniqueEmail(name.toLowerCase().replace(/\W+/g, "-"));
  await signUp(page, { name, email });
  await verifyEmail(email);
  if (role) await makeAdmin(email, role);
  await page.reload();
  return { ctx, page, email, name };
}

test.describe.serial("admin operations", () => {
  test("suspend ends the member's session, login is refused, reinstate restores access", async ({ browser }) => {
    const root = await person(browser, "Root", "super_admin");
    const target = await person(browser, "Tamer");
    await root.page.goto("/admin");
    await root.page.getByRole("tab", { name: "Users", exact: true }).click();
    await root.page.getByLabel("Search name, email or username").fill(target.email);
    await root.page.getByRole("button", { name: "Search", exact: true }).click();
    await root.page.getByTestId("users-table").getByRole("link", { name: "Tamer" }).click();
    const head = root.page.locator(".au-head");
    await expect(head.getByText("Active")).toBeVisible();
    await root.page.getByTestId("user-action-suspend").click();
    await root.page.getByLabel("Reason (optional)").fill("Spam reports");
    await root.page.getByTestId("dialog-confirm").click();
    await expect(head.getByText("Suspended")).toBeVisible();
    const [u] = await dbAll("SELECT status, suspensionReason FROM Users WHERE email = ?", [target.email]);
    expect(u).toEqual({ status: "suspended", suspensionReason: "Spam reports" });

    // The suspended member's existing session no longer works.
    await target.page.goto("/settings");
    await expect(target.page.getByText("Sign in to continue")).toBeVisible();
    await target.page.goto("/login");
    await target.page.getByLabel("Email address").fill(target.email);
    await target.page.getByLabel("Password").fill("abcdef1234");
    await target.page.locator("button.auth-submit").click();
    await expect(target.page.getByText("This account is suspended")).toBeVisible();

    await root.page.getByTestId("user-action-reinstate").click();
    await expect(head.getByText("Active")).toBeVisible();
    await logIn(target.page, { email: target.email });

    // Super admin promotes the member to moderator; they now see the Admin entry.
    await root.page.getByRole("form", { name: "Change role" }).getByLabel("Role").selectOption("moderator");
    await root.page.getByRole("button", { name: "Change role" }).click();
    await expect(head.getByText("Moderator")).toBeVisible();
    // A role change revokes every session of the target (A-03): they are signed
    // out, and must sign in again to pick up the new role.
    await target.page.goto("/settings");
    await expect(target.page.getByText("Sign in to continue")).toBeVisible();
    await logIn(target.page, { email: target.email });
    await expect(target.page.getByRole("link", { name: /^admin$/i })).toBeVisible();

    // The audit log records each action.
    await root.page.getByRole("tab", { name: "Audit log", exact: true }).click();
    await expect(root.page.getByText(/suspend/i).first()).toBeVisible();
    const actions = (await dbAll("SELECT action FROM AuditLogs ORDER BY createdAt")).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["user_suspend", "user_reinstate", "admin_user_update"]));
    await root.ctx.close();
    await target.ctx.close();
  });

  test("an admin changes a plan price and the public pricing page shows it", async ({ browser }) => {
    const admin = await person(browser, "Pricing Admin", "admin");
    // The Plans page (src/admin/billing) edits a plan in a dialog.
    const setPlusPrice = async (price) => {
      await admin.page.goto("/admin/billing/plans");
      await admin.page.getByRole("row", { name: /\(plus\)/ }).getByRole("button", { name: "Edit" }).click();
      const dlg = admin.page.getByRole("dialog");
      await dlg.getByLabel("Monthly price (EGP)").fill(String(price));
      await dlg.getByRole("button", { name: "Save" }).click();
      await expect(admin.page.getByRole("status").filter({ hasText: "Plan saved" })).toBeVisible();
    };
    const [before] = await dbAll("SELECT monthlyEgp FROM Plans WHERE code = 'plus'");
    const original = before.monthlyEgp;
    await setPlusPrice(179);
    const [p] = await dbAll("SELECT monthlyEgp FROM Plans WHERE code = 'plus'");
    expect(p.monthlyEgp).toBe(179);
    await admin.page.goto("/pricing");
    // The page opens on the annual cycle; switch to monthly to see the edit.
    await admin.page.getByRole("button", { name: "Monthly", exact: true }).click();
    await expect(admin.page.getByText(/179/).first()).toBeVisible();
    // Restore so other suites see the seeded price.
    await setPlusPrice(original);
    await admin.ctx.close();
  });

  test("an admin cancels a free event; registrants are told on the event page", async ({ browser }) => {
    const admin = await person(browser, "Events Admin", "admin");
    const guest = await person(browser, "Guest");
    const title = `E2E Cancel Me ${Date.now()}`;
    const when = new Date(Date.now() + 3 * 86400_000);
    const local = new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await admin.page.goto("/admin");
    await admin.page.getByRole("tab", { name: "Events", exact: true }).click();
    const form = admin.page.locator("form", { hasText: "Publish an event" });
    await form.getByLabel("Title").fill(title);
    await form.getByLabel("Starts at").fill(local);
    await form.getByRole("button", { name: "Publish" }).click();
    const row = admin.page.locator(".admin-row", { hasText: title });
    await expect(row).toBeVisible();
    const [{ id }] = await dbAll("SELECT id FROM Events WHERE title = ?", [title]);
    await guest.page.goto(`/events/${id}`);
    await guest.page.getByRole("button", { name: "Register now" }).click();
    await expect(guest.page.getByText("You are registered")).toBeVisible();
    await admin.page.reload();
    await admin.page.getByRole("tab", { name: "Events", exact: true }).click();
    await expect(admin.page.locator(".admin-row", { hasText: title }).getByText(/1\/30 seats/)).toBeVisible();
    await admin.page.locator(".admin-row", { hasText: title }).getByRole("button", { name: "Cancel event" }).click();
    await admin.page.getByRole("alertdialog").getByRole("button", { name: "Cancel event" }).click();
    await expect(admin.page.getByText("Event cancelled")).toBeVisible();
    await guest.page.reload();
    await expect(guest.page.getByText("This event was cancelled.", { exact: false })).toBeVisible();
    await expect(guest.page.getByRole("button", { name: "Register now" })).toHaveCount(0);
    await guest.page.goto("/notifications");
    await expect(guest.page.getByText(`${title} was cancelled`)).toBeVisible();
    await admin.ctx.close();
    await guest.ctx.close();
  });

  test("COM-ADM-01: roles catalogue is read-only, and a refused member shows in the audit log", async ({ browser }) => {
    // Two sign-ups plus two admin tabs: about 30 s alone, more on a busy CI runner.
    test.setTimeout(100_000);
    const admin = await person(browser, "Rana", "admin");
    const member = await person(browser, "Murad");
    // A member who opens the admin page is refused, and that is logged.
    await member.page.goto("/admin");
    await expect(member.page.getByText("You do not have access")).toBeVisible();
    const res = await member.page.request.get("/api/v1/admin/users");
    expect(res.status()).toBe(403);

    await admin.page.goto("/admin");
    await admin.page.getByRole("tab", { name: "Roles", exact: true }).click();
    const table = admin.page.locator("table.roles-table");
    await expect(table).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Super admin/ })).toBeVisible();
    const grant = table.getByRole("row", { name: /Grant admin or super admin/ });
    await expect(grant.getByRole("cell")).toHaveText(["No", "No", "No", "Yes"]);
    // Nothing on the page can change a role.
    await expect(admin.page.locator(".settings-form").getByRole("button")).toHaveCount(0);

    await admin.page.getByRole("tab", { name: "Audit log", exact: true }).click();
    await admin.page.getByLabel("Refused attempts only").check();
    await admin.page.getByRole("button", { name: "Filter", exact: true }).click();
    const row = admin.page.locator(".audit-row", { hasText: "GET /api/v1/admin/users" }).first();
    await expect(row).toBeVisible();
    await expect(row.getByText("access_denied")).toBeVisible();
    await expect(row.getByText("Murad")).toBeVisible();
    await admin.ctx.close();
    await member.ctx.close();
  });
});
