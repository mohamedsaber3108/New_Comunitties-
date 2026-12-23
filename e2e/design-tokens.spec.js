/* global document, getComputedStyle, NodeFilter */
// Design scale (launch spec 3): tokens load, no text below the minimum
// (12px, 13px in Arabic), Arabic headings and eyebrows keep normal tracking,
// one icon stroke width, one H2 size and the display size on the hero H1.
import { test, expect } from "@playwright/test";

const PAGES = ["/", "/pricing", "/communities", "/login"];

async function open(page, lang, url, width = 1280) {
  await page.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
  await page.setViewportSize({ width, height: 900 });
  await page.goto(url);
  await page.locator("main, form").first().waitFor();
}

// Smallest font size of any element that renders visible text.
const smallestText = () => {
  const seen = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "none") continue;
    // Screen-reader-only text is clipped to 1px; it is not seen.
    if (r.width <= 1 || r.height <= 1) continue;
    seen.push({ size: parseFloat(s.fontSize), text: n.textContent.trim().slice(0, 30), cls: el.className });
  }
  seen.sort((a, b) => a.size - b.size);
  return seen[0];
};

for (const lang of ["en", "ar"]) {
  for (const url of PAGES) {
    test(`${lang} ${url}: no text below the minimum`, async ({ page }) => {
      await open(page, lang, url);
      // The landing renders below-the-fold sections one frame later.
      await page.waitForTimeout(500);
      const min = await page.evaluate(smallestText);
      expect(min.size, JSON.stringify(min)).toBeGreaterThanOrEqual(lang === "ar" ? 13 : 12);
    });
  }
}

test("tokens are defined; Arabic minimum step is 13px", async ({ page }) => {
  await open(page, "en", "/");
  const en = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--fs-12").trim());
  expect(en).toBe("12px");
  const space = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--space-5").trim());
  expect(space).toBe("24px");
  await page.evaluate(() => {
    document.documentElement.lang = "ar";
  });
  const ar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--fs-12").trim());
  expect(ar).toBe("13px");
});

test("landing: one H2 size, display H1, one icon stroke", async ({ page }) => {
  await open(page, "en", "/", 1536);
  await page.locator(".cta-card h2").waitFor();
  const r = await page.evaluate(() => {
    const sizes = [".section-head h2", ".philosophy-copy h2", ".integration h2", ".cta-card h2", ".pathways-head h2"]
      .map((s) => document.querySelector(s))
      .filter(Boolean)
      .map((el) => getComputedStyle(el).fontSize);
    const strokes = [...document.querySelectorAll("svg.lucide")].map((el) => getComputedStyle(el).strokeWidth);
    return { sizes, h1: getComputedStyle(document.querySelector(".hero h1")).fontSize, strokes: [...new Set(strokes)] };
  });
  expect(r.sizes.length).toBeGreaterThanOrEqual(4);
  expect(new Set(r.sizes).size, r.sizes.join()).toBe(1);
  expect(r.sizes[0]).toBe("48px");
  expect(r.h1).toBe("64px");
  expect(r.strokes).toEqual(["1.75px"]);
});

test("Arabic headings and eyebrows: no tracking, no case change", async ({ page }) => {
  await open(page, "ar", "/");
  await page.locator(".cta-card h2").waitFor();
  const bad = await page.evaluate(() =>
    [...document.querySelectorAll("h1, h2, h3, .eyebrow, .feature-no")]
      .map((el) => ({ el: el.className || el.tagName, s: getComputedStyle(el) }))
      .filter(({ s }) => !["0px", "normal"].includes(s.letterSpacing) || s.textTransform !== "none")
      .map(({ el, s }) => `${el}: ${s.letterSpacing} ${s.textTransform}`),
  );
  expect(bad).toEqual([]);
});
