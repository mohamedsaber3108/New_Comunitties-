// SHC-05: the emoji picker on the post and comment boxes. Mouse, keyboard only,
// search by name, Arabic arrow order, and a post with an emoji that saves.
/* global document, window, KeyboardEvent */ // used only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, fillRich } from "./helpers.js";

test.beforeEach(async ({ context }) => context.addInitScript(() => localStorage.setItem("usam-lang", "en")));

async function memberInFeed(browser, lang = "en") {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const email = uniqueEmail("emoji");
  await signUp(page, { name: "Emoji Tester", email });
  await verifyEmail(email);
  await page.goto("/communities/launchpad");
  // The page draws once the sign-in state is known: wait for its button first.
  await page.locator(".join-button").waitFor();
  const join = page.getByRole("button", { name: "Join community" });
  if (await join.count()) {
    await join.first().click();
    await expect(page.getByRole("button", { name: "Leave community" }).first()).toBeVisible();
  }
  // Added last, so it runs last on every navigation and wins.
  if (lang === "ar") await ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await page.goto("/feed?community=launchpad");
  return { ctx, page };
}
// The composer is a plain textarea until it is focused, then the rich editor.
const box = (page) => page.locator(".compose [data-composer]").locator("textarea, [contenteditable='true']").first();
const editor = (page) => page.locator(".compose [contenteditable='true']");
const composerText = (page) =>
  page.evaluate(() => {
    const t = document.querySelector(".compose textarea");
    if (t) return t.value;
    return (document.querySelector(".compose [contenteditable]")?.innerText || "").replace(/\n+$/, "");
  });
const inComposer = (page) => page.locator(".compose textarea:focus, .compose [contenteditable]:focus");

test("mouse: pick an emoji and it lands at the caret, caret moves after it", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  await fillRich(page.locator(".compose"), "Hello world");
  await editor(page).evaluate((el) => {
    el.focus();
    const t = el.querySelector("p")?.firstChild || el.firstChild;
    const r = document.createRange();
    r.setStart(t, 5);
    r.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  });
  await page.getByRole("button", { name: "Add emoji" }).click();
  await expect(page.getByRole("dialog", { name: "Choose an emoji" })).toBeVisible();
  await page.getByRole("button", { name: "Hands" }).click();
  await page.getByRole("option", { name: "thumbs up" }).click();
  await expect.poll(() => composerText(page)).toBe("Hello👍 world");
  await expect(inComposer(page)).toHaveCount(1);
  expect(await page.evaluate(() => window.getSelection().anchorOffset)).toBe("Hello👍".length);
  // Recently used is kept (last pick first).
  const recent = await page.evaluate(() => JSON.parse(localStorage.getItem("usam-emoji-recent")));
  expect(recent[0]).toBe("👍");
  await ctx.close();
});

test("keyboard only: open, arrows, Enter inserts, Esc returns focus to the box", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  await box(page).focus();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Add emoji" })).toBeFocused();
  await page.keyboard.press("Enter");
  const search = page.getByRole("combobox", { name: "Search emoji" });
  await expect(search).toBeFocused();
  const first = page.getByRole("option").first();
  await expect(first).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option").nth(9)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  await expect(first).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect.poll(() => composerText(page)).toBe("😀");
  await expect(inComposer(page)).toHaveCount(1);
  // Escape closes and puts focus back in the text box.
  await page.getByRole("button", { name: "Add emoji" }).click();
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(inComposer(page)).toHaveCount(1);
  await ctx.close();
});

test("search by name finds the heart, in English and Arabic", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  await page.getByRole("button", { name: "Add emoji" }).click();
  await page.getByRole("combobox", { name: "Search emoji" }).fill("heart");
  await expect(page.getByRole("option", { name: "red heart" })).toBeVisible();
  await page.getByRole("combobox", { name: "Search emoji" }).fill("قلب أحمر");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("combobox", { name: "Search emoji" }).fill("zzzz");
  await expect(page.getByText("No emoji found")).toBeVisible();
  await ctx.close();
});

test("Arabic RTL: arrow keys are mirrored", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser, "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: "إضافة إيموجي" }).click();
  const options = page.getByRole("option");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  // In RTL the left arrow moves forward in the list.
  await page.keyboard.press("ArrowLeft");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  const a = await options.nth(0).boundingBox();
  const b = await options.nth(1).boundingBox();
  expect(b.x).toBeLessThan(a.x);
  await ctx.close();
});

test("a post with an emoji saves and shows; the comment box has the picker too", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  await fillRich(page.locator(".compose"), "Launch day ");
  await page.getByRole("button", { name: "Add emoji" }).click();
  await page.getByRole("combobox", { name: "Search emoji" }).fill("rocket");
  await page.keyboard.press("Enter");
  await expect.poll(() => composerText(page)).toBe("Launch day 🚀");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Your post is published")).toBeVisible();
  const post = page.locator(".post-card", { hasText: "Launch day 🚀" });
  await expect(post).toBeVisible();
  // Comment box on the post page.
  await post.locator('.post-actions a[href^="/posts/"]').first().click();
  await page.waitForURL("**/posts/*");
  const comment = await fillRich(page.locator(".comments-panel"), "Nice ");
  await page.getByRole("button", { name: "Add emoji" }).click();
  await page.getByRole("button", { name: "Objects" }).click();
  await page.getByRole("option", { name: "party popper" }).click();
  await expect(comment).toHaveText("Nice 🎉");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".comment", { hasText: "Nice 🎉" })).toBeVisible();
  await ctx.close();
});

test("a pick that would pass the max length says so and adds nothing", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  const text = "a".repeat(2999);
  await fillRich(page.locator(".compose"), text);
  await page.getByRole("button", { name: "Add emoji" }).click();
  await page.getByRole("combobox", { name: "Search emoji" }).fill("rocket");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Too long to add" })).toBeVisible();
  await expect.poll(() => composerText(page)).toBe(text);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await ctx.close();
});

test("search: result count is announced, Arabic letters are folded, neutral job names", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  await page.getByRole("button", { name: "Add emoji" }).click();
  const search = page.getByRole("combobox", { name: "Search emoji" });
  await search.fill("heart");
  await expect(page.getByRole("status").filter({ hasText: /\d+ emoji found/ })).toHaveCount(1);
  // أحمر is found by typing احمر (no hamza).
  await search.fill("قلب احمر");
  await expect(page.getByRole("option")).toHaveCount(1);
  // The profession emoji have plural names, found by the plural.
  await search.fill("طلاب");
  await expect(page.getByRole("option", { name: "student" })).toHaveCount(1);
  await expect(page.getByRole("status").filter({ hasText: "No emoji found" })).toHaveCount(0);
  // The singular finds them too.
  await search.fill("طالب");
  await expect(page.getByRole("option", { name: "student" })).toHaveCount(1);
  await ctx.close();
});

test("IME: Enter that confirms a composition does not pick an emoji", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  await page.getByRole("button", { name: "Add emoji" }).click();
  const search = page.getByRole("combobox", { name: "Search emoji" });
  await search.fill("rocket");
  // Enter while composing (isComposing, or Safari's keyCode 229 after compositionend): nothing happens.
  await search.evaluate((el) => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, keyCode: 229 }));
  });
  await expect(page.getByRole("dialog", { name: "Choose an emoji" })).toBeVisible();
  await expect.poll(() => composerText(page)).toBe("");
  // A real Enter still picks.
  await page.keyboard.press("Enter");
  await expect.poll(() => composerText(page)).toBe("🚀");
  await ctx.close();
});

test("the toggle button closes an open picker (it does not reopen it)", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  const toggle = page.getByRole("button", { name: "Add emoji" });
  await toggle.click();
  await expect(page.getByRole("dialog", { name: "Choose an emoji" })).toBeVisible();
  await toggle.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await ctx.close();
});

test("320 px: the picker in the post-page comment form fits the screen", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  const text = `Narrow picker check ${Date.now()}`;
  await fillRich(page.locator(".compose"), text);
  await page.getByRole("button", { name: "Publish" }).click();
  const post = page.locator(".post-card", { hasText: text });
  await expect(post).toBeVisible();
  await post.locator('.post-actions a[href^="/posts/"]').first().click();
  await page.waitForURL("**/posts/*");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole("button", { name: "Add emoji" }).click();
  const r = await page.locator(".sheet").boundingBox();
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(320);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await ctx.close();
});

test("320 px: the open picker fits the screen", async ({ browser }) => {
  const { ctx, page } = await memberInFeed(browser);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole("button", { name: "Add emoji" }).click();
  const r = await page.locator(".sheet").boundingBox();
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(320);
  await ctx.close();
});
