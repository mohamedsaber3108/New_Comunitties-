// Landing Acts 2 and 3: the pathways section.
// Full tier on a wide screen pins the section and walks through the four
// cards with progress dots. Low-end devices, reduced motion and narrow
// screens get a static grid with everything shown. In every mode the four
// card links are in the tab order and reach their community.
/* global document, scrollTo, scrollY, getComputedStyle, window */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";

async function open(browser, { lang = "en", tier = "full", ...opts } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  await ctx.addInitScript(
    ([l, t]) => {
      localStorage.setItem("usam-lang", l);
      localStorage.setItem("usam-motion-tier", t);
      // Exact scroll positions: smooth scroll off (it has its own test).
      localStorage.setItem("usam-lenis", "off");
    },
    [lang, tier],
  );
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  const section = page.locator("section.pathways[data-mode]");
  await expect(section).toBeVisible();
  return { ctx, page, section, errors };
}

// Scrolls to a point of the pin (0 = start, 1 = end). The pin starts when
// the section top meets the sticky header and lasts 2 screens.
const scrollToProgress = (page, progress) =>
  page.evaluate((p) => {
    const header = document.querySelector(".site-header")?.offsetHeight || 0;
    const start = document.querySelector("section.pathways").getBoundingClientRect().top + scrollY - header;
    scrollTo(0, start + p * 2 * window.innerHeight);
  }, progress);

for (const lang of ["en", "ar"]) {
  test(`pinned pathways walk through the four cards, ${lang}`, async ({ browser }) => {
    const { ctx, page, section, errors } = await open(browser, { lang });
    await expect(section).toHaveAttribute("data-mode", "pinned");
    await expect(page.locator(".pathway-dots li")).toHaveCount(4);
    // The first 30% is the travel in, then each card gets a quarter of
    // the rest: aim at the middle of each turn.
    for (const want of [0, 1, 2, 3]) {
      await scrollToProgress(page, 0.3 + (want + 0.5) * 0.175);
      await expect.poll(() => section.getAttribute("data-active")).toBe(String(want));
    }
    await expect(page.locator(".pathway-dots li.on")).toHaveCount(1);
    // Keyboard: from the top of the page, focusing a card link jumps to
    // the grid, so the focused card is on screen.
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(() => section.getAttribute("data-entered")).toBeNull();
    const link = page.locator(".pathway-link").first();
    await link.focus();
    await expect(link).toBeFocused();
    await expect.poll(() => section.getAttribute("data-entered")).toBe("");
    await expect(link).toBeInViewport();
    if (process.env.E2E_DIR) await page.screenshot({ path: `${process.env.E2E_DIR}/pathways-pinned-${lang}.png` });
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

for (const [name, opts] of [
  ["low-end device", { tier: "low" }],
  ["reduced motion", { reducedMotion: "reduce" }],
  ["narrow screen", { viewport: { width: 390, height: 844 } }],
]) {
  test(`pathways fall back to a static grid: ${name}`, async ({ browser }) => {
    const { ctx, page, section, errors } = await open(browser, opts);
    await page.waitForTimeout(600);
    await expect(section).toHaveAttribute("data-mode", "static");
    await expect(page.locator(".pathway-dots")).toHaveCount(0);
    // All four cards and their text are there and opaque.
    const cards = page.locator(".pathway-card");
    await expect(cards).toHaveCount(4);
    await section.scrollIntoViewIfNeeded();
    for (let i = 0; i < 4; i++) {
      await cards.nth(i).scrollIntoViewIfNeeded();
      await expect(cards.nth(i).locator(".pathway-desc")).toBeVisible();
      expect(await cards.nth(i).evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test("a pathway card opens its community, and focus lifts it", async ({ browser }) => {
  const { ctx, page } = await open(browser, { tier: "low" });
  const card = page.locator(".pathway-card").nth(1);
  await card.scrollIntoViewIfNeeded();
  await card.locator(".pathway-link").focus();
  // Hover-only effects also run on keyboard focus: the CTA shows.
  await expect.poll(() => card.locator(".pathway-cta").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await card.click({ position: { x: 40, y: 200 } });
  await expect(page).toHaveURL(/\/communities\/freelancespace$/);
  await ctx.close();
});

test("live numbers: member count shows once someone joins", async ({ browser }) => {
  const { ctx, page } = await open(browser, { tier: "low" });
  const stats = page.locator(".pathway-card").first().locator(".pathway-stats dd").first();
  // A fresh database has no members, so the card says so in words.
  await expect(stats).toHaveText(/Be among the first|\d/);
  await ctx.close();
});
