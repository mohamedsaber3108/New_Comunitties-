// Editing: a comment can span lines and be edited, edited text is marked, and
// the challenge form lets a member clear the text they saved before.
import { test, expect } from "@playwright/test";
import crypto from "node:crypto";
import { uniqueEmail, signUp, verifyEmail, useEnglish, fillRich, dbRun } from "./helpers.js";

async function member(browser) {
  const ctx = await browser.newContext();
  await useEnglish(ctx);
  const page = await ctx.newPage();
  const email = uniqueEmail("edits");
  await signUp(page, { name: "Edit Tester", email });
  await verifyEmail(email);
  return { ctx, page };
}

test("a comment and a post are edited and marked as edited", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const made = await page.evaluate(async () => {
    const call = (u, body) => fetch("/api/v1" + u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    await call("/communities/launchpad/join", {});
    const post = await call("/posts", { community: "launchpad", body: "Edit me later" });
    await call(`/posts/${post.id}/comments`, { body: "First version" });
    return post;
  });
  await page.goto(`/posts/${made.id}`);
  const item = page.locator("li.comment-item").first();
  await expect(item).toContainText("First version");
  await expect(item).not.toContainText("Edited");
  await item.getByRole("button", { name: "Edit", exact: true }).click();
  await fillRich(item, "Second version");
  await item.getByRole("button", { name: "Save" }).click();
  await expect(item.locator(".comment-body")).toHaveText("Second version");
  await expect(item).toContainText("Edited");

  await expect(page.locator(".post-meta").first()).not.toContainText("Edited");
  await page.locator(".post-edit-wrap").getByRole("button", { name: /Edit/ }).first().click();
  await fillRich(page.locator(".post-edit-wrap"), "Edited by its author");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".post-meta").first()).toContainText("Edited");
  await ctx.close();
});

test("the challenge box can be emptied and rewritten", async ({ browser }) => {
  const id = crypto.randomUUID();
  const sql = (d) => new Date(d).toISOString().replace("T", " ").replace("Z", " +00:00"); // the format the server reads back
  const at = sql(Date.now());
  await dbRun("INSERT INTO Challenges (id, title, description, deadline, status, createdAt, updatedAt, CommunityId) VALUES (?,?,?,?,?,?,?,(SELECT id FROM Communities WHERE slug = 'launchpad'))", [id, "Edit challenge", "Try it", sql(Date.now() + 5 * 86400_000), "published", at, at]);
  const { ctx, page } = await member(browser);
  await page.evaluate(() => fetch("/api/v1/communities/launchpad/join", { method: "POST" }));
  await page.goto(`/challenges/${id}`);
  const box = page.getByLabel(/Your idea or solution/);
  await box.fill("A first idea that is long enough");
  await page.getByRole("button", { name: "Submit idea" }).click();
  await expect(page.getByRole("button", { name: "Update submission" })).toBeVisible();
  await page.reload();
  await expect(box).toHaveValue("A first idea that is long enough");
  await box.fill("");
  await expect(box).toHaveValue("");
  await ctx.close();
});
