// Round 8 member features: hashtags, recent searches, the dismissible getting-started checklist.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, fillRich } from "./helpers.js";

async function member(browser) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const email = uniqueEmail("p1");
  await signUp(page, { name: "P1 Tester", email });
  await verifyEmail(email);
  await page.goto("/communities/launchpad");
  await page.locator(".join-button").waitFor();
  const join = page.getByRole("button", { name: "Join community" });
  if (await join.count()) {
    await join.first().click();
    await expect(page.getByRole("button", { name: "Leave community" }).first()).toBeVisible();
  }
  return { ctx, page };
}

test("a #hashtag in a post links to its tag page, which lists the post", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await member(browser);
  try {
    const tag = `tag${Date.now().toString(36)}`;
    await page.goto("/feed?community=launchpad");
    await fillRich(page.locator(".compose"), `Hello from the e2e suite #${tag}`);
    await page.locator(".compose").getByRole("button", { name: /^Publish/ }).click();
    const link = page.locator(`a.hashtag[href="/tags/${tag}"]`).first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/tags/${tag}$`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText(`#${tag}`);
    await expect(page.locator(".post-card", { hasText: "Hello from the e2e suite" }).first()).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("search keeps recent searches that a member can remove", async ({ browser }) => {
  test.setTimeout(90_000);
  const { ctx, page } = await member(browser);
  try {
    await page.goto("/search");
    const box = page.getByRole("textbox").first();
    await box.fill("launchpad");
    await box.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=launchpad/);
    await page.goto("/search");
    const recent = page.getByRole("region", { name: "Recent searches" });
    await expect(recent.getByRole("button", { name: "launchpad", exact: true })).toBeVisible();
    await recent.getByRole("button", { name: "Remove launchpad" }).click();
    await expect(recent).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("the getting-started checklist can be dismissed and stays dismissed", async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  try {
    const email = uniqueEmail("p1c");
    await signUp(page, { name: "Checklist Tester", email });
    await verifyEmail(email);
    await page.goto("/home");
    const panel = page.getByRole("region", { name: "Getting started checklist" });
    await expect(panel).toBeVisible();
    await page.getByTestId("checklist-dismiss").click();
    await expect(panel).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("region", { name: "Getting started checklist" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});
