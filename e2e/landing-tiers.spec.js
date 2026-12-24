// Landing motion tiers. The tier comes from the device (no localStorage
// override here): Full = more than 4 cores, width >= 1024, no reduced
// motion; Lite = everything else; Reduced = prefers-reduced-motion.
// Also: below-the-fold content in a background tab, no empty stats, and
// Arabic/English text on the ticker and the feature labels.
/* global document, scrollTo, getComputedStyle */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";

async function open(browser, { tier, lang = "en", width = 1440, height = 900 } = {}) {
  const cores = tier === "full" ? 8 : 2;
  const ctx = await browser.newContext({
    viewport: { width, height },
    reducedMotion: tier === "reduced" ? "reduce" : "no-preference",
  });
  await ctx.addInitScript(
    ([l, c]) => {
      localStorage.setItem("usam-lang", l);
      localStorage.setItem("usam-lenis", "off");
      Object.defineProperty(navigator, "hardwareConcurrency", { get: () => c });
    },
    [lang, cores],
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator("section.pathways[data-mode]")).toBeAttached();
  await expect(page.locator(".landing-stats")).toBeAttached();
  return { ctx, page, errors };
}
const hasWebGL = (page) =>
  page.evaluate(() => {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  });

test("full tier: WebGL canvas, pinned pathways", async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, { tier: "full" });
  await expect(page.locator("html")).toHaveAttribute("data-motion-tier", "full");
  await expect(page.locator("section.pathways")).toHaveAttribute("data-mode", "pinned", { timeout: 10000 });
  if (await hasWebGL(page)) await expect(page.locator(".hero-gl canvas")).toHaveCount(1, { timeout: 10000 });
  expect(errors).toEqual([]);
  await ctx.close();
});

for (const [name, opts] of [
  ["few cores", { tier: "lite" }],
  ["narrow screen", { tier: "full", width: 800, height: 900 }],
]) {
  test(`lite tier (${name}): no canvas, no pin, content and word reveal present`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, opts);
    await expect(page.locator("html")).toHaveAttribute("data-motion-tier", "lite");
    await page.waitForTimeout(1500);
    await expect(page.locator("canvas")).toHaveCount(0);
    await expect(page.locator(".hero-gl")).toHaveCount(0);
    await expect(page.locator("section.pathways")).toHaveAttribute("data-mode", "static");
    await expect(page.locator(".pin-spacer")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.dataset.lenis || "")).toBe("");
    // The headline reveals word by word; the hero cards float.
    expect(await page.locator("h1 .split-word").count()).toBeGreaterThan(3);
    await expect(page.locator(".hero-card").first()).toBeVisible();
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

for (const lang of ["en", "ar"]) {
  test(`reduced tier: no canvas, no pin, content visible with no pending transforms, ${lang}`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, { tier: "reduced", lang });
    await expect(page.locator("html")).toHaveAttribute("data-motion-tier", "reduced");
    await expect(page.locator("canvas")).toHaveCount(0);
    await expect(page.locator("section.pathways")).toHaveAttribute("data-mode", "static");
    await expect(page.locator(".pin-spacer")).toHaveCount(0);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll("[data-reveal]:not([data-revealed])").length))
      .toBe(0);
    // Nothing keeps moving once the page has settled.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter((a) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming?.().endTime)).length,
        ),
      )
      .toBe(0);
    const state = await page.evaluate(() => ({
      words: [...document.querySelectorAll(".split-word-inner")].map((w) => getComputedStyle(w).transform),
      hidden: [...document.querySelectorAll(".hero-copy > *, .hero-card")].filter(
        (el) => Number(getComputedStyle(el).opacity) < 1,
      ).length,
    }));
    expect(state.words.every((t) => t === "none")).toBe(true);
    expect(state.hidden).toBe(0);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test("the pathways appear once on the landing: no persona grid section", async ({ browser }) => {
  const { ctx, page } = await open(browser, { tier: "lite" });
  await expect(page.locator(".landing .persona-grid")).toHaveCount(0);
  await expect(page.locator("section.pathways .pathway-card")).toHaveCount(4);
  await expect(page.locator(".hero-card")).toHaveCount(4);
  await ctx.close();
});

test("hero CTAs: Join primary, Sign in secondary, Explore text link", async ({ browser }) => {
  for (const [lang, join, signin, explore] of [
    ["en", "Join now", "Sign in", "Explore communities"],
    ["ar", "انضم الآن", "تسجيل الدخول", "استكشف المجتمعات"],
  ]) {
    const { ctx, page } = await open(browser, { tier: "lite", lang });
    const actions = page.locator("main#main .hero-actions");
    await expect(actions.locator("a.button-accent")).toHaveText(new RegExp(join));
    await expect(actions.locator("a.button-outline")).toHaveText(new RegExp(signin));
    await expect(actions.locator("a.hero-link")).toHaveText(explore);
    for (const a of await page.locator(".hero-card small, .hero-card-name").all()) {
      expect(await a.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
    }
    await ctx.close();
  }
});

test("Arabic page: ticker and feature labels are Arabic, English page keeps English", async ({ browser }) => {
  const ar = await open(browser, { tier: "lite", lang: "ar" });
  const tick = await ar.page.locator(".ticker .usam-marquee-list").first().innerText();
  expect(tick).not.toMatch(/[A-Za-z]/);
  for (const t of await ar.page.locator(".feature-no").allInnerTexts()) expect(t).not.toMatch(/[A-Za-z]/);
  await ar.ctx.close();
  const en = await open(browser, { tier: "lite", lang: "en" });
  expect(await en.page.locator(".ticker .usam-marquee-list").first().innerText()).toMatch(/IDEAS/);
  await expect(en.page.locator(".feature-no").first()).toHaveText("01 / COMMUNITY");
  await en.ctx.close();
});

test("stats: skeleton while loading, nothing empty or zero when there is no data", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  let release;
  const gate = new Promise((r) => (release = r));
  await page.route(/\/api\/v1\/communities\/[^/?]+(\?.*)?$/, async (route) => {
    await gate;
    await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await page.goto("/");
  await expect(page.locator(".landing-stats")).toBeAttached();
  await expect(page.locator(".landing-stat-skeleton")).toHaveCount(1);
  release();
  await expect(page.locator(".landing-stat-skeleton")).toHaveCount(0);
  const nums = await page.locator(".landing-stats-grid dd").allInnerTexts();
  expect(nums.length).toBeGreaterThan(0);
  for (const n of nums) expect(n.trim()).toMatch(/^[1-9]\d*$/);
  await expect(page.locator(".social-proof")).toHaveCount(0);
  await ctx.close();
});

test("below-the-fold content renders in a background tab", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const front = await ctx.newPage();
  const page2 = await ctx.newPage();
  // page2 is the background tab: another page is brought to the front first.
  await front.bringToFront();
  await page2.goto("/");
  await front.bringToFront();
  await expect(page2.locator(".landing .cta-card")).toBeAttached({ timeout: 8000 });
  await expect(page2.locator(".landing-below-placeholder")).toHaveCount(0);
  await ctx.close();
});
