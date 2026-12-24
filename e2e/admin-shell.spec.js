// Admin console shell: nested routes under /admin, the grouped sidebar, the
// role check in the route guard, old ?tab= links, and the mobile drawer.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

async function person(browser, role, viewport) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(`shell-${role}`);
  await signUp(page, { name: `Shell ${role}`, email });
  await verifyEmail(email);
  if (role !== "member") await makeAdmin(email, role);
  return { ctx, page, email };
}

const sections = (page) => page.getByRole("navigation", { name: "Admin sections" });
const selected = (page, name) => expect(sections(page).getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");

test("a guest opening a deep admin URL signs in and returns to it", async ({ browser, page, context }) => {
  const { ctx, email } = await person(browser, "admin");
  await ctx.close();
  await context.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  await page.goto("/admin/billing/plans");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("abcdef1234");
  await page.locator("button.auth-submit").click();
  await expect(page).toHaveURL(/\/admin\/billing\/plans$/);
  await selected(page, "Plans");
});

test("a member is blocked on every admin URL", async ({ browser }) => {
  const { ctx, page } = await person(browser, "member");
  for (const path of ["/admin", "/admin/users", "/admin/billing/plans", "/admin/settings"]) {
    await page.goto(path);
    await expect(page.getByText("You do not have access")).toBeVisible();
    await expect(sections(page)).toHaveCount(0);
  }
  await ctx.close();
});

test("an admin sees the groups, not the super-admin sections; deep links and breadcrumb work", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin");
  await page.goto("/admin");
  const nav = sections(page);
  for (const group of ["Overview", "People", "Communities", "Content & moderation", "Billing", "Growth & CMS", "Security & ops"]) {
    await expect(nav.getByRole("group", { name: group })).toBeVisible();
  }
  await expect(nav.getByRole("group", { name: "Settings" })).toHaveCount(0);
  await expect(nav.getByRole("tab", { name: "Exports", exact: true })).toHaveCount(0);
  // Broadcasts sits in Growth & CMS and opens its own page.
  await expect(nav.getByRole("group", { name: "Growth & CMS" }).getByRole("tab", { name: "Broadcasts", exact: true })).toBeVisible();

  // Sidebar click changes the address and the breadcrumb.
  await nav.getByRole("tab", { name: "Users", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await selected(page, "Users");
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs).toContainText("Admin");
  await expect(crumbs).toContainText("People");
  await expect(page.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();

  // Direct URLs work, including nested ones and the user placeholder.
  await page.goto("/admin/ops/audit");
  await selected(page, "Audit log");
  await page.goto("/admin/communities");
  await selected(page, "Communities");
  await page.goto("/admin/users/abc123");
  await expect(page.getByText("We could not find this user")).toBeVisible();
  await selected(page, "Users");

  // Old links redirect; a super-admin URL sends an admin back to Overview.
  await page.goto("/admin?tab=hubcontent");
  await expect(page).toHaveURL(/\/admin\/content\/pages$/);
  await selected(page, "Page content");
  await page.goto("/admin?tab=nope");
  await expect(page).toHaveURL(/\/admin$/);
  await selected(page, "Overview");
  for (const path of ["/admin/ops/exports", "/admin/settings", "/admin?tab=exports"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin$/);
  }
  await ctx.close();
});

test("a super admin also sees Exports and Settings", async ({ browser }) => {
  const { ctx, page } = await person(browser, "super_admin");
  await page.goto("/admin/settings");
  await expect(sections(page).getByRole("group", { name: "Settings" })).toBeVisible();
  await selected(page, "Site settings");
  await expect(page.getByRole("heading", { name: "Site settings" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "General", exact: true })).toBeVisible();
  await page.goto("/admin?tab=exports");
  await expect(page).toHaveURL(/\/admin\/ops\/exports$/);
  await selected(page, "Exports");
  await ctx.close();
});

test("a moderator is limited to the content queue, Reports and Moderation in the guard", async ({ browser }) => {
  const { ctx, page } = await person(browser, "moderator");
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/content\/reports$/);
  await expect(sections(page).getByRole("tab")).toHaveCount(3);
  for (const path of ["/admin/billing/plans", "/admin/users", "/admin?tab=audit", "/admin/settings"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/content\/reports$/);
  }
  await page.goto("/admin/content/moderation");
  await selected(page, "Moderation");
  await ctx.close();
});

test("on a phone the sidebar is a drawer that closes after choosing a section", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin", { width: 390, height: 800 });
  await page.goto("/admin");
  const nav = sections(page);
  await expect(nav).toBeHidden();
  const menu = page.getByRole("button", { name: "Admin menu" });
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(nav).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nav).toBeHidden();
  await menu.click();
  await nav.getByRole("tab", { name: "Plans", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/billing\/plans$/);
  await expect(nav).toBeHidden();
  await ctx.close();
});

test("the shell works in Arabic (RTL)", async ({ browser }) => {
  const { ctx, page } = await person(browser, "admin");
  // Init scripts run in the order added, so this one wins over the English default.
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await page.goto("/admin/billing");
  await expect(page.getByRole("navigation", { name: "أقسام الإدارة" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "مسار التنقل" })).toContainText("الفوترة");
  await ctx.close();
});
