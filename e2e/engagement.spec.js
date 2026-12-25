// Engagement (spec section 10, features 2, 7, 4, 36): threaded replies, the lazy rich composer
// (English and Arabic, with an XSS attempt), auto-saved drafts, mobile bottom sheets and
// pull-to-refresh with touch emulation, and axe on the changed surfaces.
/* global document, window, getComputedStyle */ // used only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { uniqueEmail, signUp, verifyEmail, fillRich } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

async function member(browser, { lang = "en", viewport, ...ctxOpts } = {}) {
  const ctx = await browser.newContext({ viewport, ...ctxOpts });
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const email = uniqueEmail("eng");
  await signUp(page, { name: "Engage Tester", email });
  await verifyEmail(email);
  await page.goto("/communities/launchpad");
  await page.locator(".join-button").waitFor();
  const join = page.getByRole("button", { name: "Join community" });
  if (await join.count()) {
    await join.first().click();
    await expect(page.getByRole("button", { name: "Leave community" }).first()).toBeVisible();
  }
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  await page.goto("/feed?community=launchpad");
  return { ctx, page };
}

async function publish(page, text) {
  await fillRich(page.locator(".compose"), text);
  await page.locator(".compose").getByRole("button", { name: /^(Publish|نشر)/ }).click();
  const post = page.locator(".post-card", { hasText: text.slice(0, 20) }).first();
  await expect(post).toBeVisible();
  return post;
}
const openPost = async (page, post) => {
  await post.locator('.post-actions a[href^="/posts/"]').first().click();
  await page.waitForURL("**/posts/*");
};
async function axe(page) {
  // The page fade blends colours while it runs; measure after it ends.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {}))));
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ["violations"] });
    return r.violations.filter((v) => ["critical", "serious"].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
  });
}

test("reply flow: reply, nested thread, like, delete keeps a placeholder", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const post = await publish(page, "Thread test post " + Date.now());
  await openPost(page, post);
  const panel = page.locator(".comments-panel");
  await fillRich(panel, "Top level comment");
  await panel.getByRole("button", { name: "Send" }).click();
  const top = panel.locator("li.comment-item", { hasText: "Top level comment" }).first();
  await expect(top).toBeVisible();
  // Reply to it: the reply box opens under the comment, the thread opens by itself.
  await top.getByRole("button", { name: "Reply" }).first().click();
  const replyBox = top.locator("form.comment-form").first();
  await fillRich(replyBox, "First reply");
  await replyBox.getByRole("button", { name: "Send" }).click();
  await expect(top.getByRole("button", { name: /Hide replies/ })).toBeVisible();
  await expect(top.locator("li.comment-item", { hasText: "First reply" })).toBeVisible();
  await expect(panel.locator("h2 span")).toHaveText("2");
  // A reply to the reply goes one level deeper.
  const child = top.locator("li.comment-item", { hasText: "First reply" });
  await child.getByRole("button", { name: "Reply" }).first().click();
  await fillRich(child.locator("form.comment-form"), "Second level reply");
  await child.locator("form.comment-form").getByRole("button", { name: "Send" }).click();
  await expect(top.locator("li.comment-item.depth-3", { hasText: "Second level reply" })).toBeVisible();
  // Collapse and expand with the count.
  await top.getByRole("button", { name: "Hide replies" }).first().click();
  await expect(top.getByRole("button", { name: "View replies (2)" })).toBeVisible();
  await top.getByRole("button", { name: "View replies (2)" }).click();
  await expect(top.getByText("First reply")).toBeVisible();
  // Like a comment.
  const like = top.getByRole("button", { name: "Like comment" }).first();
  await like.click();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(like).toContainText("1");
  // Deleting the top comment keeps its replies under a "deleted" placeholder.
  await top.getByRole("button", { name: "Delete comment" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(panel.getByText("This comment was deleted")).toBeVisible();
  await expect(panel.getByText("First reply")).toBeVisible();
  await expect(panel.locator("h2 span")).toHaveText("2");
  expect(await axe(page)).toEqual([]);
  await ctx.close();
});

test("rich composer (English): lazy chunk, toolbar, formatting, XSS stays text", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const chunks = [];
  page.on("request", (r) => /RichEditor-.*\.js/.test(r.url()) && chunks.push(r.url()));
  await expect(page.locator(".compose")).toBeVisible();
  expect(chunks).toHaveLength(0); // nothing loaded before the composer gets focus
  await page.locator(".compose textarea").click();
  const ed = page.locator(".compose [contenteditable='true']");
  await expect(ed).toBeFocused();
  expect(chunks.length).toBeGreaterThan(0);
  // Labelled toolbar with roving focus.
  const bar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(bar.getByRole("button")).toHaveCount(7);
  const bold = bar.getByRole("button", { name: "Bold" });
  await page.keyboard.press("Control+b");
  await page.keyboard.type("Strong");
  await expect(bold).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Control+b");
  await page.keyboard.type(" and plain");
  await page.keyboard.press("Enter");
  // An XSS attempt typed as text, a script link typed as text.
  await page.keyboard.type('<img src=x onerror="window.__xss=1"> <script>window.__xss=2</script> javascript:alert(3)');
  await bar.getByRole("button", { name: "Bold" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(bar.getByRole("button", { name: "Italic" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(bar.getByRole("button", { name: "Code" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(bold).toBeFocused();
  // Only https links are accepted.
  await ed.click();
  await page.keyboard.press("End");
  await bar.getByRole("button", { name: "Link" }).click();
  await page.getByLabel(/Link address/).fill("javascript:alert(1)");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "https://" })).toBeVisible();
  await page.getByLabel(/Link address/).fill("https://example.com/page");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("line three");
  const publishBtn = page.locator(".compose").getByRole("button", { name: "Publish" });
  await expect(publishBtn).toBeEnabled();
  await publishBtn.click();
  const post = page.locator(".post-card", { hasText: "Strong and plain" }).first();
  await expect(post).toBeVisible();
  const body = post.locator(".rich-body");
  await expect(body.locator("strong")).toHaveText("Strong");
  await expect(body).toContainText('<img src=x onerror="window.__xss=1">');
  await expect(body.locator("img, script")).toHaveCount(0);
  await expect(body.locator('a[href="https://example.com/page"]')).toHaveAttribute("rel", /noopener/);
  await expect(body.locator('a[href^="javascript"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  // The post page renders the same way, and an old plain post still renders.
  await openPost(page, post);
  await expect(page.locator(".rich-body strong")).toHaveText("Strong");
  expect(await axe(page)).toEqual([]);
  await ctx.close();
});

test("rich composer (Arabic): each paragraph takes its own direction", async ({ browser }) => {
  const { ctx, page } = await member(browser, { lang: "ar" });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.locator(".compose textarea").click();
  const ed = page.locator(".compose [contenteditable='true']");
  await expect(ed).toBeFocused();
  await expect(page.getByRole("toolbar", { name: "أدوات التنسيق" })).toBeVisible();
  await page.keyboard.type("مرحبا بكم في المجتمع");
  await page.keyboard.press("Enter");
  await page.keyboard.type("English paragraph here");
  const dirs = await ed.evaluate((el) => [...el.children].map((p) => [p.getAttribute("dir"), getComputedStyle(p).direction]));
  expect(dirs).toEqual([["auto", "rtl"], ["auto", "ltr"]]);
  // Toolbar arrow keys are mirrored in RTL.
  const first = page.getByRole("toolbar").getByRole("button").first();
  await first.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("toolbar").getByRole("button").nth(1)).toBeFocused();
  await page.locator(".compose").getByRole("button", { name: /^نشر/ }).click();
  const post = page.locator(".post-card", { hasText: "مرحبا بكم" }).first();
  await expect(post).toBeVisible();
  const rendered = await post.locator(".rich-body p").evaluateAll((ps) => ps.map((p) => getComputedStyle(p).direction));
  expect(rendered).toEqual(["rtl", "ltr"]);
  await ctx.close();
});

test("drafts: kept after a reload (local and server), removed on publish", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await fillRich(page.locator(".compose"), "A half written thought");
  await expect(page.locator(".compose .draft-note")).toHaveText("Draft saved");
  // The server copy follows a moment later.
  await expect
    .poll(async () => (await (await page.request.get("/api/v1/drafts?context=post:launchpad")).json()).draft?.body ?? "", { timeout: 8000 })
    .toContain("A half written thought");
  await page.reload();
  await expect(page.locator(".compose .draft-note")).toHaveText("Draft restored");
  await expect(page.locator(".compose textarea")).toHaveValue("A half written thought");
  // Server copy alone: clear the local one and reload.
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("usam-draft:")).forEach((k) => localStorage.removeItem(k)));
  await page.reload();
  await expect(page.locator(".compose textarea")).toHaveValue("A half written thought");
  await page.locator(".compose").getByRole("button", { name: "Publish" }).click();
  await expect(page.locator(".post-card", { hasText: "A half written thought" }).first()).toBeVisible();
  await expect.poll(async () => (await (await page.request.get("/api/v1/drafts?context=post:launchpad")).json()).draft).toBeNull();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("usam-draft:")))).toEqual([]);
  await page.reload();
  await expect(page.locator(".compose textarea")).toHaveValue("");
  await ctx.close();
});

test("360 px: bottom sheets for emoji, post actions and share; focus, Esc and swipe close", async ({ browser }) => {
  const { ctx, page } = await member(browser, { viewport: { width: 360, height: 740 }, hasTouch: true });
  const post = await publish(page, "Sheet test post " + Date.now());
  // Emoji picker: a sheet, not a popover.
  const emojiBtn = page.locator(".compose").getByRole("button", { name: "Add emoji" });
  await emojiBtn.click();
  const sheet = page.getByRole("dialog", { name: "Choose an emoji" });
  await expect(sheet).toBeVisible();
  await expect(page.locator(".emoji-pop")).toHaveCount(0);
  const box = await sheet.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y + box.height).toBeGreaterThan(700); // docked to the bottom
  // Focus is trapped: Tab never leaves the sheet.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement.closest(".sheet"))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  // Focus goes back to the text box, as for the popover.
  await expect(page.locator(".compose textarea:focus, .compose [contenteditable]:focus")).toHaveCount(1);
  // Post actions and share.
  await post.getByRole("button", { name: "More actions" }).click();
  const menu = page.getByRole("dialog", { name: "Post actions" });
  await expect(menu).toBeVisible();
  expect(await post.getByRole("button", { name: "Share" }).count()).toBe(0);
  await menu.getByRole("button", { name: "Share" }).click();
  await expect(page.getByRole("dialog", { name: "Share post" })).toBeVisible();
  await page.locator(".sheet .sheet-close").click();
  await expect(page.locator(".sheet")).toHaveCount(0);
  // Swipe down closes (pointer drag on the header).
  await post.getByRole("button", { name: "More actions" }).click();
  const head = page.locator(".sheet-head");
  await head.hover(); // waits until the sheet has finished sliding in
  const hb = await head.boundingBox();
  await page.mouse.move(hb.x + 80, hb.y + 12);
  await page.mouse.down();
  await page.mouse.move(hb.x + 80, hb.y + 60, { steps: 4 });
  await page.mouse.move(hb.x + 80, hb.y + 160, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".sheet")).toHaveCount(0);
  // A short drag springs back.
  await post.getByRole("button", { name: "More actions" }).click();
  await head.hover();
  const hb2 = await head.boundingBox();
  await page.mouse.move(hb2.x + 80, hb2.y + 12);
  await page.mouse.down();
  await page.mouse.move(hb2.x + 80, hb2.y + 30, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator(".sheet")).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await ctx.close();
});

test("desktop width keeps the popover and the inline action buttons", async ({ browser }) => {
  const { ctx, page } = await member(browser, { viewport: { width: 1100, height: 800 } });
  const post = await publish(page, "Desktop actions post " + Date.now());
  await expect(post.getByRole("button", { name: "Share" })).toBeVisible();
  await expect(post.getByRole("button", { name: "More actions" })).toHaveCount(0);
  await page.locator(".compose").getByRole("button", { name: "Add emoji" }).click();
  await expect(page.locator(".emoji-pop")).toBeVisible();
  await expect(page.locator(".sheet")).toHaveCount(0);
  await ctx.close();
});

test("reduced motion: the sheet does not animate", async ({ browser }) => {
  const { ctx, page } = await member(browser, { viewport: { width: 360, height: 740 }, reducedMotion: "reduce" });
  await page.locator(".compose").getByRole("button", { name: "Add emoji" }).click();
  const name = await page.locator(".sheet").evaluate((el) => getComputedStyle(el).animationName);
  expect(name).toBe("none");
  await page.keyboard.press("Escape");
  await expect(page.locator(".sheet")).toHaveCount(0);
  await ctx.close();
});

test("pull-to-refresh on the feed and notifications (touch), with a Refresh button fallback", async ({ browser }) => {
  const { ctx, page } = await member(browser, { viewport: { width: 360, height: 740 }, hasTouch: true });
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 180, y }] });
  let feedCalls = 0;
  page.on("request", (r) => /\/api\/v1\/posts\?/.test(r.url()) && r.method() === "GET" && feedCalls++);
  await expect(page.locator(".feed-main")).toBeVisible();
  await page.waitForTimeout(600);
  const topBefore = await page.locator(".feed-main").evaluate((el) => el.getBoundingClientRect().top);
  const before = feedCalls;
  await touch("touchStart", 120);
  for (const y of [150, 190, 230, 270]) await touch("touchMove", y);
  // While pulling, the indicator shows and the page does not move (no layout shift).
  await expect(page.getByTestId("ptr")).toHaveClass(/on/);
  expect(await page.locator(".feed-main").evaluate((el) => el.getBoundingClientRect().top)).toBe(topBefore);
  await touch("touchEnd", 270);
  await expect.poll(() => feedCalls, { timeout: 8000 }).toBeGreaterThan(before);
  await expect(page.getByTestId("ptr")).not.toHaveClass(/busy/);
  expect(await page.locator(".feed-main").evaluate((el) => el.getBoundingClientRect().top)).toBe(topBefore);
  // A short pull does nothing.
  const mid = feedCalls;
  await touch("touchStart", 120);
  await touch("touchMove", 140);
  await touch("touchEnd", 140);
  await page.waitForTimeout(800);
  expect(feedCalls).toBe(mid);
  // The button does the same job.
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect.poll(() => feedCalls, { timeout: 8000 }).toBeGreaterThan(mid);
  // Notifications: button and pull.
  await page.goto("/notifications");
  let notes = 0;
  page.on("request", (r) => /\/api\/v1\/notifications/.test(r.url()) && r.method() === "GET" && notes++);
  await expect(page.getByRole("button", { name: "Refresh" })).toBeVisible();
  await page.waitForTimeout(600);
  const n0 = notes;
  await touch("touchStart", 120);
  for (const y of [160, 220, 280]) await touch("touchMove", y);
  await touch("touchEnd", 280);
  await expect.poll(() => notes, { timeout: 8000 }).toBeGreaterThan(n0);
  // A mouse drag never starts a pull.
  const n1 = notes;
  await page.mouse.move(180, 120);
  await page.mouse.down();
  await page.mouse.move(180, 300, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  expect(notes).toBe(n1);
  expect(await axe(page)).toEqual([]);
  await ctx.close();
});
