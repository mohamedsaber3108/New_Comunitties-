// FE-09 (COM-FE-06): success moments (joined a community, posted) show a
// success toast whose ring and tick draw and whose dots burst once; plain
// notices (left a community) keep the plain toast. Reduced motion shows the
// finished tick with no dots. Screenshots go to $E2E_DIR.
/* global getComputedStyle */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail } from "./helpers.js";

async function member(browser, lang, opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(`success-${lang}`);
  await signUp(page, { name: "Success Tester", email });
  await verifyEmail(email);
  if (lang !== "en") await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  return { ctx, page };
}

test("joining and posting celebrate; leaving shows the plain notice", async ({ browser }) => {
  const { ctx, page } = await member(browser, "en");
  await page.goto("/communities/launchpad");
  await page.locator(".community-banner .button").click();
  const toast = page.locator(".toast.toast-success");
  await expect(toast).toContainText("Welcome to the community");
  await expect(toast).toHaveAttribute("role", "status");
  expect(await page.locator(".success-ring").evaluate((c) => getComputedStyle(c).animationName)).toBe("usam-draw");
  expect(await page.locator(".success-tick").evaluate((c) => getComputedStyle(c).animationName)).toBe("usam-draw");
  await expect(page.locator(".success-burst i")).toHaveCount(6);
  expect(await page.locator(".toast").evaluate((t) => getComputedStyle(t).animationName)).toBe("usam-toast-in");
  await page.waitForTimeout(250);
  if (process.env.E2E_DIR) await toast.screenshot({ path: `${process.env.E2E_DIR}/success-joined.png` });

  // Leaving is not a success moment: plain toast.
  await page.locator(".community-banner .button").click();
  await expect(page.locator(".toast")).toContainText("You left the community");
  await expect(page.locator(".toast.toast-success")).toHaveCount(0);

  // Posting celebrates.
  await page.locator(".community-banner .button").click();
  await expect(page.getByRole("button", { name: /leave community/i })).toBeVisible();
  await page.goto("/feed");
  await page.getByRole("button", { name: "LaunchPad", exact: true }).click();
  await page.locator("form.compose textarea").fill("Hello from the success test");
  await page.getByRole("button", { name: /publish/i }).first().click();
  await expect(page.locator(".toast.toast-success")).toContainText("Your post is published");
  await ctx.close();
});

test("Arabic: the success toast sits at the inline end; reduced motion: finished tick, no dots", async ({ browser }) => {
  const { ctx, page } = await member(browser, "ar", { reducedMotion: "reduce" });
  await page.goto("/communities/launchpad");
  await page.locator(".community-banner .button").click();
  const toast = page.locator(".toast.toast-success");
  await expect(toast).toContainText("أهلًا بك في المجتمع");
  const b = await toast.boundingBox();
  expect(b.x).toBeLessThan(400); // RTL: inline end is the left side
  expect(await page.locator(".success-tick").evaluate((c) => getComputedStyle(c).animationName)).toBe("none");
  expect(await page.locator(".success-tick").evaluate((c) => getComputedStyle(c).strokeDashoffset)).toMatch(/^0(px)?$/);
  expect(await page.locator(".success-burst").evaluate((c) => getComputedStyle(c).display)).toBe("none");
  if (process.env.E2E_DIR) await page.screenshot({ path: `${process.env.E2E_DIR}/success-ar.png` });
  await ctx.close();
});
