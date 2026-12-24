// Motion PR 6a: every page gets life. App-wide card reveals and hover tilt,
// a sliding tab underline, the onboarding ring, pricing price roll and
// featured glow, the auth mesh and error shake, and playful 404 / 403.
// Reduced motion keeps all content and drops the motion.
/* global document, getComputedStyle, scrollTo */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp } from "./helpers.js";

async function open(browser, path, opts = {}, lang = "en") {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(path);
  return { ctx, page, errors };
}

test("catalog cards reveal as they scroll in and tilt under the pointer", async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, "/resources");
  const cards = page.locator(".resource-grid > *");
  await expect(cards.first()).toHaveAttribute("data-reveal", "");
  // Nothing stays hidden after a jump to the end.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.locator("[data-reveal]:not([data-revealed])").count()).toBe(0);
  await page.evaluate(() => scrollTo(0, 0));
  const first = cards.first();
  await first.scrollIntoViewIfNeeded();
  const box = await first.boundingBox();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3);
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.25);
  await expect(first).toHaveClass(/is-tilting/);
  expect(await first.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");
  await page.mouse.move(0, 0);
  expect(errors).toEqual([]);
  await ctx.close();
});

test("reduced motion: catalog cards show at once and never tilt", async ({ browser }) => {
  const { ctx, page } = await open(browser, "/resources", { reducedMotion: "reduce" });
  const first = page.locator(".resource-grid > *").first();
  await expect(first).toBeVisible();
  const box = await first.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.move(box.x + 30, box.y + 30);
  await expect(first).not.toHaveClass(/is-tilting/);
  expect(await first.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await ctx.close();
});

test("pricing: the featured plan glows and the price rolls when the cycle changes", async ({ browser }) => {
  const { ctx, page } = await open(browser, "/pricing");
  const featured = page.locator(".pricing-card.featured").first();
  await expect(featured).toBeVisible();
  expect(await featured.evaluate((el) => getComputedStyle(el, "::before").animationName)).toBe("usam-glow-pulse");
  const price = page.locator(".pricing-card.featured .price-amount");
  const before = await price.textContent();
  await page.getByRole("button", { name: /monthly/i }).click();
  await expect(price).not.toHaveText(before);
  expect(await price.evaluate((el) => getComputedStyle(el).animationName)).toBe("usam-digit-roll");
  await ctx.close();
});

for (const lang of ["en", "ar"]) {
  test(`404 and 403 bob their digits over an orbit, ${lang}`, async ({ browser }) => {
    const { ctx, page } = await open(browser, "/no-such-page", {}, lang);
    const code = page.locator(".not-found-code");
    await expect(code).toHaveText("404");
    await expect(code.locator("b")).toHaveCount(3);
    await expect(page.locator(".not-found-orbit")).toHaveAttribute("data-ready", "");
    await page.goto("/403");
    await expect(page.locator(".not-found-code")).toHaveText("403");
    await ctx.close();
  });
}

test("auth: the art panel has the mesh, and a wrong sign-in shakes the error once", async ({ browser }) => {
  const { ctx, page } = await open(browser, "/login");
  await expect(page.locator(".auth-art .auth-mesh .mesh-blob")).toHaveCount(3);
  await page.getByLabel("Email address").fill(uniqueEmail("nobody"));
  await page.getByLabel("Password").fill("wrong-password-1");
  await page.locator("button.auth-submit").click();
  const err = page.locator(".form-error.usam-shake");
  await expect(err).toBeVisible();
  expect(await err.evaluate((el) => getComputedStyle(el).animationName)).toBe("usam-shake");
  await ctx.close();
});

test("member home: the onboarding ring draws and tabs have a sliding underline", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  await signUp(page, { name: "Life Tester", email: uniqueEmail("life") });
  await page.goto("/home");
  const ring = page.locator(".onboarding-progress .usam-ring-fill");
  if (await ring.count()) expect(await ring.evaluate((el) => getComputedStyle(el).animationName)).toBe("usam-ring-draw");
  await page.goto("/me/activity?tab=groups");
  const list = page.getByRole("tablist").first();
  const ink = list.locator(".usam-tab-ink");
  await expect(ink).toHaveCSS("opacity", "1");
  const t1 = await ink.evaluate((el) => el.style.transform);
  await list.getByRole("tab").nth(1).click();
  await expect.poll(() => ink.evaluate((el) => el.style.transform)).not.toBe(t1);
  await ctx.close();
});
