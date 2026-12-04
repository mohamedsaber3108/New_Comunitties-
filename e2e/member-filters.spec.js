// COM-NF-02 (NF-03): member directory filters live in the address, so Back,
// reload and sharing work. Clear resets them. Empty results offer Clear.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, useEnglish } from "./helpers.js";

async function newMember(browser, name) {
  const ctx = await browser.newContext();
  await useEnglish(ctx);
  const page = await ctx.newPage();
  const email = uniqueEmail("filters");
  await signUp(page, { name, email });
  await verifyEmail(email);
  await page.reload();
  const origin = new URL(page.url()).origin;
  await page.request.fetch("/api/v1/me", { method: "PATCH", data: { discoverable: true }, headers: { Origin: origin } });
  return { ctx, page, origin };
}

test("member directory: text and community filters, address, Back and Clear", async ({ browser }) => {
  const tag = "Flt" + Math.random().toString(36).slice(2, 7);
  const a = await newMember(browser, `${tag} Inside`);
  const b = await newMember(browser, `${tag} Outside`);
  const join = await a.page.request.fetch("/api/v1/communities/launchpad/join", { method: "POST", headers: { Origin: a.origin } });
  expect(join.ok()).toBe(true);

  const page = a.page;
  await page.goto("/members");
  const cards = page.locator(".directory-card");
  const search = page.getByLabel("Search by name or username");

  await search.fill(tag);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(new RegExp(`q=${tag}`));
  await expect(cards).toHaveCount(2);

  await page.getByLabel("Community", { exact: true }).selectOption("launchpad");
  await expect(page).toHaveURL(/community=launchpad/);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Inside");

  // Back restores the text-only filter, and the box keeps the text.
  await page.goBack();
  await expect(page).not.toHaveURL(/community=/);
  await expect(cards).toHaveCount(2);
  await expect(search).toHaveValue(tag);
  await page.goForward();
  await expect(cards).toHaveCount(1);

  // A shared address gives the same list.
  await page.goto(`/members?q=${tag}&community=launchpad&sort=name`);
  await expect(cards).toHaveCount(1);
  await expect(page.getByLabel("Sort", { exact: true })).toHaveValue("name");

  // Nothing matches: empty state with Clear.
  await search.fill("nobody-xyz-123");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("heading", { name: "No members match" })).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page).toHaveURL(/\/members$/);
  await expect(search).toHaveValue("");
  await expect(page.getByLabel("Community", { exact: true })).toHaveValue("");
  await expect(cards.first()).toBeVisible();

  await a.ctx.close();
  await b.ctx.close();
});

test("member directory: typed text is kept on a select change, one count region, focus after Clear, one Clear", async ({ browser }) => {
  const tag = "Flu" + Math.random().toString(36).slice(2, 7);
  const a = await newMember(browser, `${tag} Inside`);
  const page = a.page;
  await page.goto("/members");
  const search = page.getByLabel("Search by name or username");
  // No second dropdown that repeats the Community choices.
  await expect(page.getByLabel("Member type")).toHaveCount(0);
  await expect(page.getByLabel("Community", { exact: true })).toHaveCount(1);

  // Type, then change a select without pressing Search: the text still applies.
  await search.fill(tag);
  await page.getByLabel("Sort", { exact: true }).selectOption("name");
  await expect(page).toHaveURL(new RegExp(`q=${tag}`));
  await expect(page.locator(".directory-card")).toHaveCount(1);

  // One live region carries the count (the "Showing" line is not live).
  const live = page.locator("main [role=status]");
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText("1 members shown");

  // Empty result: exactly one Clear; after it, focus is in the search box.
  await search.fill("nobody-xyz-123");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("No members match").first()).toBeVisible();
  await expect(live).toHaveText("0 members shown");
  await expect(page.getByRole("button", { name: "Clear" })).toHaveCount(1);
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(search).toBeFocused();
  await expect(page).toHaveURL(/\/members$/);
  await a.ctx.close();
});
