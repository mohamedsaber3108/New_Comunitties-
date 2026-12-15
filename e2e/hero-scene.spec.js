// Landing hero, Act 1 ("One space, four pathways"). It replaces the old
// 5-second intro: the hero is usable at once, has no Skip button and keeps
// no session flag. Words rise by word (never by letter), the four pathway
// cards link to their communities, and reduced motion stops every loop.
// Screenshots go to $E2E_DIR.
/* global getComputedStyle, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";

const shot = (page, name) =>
  process.env.E2E_DIR ? page.screenshot({ path: `${process.env.E2E_DIR}/hero-${name}.png` }) : null;

async function open(browser, lang, opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  const page = await ctx.newPage();
  await page.goto("/");
  // main#main is the app; the static first-paint shell has no id.
  return { ctx, page, hero: page.locator("main#main section.hero.hero-scene") };
}

for (const lang of ["en", "ar"]) {
  test(`hero scene renders and is usable at once, ${lang}`, async ({ browser }) => {
    const { ctx, page, hero } = await open(browser, lang);
    await expect(hero).toBeVisible();
    // No intro overlay, no Skip button, no session flag.
    await expect(hero).not.toHaveClass(/\bintro\b/);
    await expect(page.getByRole("button", { name: /Skip intro|تخطي المقدمة/ })).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("usam-intro-seen"))).toBeNull();

    // The heading keeps one accessible name; words are split by word only.
    const h1 = hero.locator("h1");
    const name = lang === "ar" ? "المكان الذي تلتقي فيه الفرص." : "The place where people and possibilities meet.";
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    expect(await h1.locator(".split-word").count()).toBe(name.split(" ").length);
    // Arabic headings keep letters joined: no negative tracking.
    if (lang === "ar") expect(await h1.evaluate((el) => getComputedStyle(el).letterSpacing)).toMatch(/^(normal|0px)$/);

    // The primary CTA is clickable within 1s.
    await hero.locator(".hero-actions .button-accent").click({ trial: true, timeout: 1000 });

    // Four pathway cards link to their communities; decoration is hidden.
    const cards = hero.locator(".hero-card");
    await expect(cards).toHaveCount(4);
    const hrefs = await cards.evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    expect(hrefs).toEqual([
      "/communities/launchpad",
      "/communities/freelancespace",
      "/communities/hrconnect",
      "/communities/studentzone",
    ]);
    for (const sel of [".hero-mesh", ".hero-threads", ".hero-core"])
      await expect(hero.locator(sel)).toHaveAttribute("aria-hidden", "true");

    // Keyboard: a card takes focus with a visible ring.
    await cards.first().focus();
    expect(await cards.first().evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");

    await page.waitForTimeout(1700);
    await shot(page, `${lang}-settled`);
    await ctx.close();
  });
}

test("hero scene: reduced motion stops the loops and shows the final frame", async ({ browser }) => {
  const { ctx, page, hero } = await open(browser, "en", { reducedMotion: "reduce" });
  await expect(hero).toBeVisible();
  const names = await page.evaluate(() =>
    ["main#main .mesh-blob", "main#main .hero-card", "main#main .core-ring"].map((s) => getComputedStyle(document.querySelector(s)).animationName),
  );
  expect(names).toEqual(["none", "none", "none"]);
  await expect(hero.locator(".thread-spark").first()).toBeHidden();
  // Everything is in place and opaque straight away.
  const ops = await page.evaluate(() =>
    ["main#main .hero h1 .split-word-inner", "main#main .hero-actions", "main#main .hero-card-slot"].map(
      (s) => getComputedStyle(document.querySelector(s)).opacity,
    ),
  );
  expect(ops).toEqual(["1", "1", "1"]);
  await shot(page, "reduced");
  await ctx.close();
});

test("hero scene: mobile width keeps all four cards on screen", async ({ browser }) => {
  const { ctx, page, hero } = await open(browser, "ar", { viewport: { width: 390, height: 844 } });
  const stage = await hero.locator(".hero-stage").boundingBox();
  for (const box of await hero.locator(".hero-card").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(390);
    expect(box.top).toBeGreaterThanOrEqual(stage.y - 1);
  }
  // No sideways scroll.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await ctx.close();
});
