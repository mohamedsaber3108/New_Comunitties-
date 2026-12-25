// Small pages: search runs from its address, the first steps leave the home
// page when done, "Ways to get started" are links, a perk code is kept.
import { test, expect } from "@playwright/test";
import crypto from "node:crypto";
import { uniqueEmail, signUp, verifyEmail, useEnglish, dbRun } from "./helpers.js";

test("search address, first steps, community links and My perks", async ({ browser }) => {
  const ctx = await browser.newContext();
  await useEnglish(ctx);
  const page = await ctx.newPage();
  const email = uniqueEmail("small");
  await signUp(page, { name: "Small Pages", email });
  await verifyEmail(email);

  await page.goto("/dashboard");
  await expect(page.locator(".onboarding-panel")).toBeVisible();
  const word = `zebra${Date.now()}`;
  await page.evaluate(async (w) => {
    const call = (method, u, body) => fetch("/api/v1" + u, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.ok || Promise.reject(new Error(u + r.status)));
    await call("POST", "/communities/launchpad/join", {});
    await call("POST", "/posts", { community: "launchpad", body: `A post about ${w}` });
  }, word);
  await dbRun("UPDATE Users SET bio = ?, skills = ? WHERE email = ?", ["Builder", JSON.stringify(["Design"]), email]);
  await page.reload();
  await expect(page.locator(".dashboard-persona")).toBeVisible();
  await expect(page.locator(".onboarding-panel")).toHaveCount(0);

  await page.goto(`/search?q=${word}`);
  await expect(page.locator(".post-card", { hasText: word })).toBeVisible();
  await page.locator(".search-form input").fill("nothing-like-this");
  await page.locator(".search-form button").click();
  await expect(page).toHaveURL(/q=nothing-like-this/);
  await page.goBack();
  await expect(page.locator(".post-card", { hasText: word })).toBeVisible();

  await page.goto("/communities/launchpad");
  await page.getByRole("link", { name: "Mentorship" }).last().click();
  await expect(page).toHaveURL(/\/mentors$/);

  const id = crypto.randomUUID();
  const at = new Date().toISOString().replace("T", " ").replace("Z", " +00:00");
  await dbRun("INSERT INTO Offers (id, title, description, code, terms, quantity, claimedCount, status, createdAt, updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?)", [id, "Small perk", "Text", "KEEP-ME-26", "Terms", 5, 0, "published", at, at]);
  await page.goto(`/offers/${id}`);
  await page.getByRole("button", { name: "Claim this offer" }).click();
  await page.getByRole("link", { name: "Saved in My perks" }).click();
  await page.reload();
  await expect(page.locator(".my-perks article", { hasText: "Small perk" })).toContainText("KEEP-ME-26");
  await expect(page.getByRole("button", { name: "Copy Perk code" })).toBeVisible();
  await ctx.close();
});
