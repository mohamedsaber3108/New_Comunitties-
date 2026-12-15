// P1 fixes: unknown pages answer HTTP 404 (and still show the app's
// "page not found"), known pages answer 200, and a bare server error code
// reaches people as a plain sentence in their language.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp } from "./helpers.js";

test("unknown pages answer 404 with the not-found screen; real pages answer 200", async ({ page }) => {
  const bad = await page.goto("/this-page-does-not-exist");
  expect(bad.status()).toBe(404);
  await expect(page.locator(".not-found-code")).toContainText("404");
  for (const url of ["/", "/pricing", "/communities/launchpad", "/resources"]) {
    const ok = await page.goto(url);
    expect(ok.status(), url).toBe(200);
  }
});

for (const lang of ["en", "ar"]) {
  test(`an unverified member who tries to join gets a plain sentence, not a code, ${lang}`, async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
    const page = await ctx.newPage();
    await signUp(page, { name: "Plain Words", email: uniqueEmail(`p1-${lang}`) });
    await page.goto("/communities/launchpad");
    await page.locator(".community-banner .join-button").click();
    const toast = page.locator(".toast").last();
    await expect(toast).toBeVisible();
    await expect(toast).not.toContainText("email_verification_required");
    await expect(toast).toContainText(lang === "ar" ? "وثّق بريدك الإلكتروني" : "Verify your email first");
    await ctx.close();
  });
}
