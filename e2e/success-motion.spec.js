// FE-09 (COM-FE-06): success moments (joined a community, posted) show a
// success toast whose ring and tick draw and whose dots burst once; plain
// notices (left a community) keep the plain toast. Reduced motion shows the
// finished tick with no dots. Screenshots go to $E2E_DIR.
/* global getComputedStyle, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, fillRich } from "./helpers.js";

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
  // Toasts now queue (up to 3), so the welcome toast may still be on screen.
  await expect(page.locator(".toast", { hasText: "You left the community" })).toBeVisible();
  await expect(page.locator(".toast.toast-success", { hasText: "You left the community" })).toHaveCount(0);

  // Posting celebrates.
  await page.locator(".community-banner .button").click();
  await expect(page.getByRole("button", { name: /leave community/i })).toBeVisible();
  await page.goto("/feed");
  await page.getByRole("button", { name: "LaunchPad", exact: true }).click();
  await fillRich(page.locator("form.compose"), "Hello from the success test");
  await page.getByRole("button", { name: /publish/i }).first().click();
  await expect(page.locator(".toast.toast-success", { hasText: "Your post is published" })).toBeVisible();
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

test("a double click on Join sends one request and shows one success toast; colours come from the tokens", async ({ browser }) => {
  const { ctx, page } = await member(browser, "en");
  await page.goto("/communities/launchpad");
  const posts = [];
  page.on("request", (r) => {
    if (r.url().includes("/communities/launchpad/join")) posts.push(r.method());
  });
  // Slow the join answer so the second click lands while the first is in flight.
  await page.route("**/communities/launchpad/join", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.locator(".community-banner .button").dblclick();
  // While the request runs the button is visibly disabled and says so.
  const busy = page.locator(".community-banner .button");
  await expect(busy).toHaveAttribute("aria-disabled", "true");
  await expect(busy).toHaveCSS("opacity", "0.75");
  await expect(busy).toHaveCSS("cursor", "progress");
  // Hovering a busy button changes neither its colour nor its position.
  await busy.hover();
  await expect(busy).toHaveCSS("background-color", "rgb(8, 47, 44)");
  await expect(busy).toHaveCSS("transform", "none");
  await expect(page.locator(".toast.toast-success")).toContainText("Welcome to the community");
  await expect(busy).toHaveAttribute("aria-disabled", "false");
  await expect(busy).toHaveCSS("opacity", "1");
  await expect(page.getByRole("button", { name: /leave community/i })).toBeVisible();
  expect(posts).toEqual(["POST"]);
  const colours = await page.evaluate(() => {
    const s = (sel, prop) => getComputedStyle(document.querySelector(sel))[prop];
    return { stroke: s(".success-mark svg", "stroke"), toast: s(".toast", "backgroundColor") };
  });
  expect(colours).toEqual({ stroke: "rgb(127, 224, 180)", toast: "rgb(8, 47, 44)" });
  await ctx.close();
});

test("dark theme: accent buttons use a deep label (contrast 3:1 or more, also when dimmed)", async ({ browser }) => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    localStorage.setItem("usam-theme", "dark");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  await page.goto("/");
  const btn = page.locator("main#main .hero-actions .button-accent").first();
  await expect(btn).toHaveCSS("color", "rgb(8, 47, 44)");
  await expect(btn).toHaveCSS("background-color", "rgb(104, 195, 180)");
  // Hover keeps the deep label on the darker teal.
  await btn.hover();
  await expect(btn).toHaveCSS("background-color", "rgb(61, 163, 149)");
  await expect(btn).toHaveCSS("color", "rgb(8, 47, 44)");
  await page.mouse.move(0, 0);
  // Dimmed: same label, 0.75 opacity.
  await btn.evaluate((b) => b.setAttribute("aria-disabled", "true"));
  await expect(btn).toHaveCSS("opacity", "0.75");
  await expect(btn).toHaveCSS("color", "rgb(8, 47, 44)");
  await ctx.close();
});

test("disabled delete-account button: red per theme, dimmed to 0.75 (3:1 or more in both themes)", async ({ browser }) => {
  const { ctx, page } = await member(browser, "en");
  for (const [theme, red] of [["light", "rgb(192, 57, 43)"], ["dark", "rgb(255, 138, 122)"]]) {
    await page.evaluate((t) => localStorage.setItem("usam-theme", t), theme);
    await page.goto("/settings/privacy");
    await page.getByRole("button", { name: "Delete account", exact: true }).click();
    const final = page.getByRole("button", { name: "Permanently delete my account" });
    await expect(final).toBeDisabled();
    await expect(final).toHaveCSS("opacity", "0.75");
    await expect(final).toHaveCSS("color", red);
    await expect(final).toHaveCSS("border-top-color", red);
  }
  await ctx.close();
});
