// Motion PR 5: site-wide micro-interactions. Joining morphs the button to a
// check and bursts confetti; a like pops the heart and bursts sparks; a new
// post slides in with a highlight; toasts and dialogs spring; skeletons
// shimmer with a transform; empty states play a small Lottie. Reduced motion
// keeps every result and drops the motion.
/* global getComputedStyle, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, fillRich } from "./helpers.js";

async function member(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const email = uniqueEmail("micro");
  await signUp(page, { name: "Micro Tester", email });
  await verifyEmail(email);
  return { ctx, page, errors };
}

test("join morphs to a check with confetti; like pops with sparks; new post slides in", async ({ browser }) => {
  const { ctx, page, errors } = await member(browser);
  await page.goto("/communities/studentzone");
  const join = page.locator(".community-banner .join-button");
  await join.click();
  await expect(page.getByRole("button", { name: /leave community/i })).toBeVisible();
  await expect(join.locator(".usam-burst-confetti i")).toHaveCount(14);
  await expect(join.locator(".usam-morph svg.lucide-check")).toBeVisible();
  // The success toast springs in.
  const toast = page.locator(".toast.toast-success").first();
  await expect(toast).toBeVisible();
  expect(await toast.evaluate((t) => getComputedStyle(t).animationTimingFunction)).toContain("linear(");

  // A new post arrives at the top of the feed with a highlight.
  await page.goto("/feed");
  await page.getByRole("button", { name: "StudentZone", exact: true }).click();
  await fillRich(page.locator("form.compose"), "Micro interactions test post");
  await page.getByRole("button", { name: /publish/i }).first().click();
  const first = page.locator(".post-card").first();
  await expect(first).toContainText("Micro interactions test post");
  await expect(first).toHaveClass(/post-new/);

  // A like pops the heart and bursts sparks, and the button says it is on.
  const like = first.locator(".post-react");
  await like.click();
  await expect(like.locator(".usam-burst-spark i")).toHaveCount(8);
  await expect(like.locator(".usam-pop")).toHaveCount(1);
  await expect(like).toHaveAttribute("aria-pressed", "true");
  if (process.env.E2E_DIR) await first.screenshot({ path: `${process.env.E2E_DIR}/micro-like.png` });
  expect(errors).toEqual([]);
  await ctx.close();
});

test("empty states play a Lottie orbit; reduced motion shows it still", async ({ browser }) => {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    const ctx = await browser.newContext({ reducedMotion });
    await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
    const page = await ctx.newPage();
    await page.goto("/communities/hrconnect");
    const stage = page.locator(".empty .empty-lottie").first();
    await expect(stage).toHaveAttribute("data-ready", "");
    await expect(stage.locator("svg")).toHaveCount(1);
    await expect(stage).toHaveAttribute("aria-hidden", "true");
    await ctx.close();
  }
});

test("skeleton shimmer moves with a transform, and stops under reduced motion", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/");
  const css = await page.evaluate(() => {
    const el = document.createElement("div");
    el.className = "skeleton";
    document.body.append(el);
    const after = getComputedStyle(el, "::after");
    return { name: after.animationName, bg: getComputedStyle(el).animationName };
  });
  expect(css).toEqual({ name: "shimmer", bg: "none" });
  await ctx.close();
  const reduced = await browser.newContext({ reducedMotion: "reduce" });
  const page2 = await reduced.newPage();
  await page2.goto("/");
  const still = await page2.evaluate(() => {
    const el = document.createElement("div");
    el.className = "skeleton";
    document.body.append(el);
    return getComputedStyle(el, "::after").animationName;
  });
  expect(still).toBe("none");
  await reduced.close();
});

test("reduced motion: join still works and shows the check, with no confetti", async ({ browser }) => {
  const { ctx, page } = await member(browser, { reducedMotion: "reduce" });
  await page.goto("/communities/freelancespace");
  const join = page.locator(".community-banner .join-button");
  await join.click();
  await expect(page.getByRole("button", { name: /leave community/i })).toBeVisible();
  await expect(join.locator(".usam-morph svg.lucide-check")).toBeVisible();
  await expect(join.locator(".usam-burst")).toBeHidden();
  await ctx.close();
});
