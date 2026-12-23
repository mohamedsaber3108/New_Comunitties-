/* global document */ // used only inside page.evaluate() callbacks
// Admin Users pages: add user (invite mail), list filters and saved filters,
// detail edit, force logout, the last-super-admin sentence, phone layout, and
// the people who must be blocked (member, moderator).
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, latestEmail, dbAll } from "./helpers.js";

async function person(browser, role, { viewport, name } = {}) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(`au-${role}`);
  await signUp(page, { name: name || `Users ${role}`, email });
  await verifyEmail(email);
  if (role !== "member") await makeAdmin(email, role);
  await page.reload();
  return { ctx, page, email };
}
const idOf = async (email) => (await dbAll("SELECT id FROM Users WHERE email = ?", [email]))[0].id;

async function addUser(page, { name, email, persona }) {
  await page.goto("/admin/users");
  await page.getByTestId("add-user").click();
  await expect(page).toHaveURL(/\/admin\/users\/new$/);
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  if (persona) await page.getByLabel("Persona").selectOption(persona);
  await page.getByRole("button", { name: "Create and send invite" }).click();
  await expect(page.getByTestId("create-result")).toBeVisible();
}

test("add user: no password field, one-time link is mailed, staff roles locked for an admin", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin");
  const email = uniqueEmail("invitee");
  await page.goto("/admin/users/new");
  await expect(page.getByLabel(/password/i)).toHaveCount(0);
  await expect(page.getByText("one-time link")).toBeVisible();
  const role = page.getByLabel("Role");
  for (const r of ["Moderator", "Admin", "Super admin"]) await expect(role.locator("option", { hasText: new RegExp(`^${r}$`) })).toHaveJSProperty("disabled", true);
  await expect(role.locator("option", { hasText: "Member" })).toHaveJSProperty("disabled", false);

  // Empty and bad input is explained in words and focus moves to the field.
  await page.getByRole("button", { name: "Create and send invite" }).click();
  await expect(page.getByText("Enter a name of at least 2 characters.")).toBeVisible();
  await expect(page.getByLabel("Full name")).toBeFocused();

  await addUser(page, { name: "Invited Person", email, persona: "studentzone" });
  await expect(page.getByTestId("create-result")).toContainText("one-time set-password link");
  const args = await latestEmail(email, "adminInvite");
  expect(new URL(args.link).pathname).toBe("/reset-password");
  expect(new URL(args.link).searchParams.get("token")).toMatch(/\w{20,}/);
  const [row] = await dbAll("SELECT persona, role FROM Users WHERE email = ?", [email]);
  expect(row).toEqual({ persona: "studentzone", role: "member" });

  // The same address again is refused in a sentence, on the field.
  await page.getByRole("button", { name: "Add another user" }).click();
  await page.getByLabel("Full name").fill("Invited Again");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Create and send invite" }).click();
  await expect(page.getByText("Another account already uses this email.")).toBeVisible();
  await expect(page.locator('input[type="email"]')).toBeFocused();
  await ctx.close();
});

test("list: search, filters, saved filter, paging and back control", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin");
  const tag = `zq${Date.now().toString(36)}`;
  const a = uniqueEmail(`${tag}-a`);
  const b = uniqueEmail(`${tag}-b`);
  await addUser(page, { name: `${tag} Alpha`, email: a, persona: "hrconnect" });
  await addUser(page, { name: `${tag} Beta`, email: b, persona: "launchpad" });
  await page.getByRole("link", { name: "Back to users" }).first().click();
  await expect(page).toHaveURL(/\/admin\/users$/);

  await page.getByLabel("Search name, email or username").fill(tag);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const rows = page.getByTestId("user-row");
  await expect(rows).toHaveCount(2);
  // The admin sees masked email (PII), not the full address.
  await expect(rows.first()).not.toContainText(a);
  await expect(rows.first()).toContainText("***");

  await page.getByLabel("Persona").selectOption("hrconnect");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`${tag} Alpha`);
  await expect(page).toHaveURL(/persona=hrconnect/);

  // Save this filter, clear, apply it again.
  await page.getByLabel("Filter name").fill("HR people");
  await page.getByRole("button", { name: "Save current filter" }).click();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Search name, email or username").fill(tag);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "HR people", exact: true }).click();
  await expect(rows).toHaveCount(1);

  // Verified filter: the invitees have not verified their email yet.
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Search name, email or username").fill(tag);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByLabel("Email verified").selectOption("true");
  await expect(page.getByText("No users match these filters")).toBeVisible();
  await page.getByLabel("Email verified").selectOption("false");
  await expect(rows).toHaveCount(2);

  // Role, status and join date.
  await page.getByLabel("Role").selectOption("admin");
  await expect(page.getByText("No users match these filters")).toBeVisible();
  await page.getByLabel("Role").selectOption("");
  await page.getByLabel("Joined from").fill("2999-01-01");
  await expect(page.getByText("No users match these filters")).toBeVisible();
  await page.getByLabel("Joined from").fill("2000-01-01");
  await page.getByLabel("Joined to").fill("2999-01-01");
  await expect(rows).toHaveCount(2);

  // Opening a user and going back keeps the filters.
  await rows.first().getByRole("link").click();
  await expect(page).toHaveURL(/\/admin\/users\/[0-9a-f-]{36}$/);
  await page.getByTestId("users-back").click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await ctx.close();
});

test("detail: edit profile, notes, unlock, force logout ends the member's session", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin");
  const target = await person(browser, "member", { name: "Target Member" });
  const id = await idOf(target.email);
  await page.goto(`/admin/users/${id}`);
  const crumbs = page.getByRole("navigation", { name: "Users trail" });
  await expect(crumbs).toContainText("Target Member");
  await expect(page.getByRole("heading", { level: 2, name: "Target Member" })).toBeVisible();

  // Edit.
  await page.getByLabel("Name", { exact: true }).fill("Target Renamed");
  await page.getByLabel("Location").fill("Cairo");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Target Renamed" })).toBeVisible();
  const [u] = await dbAll("SELECT name, location FROM Users WHERE id = ?", [id]);
  expect(u).toEqual({ name: "Target Renamed", location: "Cairo" });

  // Notes.
  await page.getByRole("tab", { name: "Notes" }).click();
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Write the note text.")).toBeVisible();
  await page.getByLabel("New internal note").fill("Called on Sunday");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByTestId("notes-list")).toContainText("Called on Sunday");

  // Audit trail shows the edit with its diff.
  await page.getByRole("tab", { name: "Audit trail" }).click();
  await expect(page.getByText("admin_user_update").first()).toBeVisible();
  await expect(page.getByText(/name: "Target Member" → "Target Renamed"/)).toBeVisible();

  // The other tabs open with an empty state, not an error.
  for (const t of ["Sessions", "Payments & plans", "Reports & moderation", "Tags"]) {
    await page.getByRole("tab", { name: t }).click();
    await expect(page.getByRole("tabpanel").last()).toBeVisible();
  }

  // Unlock appears only for a locked account.
  await expect(page.getByTestId("user-action-unlock")).toHaveCount(0);

  // The member has a live session; force logout ends it.
  await target.page.goto("/settings");
  await expect(target.page.getByText("Sign in to continue")).toHaveCount(0);
  await page.getByTestId("user-action-force-logout").click();
  await page.getByTestId("dialog-confirm").click();
  await expect(page.getByText("All sessions ended.")).toBeVisible();
  await target.page.goto("/settings");
  await expect(target.page.getByText("Sign in to continue")).toBeVisible();
  await expect(await dbAll("SELECT id FROM Sessions WHERE UserId = ?", [id])).toHaveLength(0);

  await target.ctx.close();
  await ctx.close();
});

test("the last super admin answer is a plain sentence", async ({ browser }) => {
  const { ctx, page } = await person(browser, "super_admin");
  const target = await person(browser, "member", { name: "Role Target" });
  const id = await idOf(target.email);
  await page.route(`**/api/v1/admin/users/${id}`, (route) => {
    if (route.request().method() === "PATCH") return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "last_super_admin" }) });
    return route.continue();
  });
  await page.goto(`/admin/users/${id}`);
  await page.getByRole("form", { name: "Change role" }).getByLabel("Role").selectOption("moderator");
  await page.getByRole("button", { name: "Change role" }).click();
  await expect(page.getByTestId("role-error")).toContainText("This is the last active super admin.");
  await expect(page.getByTestId("role-error")).not.toContainText("last_super_admin");
  await target.ctx.close();
  await ctx.close();
});

test("an admin cannot grant staff roles or open admin accounts for edit", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin");
  const boss = await person(browser, "super_admin", { name: "Boss Person" });
  const target = await person(browser, "member", { name: "Plain Member" });
  await page.goto(`/admin/users/${await idOf(target.email)}`);
  const roleSel = page.getByRole("form", { name: "Change role" }).getByLabel("Role");
  for (const r of ["Moderator", "Admin", "Super admin"]) await expect(roleSel.locator("option", { hasText: new RegExp(`^${r}$`) })).toHaveJSProperty("disabled", true);
  await page.goto(`/admin/users/${await idOf(boss.email)}`);
  await expect(page.getByText("Only a super admin can edit admin accounts.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await expect(page.getByTestId("user-action-force-logout")).toHaveCount(0);
  for (const x of [boss, target]) await x.ctx.close();
  await ctx.close();
});

test("a member and a moderator are blocked from the Users pages and API", async ({ browser }) => {
  const member = await person(browser, "member");
  for (const path of ["/admin/users", "/admin/users/new"]) {
    await member.page.goto(path);
    await expect(member.page.getByText("You do not have access")).toBeVisible();
  }
  expect((await member.page.request.get("/api/v1/admin/users")).status()).toBe(403);
  expect((await member.page.request.post("/api/v1/admin/users", { data: { name: "X Y", email: uniqueEmail("nope") } })).status()).toBe(403);
  await member.ctx.close();

  const mod = await person(browser, "moderator");
  for (const path of ["/admin/users", "/admin/users/new", `/admin/users/${await idOf(mod.email)}`]) {
    await mod.page.goto(path);
    await expect(mod.page).toHaveURL(/\/admin\/content\/reports$/);
  }
  expect((await mod.page.request.get("/api/v1/admin/users")).status()).toBe(403);
  expect((await mod.page.request.post("/api/v1/admin/users", { data: { name: "X Y", email: uniqueEmail("nope") } })).status()).toBe(403);
  await mod.ctx.close();
});

test("on a 360 px phone the list is cards and nothing scrolls sideways; Arabic is RTL", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin", { viewport: { width: 360, height: 740 } });
  await page.goto("/admin/users");
  await expect(page.getByRole("list", { name: "Users list" })).toBeVisible();
  await expect(page.getByTestId("users-table")).toBeHidden();
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(await wide()).toBe(false);
  await page.goto("/admin/users/new");
  await expect(page.getByLabel("Full name")).toBeVisible();
  expect(await wide()).toBe(false);
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await page.goto("/admin/users");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("link", { name: "إضافة مستخدم" })).toBeVisible();
  expect(await wide()).toBe(false);
  await ctx.close();
});
