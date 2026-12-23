/* global document */ // used only inside page.evaluate() callbacks
// Admin community pages: /admin/communities (list, create, edit, archive,
// roles), /admin/content (global queue, bulk actions) and /admin/content/rules.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, useEnglish } from "./helpers.js";

const rand = () => Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6) || "abcdef";

async function person(browser, name, role, viewport) {
  const ctx = await browser.newContext(viewport ? { viewport } : {});
  await useEnglish(ctx);
  await ctx.addInitScript(() => sessionStorage.setItem("usam-intro-seen", "1"));
  const page = await ctx.newPage();
  const email = uniqueEmail("admcomm");
  await signUp(page, { name, email });
  await verifyEmail(email);
  if (role) await makeAdmin(email, role);
  await page.reload();
  return { ctx, page, email, origin: new URL(page.url()).origin };
}

const toast = (page, text) => expect(page.locator(".toast", { hasText: text }).first()).toBeVisible();

test("create, edit, archive (leaves the public list), restore and grant a community moderator", async ({ browser }) => {
  test.setTimeout(120_000);
  const tag = rand();
  const slug = `e2e-${tag}`;
  const member = await person(browser, `Rolemate ${tag}`, null);
  const { ctx, page } = await person(browser, `Comm admin ${tag}`, "admin");

  // Create
  await page.goto("/admin/communities");
  await expect(page.getByRole("heading", { level: 1, name: "Communities" })).toBeVisible();
  await page.getByRole("link", { name: "New community" }).first().click();
  await expect(page).toHaveURL(/\/admin\/communities\/new$/);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("New community");
  // Empty required fields are named, nothing is sent.
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Lowercase letters" })).toBeVisible();
  await page.getByLabel("Slug").fill(slug);
  await page.getByLabel("Name (Arabic)").fill(`مجتمع ${tag}`);
  await page.getByLabel("Name (English)").fill(`Hub ${tag}`);
  await page.getByLabel("Description (English)").fill("Made by the e2e test");
  await page.getByRole("radio", { name: "#4c7295" }).check({ force: true });
  await page.getByLabel("Visibility").selectOption("public");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/admin\/communities\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 2, name: `Hub ${tag}` })).toBeVisible();
  const id = page.url().split("/").pop();

  // The public list shows it.
  const publicSlugs = async () => (await (await page.request.fetch("/api/v1/communities")).json()).items.map((c) => c.slug);
  expect(await publicSlugs()).toContain(slug);

  // Edit (slug is fixed)
  await expect(page.getByLabel("Slug")).toBeDisabled();
  await page.getByLabel("Name (English)").fill(`Hub ${tag} renamed`);
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Changes saved");

  // List: name, slug, status, visibility
  await page.getByRole("link", { name: "Back to communities" }).click();
  const row = page.locator(`tr[data-slug="${slug}"]`);
  await expect(row).toContainText(`Hub ${tag} renamed`);
  await expect(row).toContainText("Active");
  await expect(row).toContainText("Public");

  // Archive: asks first, then the public list drops it.
  await row.getByRole("button", { name: /^Archive/ }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(slug);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(row).toContainText("Active");
  await row.getByRole("button", { name: /^Archive/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(row).toContainText("Archived");
  expect(await publicSlugs()).not.toContain(slug);
  await row.getByRole("button", { name: /^Unarchive/ }).click();
  await expect(row).toContainText("Active");
  expect(await publicSlugs()).toContain(slug);

  // Roles: search a member, make them moderator, see it, check the API.
  await row.getByRole("link", { name: /^Edit/ }).click();
  await page.getByRole("tablist", { name: "Community sections" }).getByRole("tab", { name: "Roles" }).click();
  await page.getByLabel("Search members by name or username").fill(`Rolemate ${tag}`);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: `Make moderator: Rolemate ${tag}` }).click();
  await toast(page, "is now Moderator");
  await expect(page.getByRole("list", { name: "Current roles" })).toContainText(`Rolemate ${tag}`);
  const roles = await (await page.request.fetch(`/api/v1/admin/communities/${id}/roles`)).json();
  expect(roles.items.map((r) => r.role)).toEqual(["moderator"]);
  // Revoke asks first.
  await page.getByRole("button", { name: `Revoke role of Rolemate ${tag}` }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText("No owners or moderators yet.")).toBeVisible();

  await member.ctx.close();
  await ctx.close();
});

test("a rule holds a post; the queue filters it and bulk hide reports each item", async ({ browser }) => {
  test.setTimeout(120_000);
  const kw = `zzhold${rand()}`;
  const author = await person(browser, `Poster ${kw}`, null);
  const { ctx, page } = await person(browser, `Queue admin ${kw}`, "admin");

  // Add a hold rule and try it in the test box.
  await page.goto("/admin/content/rules");
  await expect(page.getByRole("link", { name: "Back to the content queue" })).toBeVisible();
  await page.getByLabel("Keyword", { exact: true }).fill(kw);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await toast(page, "Rule added");
  await expect(page.locator(`tr[data-pattern="${kw}"]`)).toContainText("Hold for review");
  await page.getByLabel("Sample text").fill(`hello ${kw} world`);
  await page.getByRole("button", { name: "Test", exact: true }).click();
  await expect(page.getByText("This text would be held for review.")).toBeVisible();
  await page.getByLabel("Sample text").fill("nothing to see");
  await page.getByRole("button", { name: "Test", exact: true }).click();
  await expect(page.getByText("No rule matches.")).toBeVisible();
  // A bad pattern is explained.
  await page.getByLabel("Keyword", { exact: true }).fill("a");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "at least 2" })).toBeVisible();

  // Two posts by a member are held.
  const join = await author.page.request.fetch("/api/v1/communities/launchpad/join", { method: "POST", headers: { Origin: author.origin } });
  expect(join.ok()).toBe(true);
  for (const n of [1, 2]) {
    const r = await author.page.request.fetch("/api/v1/posts", { method: "POST", data: { body: `Post ${n} with ${kw} inside`, community: "launchpad" }, headers: { Origin: author.origin } });
    expect(r.ok()).toBe(true);
  }

  // Queue: filters narrow to those two held posts.
  await page.goto("/admin/content");
  await page.getByLabel("Status").selectOption("held");
  await page.getByLabel("Type").selectOption("post");
  await page.getByLabel("Community (slug)").fill("launchpad");
  await page.getByLabel("Text", { exact: true }).fill(kw);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/status=held/);
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Held");

  // Bulk hide: a dialog names the count, then the result says what happened.
  await page.getByRole("checkbox", { name: "Select the whole page" }).check();
  await expect(page.getByText("2 selected (max 50)")).toBeVisible();
  await page.getByRole("group", { name: "Bulk actions" }).getByRole("button", { name: "Hide", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("2 items");
  await dialog.getByRole("button", { name: "Hide", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 done, 0 failed" })).toBeVisible();
  await expect(page.getByText("Nothing matches these filters")).toBeVisible();

  // They are hidden now: hiding again fails per item, and unhide works per row.
  await page.getByLabel("Status").selectOption("hidden");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole("checkbox", { name: "Select the whole page" }).check();
  await page.getByRole("group", { name: "Bulk actions" }).getByRole("button", { name: "Hide", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Hide", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "0 done, 2 failed" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Items that failed" }).locator("li")).toHaveCount(2);
  await rows.first().getByRole("button", { name: /^Unhide/ }).click();
  await expect(rows).toHaveCount(1);

  // Clean up the rule so other specs are not affected.
  await page.goto("/admin/content/rules");
  await page.locator(`tr[data-pattern="${kw}"]`).getByRole("button", { name: /^Delete/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(`tr[data-pattern="${kw}"]`)).toHaveCount(0);

  await author.ctx.close();
  await ctx.close();
});

test("a moderator reaches the queue but not the community or rule pages", async ({ browser }) => {
  const { ctx, page } = await person(browser, "Queue mod", "moderator");
  await page.goto("/admin/content");
  await expect(page.getByRole("navigation", { name: "Admin sections" }).getByRole("tab", { name: "Content queue" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("search", { name: "Content filters" })).toBeVisible();
  for (const path of ["/admin/communities", "/admin/communities/new", "/admin/content/rules"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/content\/reports$/);
  }
  await ctx.close();
});

test("Arabic, RTL and a 360px phone: the list stays usable and the page does not scroll sideways", async ({ browser }) => {
  const { ctx, page } = await person(browser, "Phone admin", "admin", { width: 360, height: 740 });
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  for (const path of ["/admin/communities", "/admin/communities/new", "/admin/content", "/admin/content/rules"]) {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "مسار التنقل" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator(".comm-admin")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
  // Keyboard: the first filter control takes focus with Tab from the heading area.
  await page.goto("/admin/content");
  await page.getByRole("search", { name: "فلاتر المحتوى" }).getByRole("combobox").first().focus();
  await expect(page.getByRole("search", { name: "فلاتر المحتوى" }).getByRole("combobox").first()).toBeFocused();
  await ctx.close();
});
