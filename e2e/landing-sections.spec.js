// Landing sections: scroll reveals, stats count-up, marquees that pause,
// the magnetic CTA, and Lenis smooth scroll. Reduced motion shows every
// section at once, stops the loops and never starts Lenis.
/* global document, scrollTo, getComputedStyle */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";

// lenis: false turns smooth scroll off, for tests that jump to exact
// positions. Every test forces the full device tier, so CI runners with 4
// cores behave like a desktop.
async function open(browser, opts = {}, lang = "en", { lenis = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  await ctx.addInitScript(
    ([l, smooth]) => {
      localStorage.setItem("usam-lang", l);
      localStorage.setItem("usam-motion-tier", "full");
      if (!smooth) localStorage.setItem("usam-lenis", "off");
    },
    [lang, lenis],
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await expect(page.locator(".landing-stats")).toBeAttached();
  return { ctx, page, errors };
}
const hiddenCount = (page) =>
  page.evaluate(() => document.querySelectorAll("[data-reveal]:not([data-revealed])").length);

test("sections reveal on scroll, and a jump to the end leaves nothing hidden", async ({ browser }) => {
  const { ctx, page, errors } = await open(browser);
  // Below the fold starts hidden, the hero never is.
  expect(await hiddenCount(page)).toBeGreaterThan(5);
  expect(await page.locator(".hero [data-reveal]").count()).toBe(0);
  // Jump straight to the bottom: everything above is shown too. Wait for
  // the page to settle first: the pinned section adds its scroll length
  // when it loads, which makes the page taller.
  await expect(page.locator("section.pathways[data-mode]")).toBeAttached();
  await expect.poll(async () => {
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    return hiddenCount(page);
  }).toBe(0);
  expect(errors).toEqual([]);
  await ctx.close();
});

test("stats count up to real numbers, and screen readers get the final value", async ({ browser }) => {
  const { ctx, page } = await open(browser);
  const first = page.locator(".landing-stats-grid .usam-countup").first();
  // Off screen it is the real number, never a fake 0.
  await expect(first).toHaveText("4");
  await page.locator(".landing-stats").scrollIntoViewIfNeeded();
  // While it counts, screen readers get the final number.
  await expect(first).toHaveText("4", { timeout: 5000 });
  await expect(page.locator(".landing-stats-grid dt").first()).toHaveText("Communities");
  await ctx.close();
});

test("marquees pause on hover, and the copy is hidden from screen readers", async ({ browser }) => {
  const { ctx, page } = await open(browser);
  const m = page.locator(".landing-partners");
  await m.scrollIntoViewIfNeeded();
  await expect(m.locator(".usam-marquee-list[aria-hidden='true']")).toHaveCount(1);
  const track = m.locator(".usam-marquee-track");
  expect(await track.evaluate((el) => getComputedStyle(el).animationPlayState)).toBe("running");
  // The page can still settle (lazy sections) under the pointer: hover
  // again until the marquee sees it.
  await expect
    .poll(async () => {
      await m.hover();
      return track.evaluate((el) => getComputedStyle(el).animationPlayState);
    })
    .toBe("paused");
  // The ticker is the same primitive.
  expect(await page.locator(".ticker .usam-marquee-track").evaluate((el) => getComputedStyle(el).animationName)).toBe(
    "usam-marquee",
  );
  await ctx.close();
});

test("desktop gets Lenis and a magnetic CTA", async ({ browser }) => {
  const { ctx, page } = await open(browser, {}, "en", { lenis: true });
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lenis || "")).toBe("on");
  const cta = page.locator(".cta-card .usam-magnetic");
  await cta.scrollIntoViewIfNeeded();
  await expect(cta.locator("a.button")).toBeVisible();
  // Leaving the landing stops Lenis.
  await page.locator("header a[href=\"/pricing\"]").first().click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lenis || "")).toBe("");
  await ctx.close();
});

for (const lang of ["en", "ar"]) {
  test(`reduced motion: all sections show, loops stop, no Lenis, ${lang}`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, { reducedMotion: "reduce" }, lang);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.documentElement.dataset.lenis || "")).toBe("");
    expect(await page.locator(".landing-partners .usam-marquee-track").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    // The stats show final numbers at once.
    await expect(page.locator(".landing-stats-grid .usam-countup").first()).toHaveText(lang === "ar" ? "٤" : "4");
    // Hidden items have no offset, so a jump shows them in place.
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => hiddenCount(page)).toBe(0);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test("no invented social proof: the testimonials section stays out until real ones exist", async ({ browser }) => {
  const { ctx, page } = await open(browser);
  await expect(page.locator("main#main .landing-stats")).toBeAttached();
  await expect(page.locator(".social-proof")).toHaveCount(0);
  await ctx.close();
});
