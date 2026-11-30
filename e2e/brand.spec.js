// SHC-01 design tokens and FE-06 brand surfaces.
/* global document, getComputedStyle, window */ // only inside browser callbacks
import { test, expect } from "@playwright/test";

const look = (page) =>
  page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const wash = getComputedStyle(document.body, "::before");
    const header = getComputedStyle(document.querySelector(".site-header"));
    const tok = (n) => root.getPropertyValue(n).trim();
    return {
      space2: tok("--space-2"),
      space8: tok("--space-8"),
      radiusXs: tok("--radius-xs"),
      radius2xl: tok("--radius-2xl"),
      ring: tok("--focus-ring-width"),
      shadowLg: tok("--shadow-lg"),
      washImage: wash.backgroundImage,
      washPosition: wash.position,
      washTransform: wash.transform,
      bodyImage: getComputedStyle(document.body).backgroundImage,
      filter: header.backdropFilter,
      headerBg: header.backgroundColor,
    };
  });
// Alpha of a computed colour: rgba(r, g, b, a) or color(srgb r g b / a).
const alpha = (c) => Number((c.match(/\/\s*([\d.]+)\)$/) || c.match(/,\s*([\d.]+)\)$/) || [0, "1"])[1]);

async function open(page, { theme = "light", lang = "en" } = {}) {
  await page.addInitScript(
    ([t, l]) => {
      localStorage.setItem("usam-theme", t);
      localStorage.setItem("usam-lang", l);
      sessionStorage.setItem("usam-intro-seen", "1");
    },
    [theme, lang],
  );
  await page.goto("/");
  if (theme === "dark") await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
}
async function glow(page) {
  const card = page.locator(".feature, .explore-card, .resource-card, .perk-card").first();
  await expect(card).toBeAttached();
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  await expect.poll(() => card.evaluate((el) => getComputedStyle(el).boxShadow)).toContain("0px 0px 0px 1px");
  return card.evaluate((el) => getComputedStyle(el).boxShadow);
}

test("tokens, fixed page wash, glass header and card glow, light and dark", async ({ browser }) => {
  const seen = {};
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage();
    await open(page, { theme });
    const v = await look(page);
    expect([v.space2, v.space8, v.radiusXs, v.radius2xl, v.ring]).toEqual(["8px", "64px", "4px", "32px", "3px"]);
    // The wash sits on a fixed layer behind the page, not on body itself.
    expect(v.washImage).toContain("radial-gradient");
    expect(v.washPosition).toBe("fixed");
    expect(v.bodyImage).toBe("none");
    expect(v.filter).toContain("blur");
    expect(alpha(v.headerBg)).toBeCloseTo(0.93, 2);
    // The wash must be seen, not only set: the same view with the wash
    // hidden must look different.
    await page.evaluate(() => window.scrollTo(0, 0));
    const withWash = await page.screenshot({ animations: "disabled" });
    const hide = await page.addStyleTag({ content: "body::before { display: none !important; }" });
    const without = await page.screenshot({ animations: "disabled" });
    await hide.evaluate((el) => el.remove());
    expect(withWash.equals(without), `wash visible in ${theme}`).toBe(false);
    seen[theme] = { shadowLg: v.shadowLg, glow: await glow(page) };
    await page.close();
  }
  // Each theme has its own large shadow and its own glow colour.
  expect(seen.light.shadowLg).not.toBe(seen.dark.shadowLg);
  expect(seen.light.glow).not.toBe(seen.dark.glow);
});

test("Arabic mirrors the wash so the gold corner sits on the start side", async ({ page }) => {
  await open(page, { lang: "ar" });
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  expect((await look(page)).washTransform).toBe("matrix(-1, 0, 0, 1, 0, 0)");
});

test("reduced transparency turns the glass off", async ({ page }) => {
  await open(page);
  // Chromium cannot emulate prefers-reduced-transparency, so read the rule.
  const rule = await page.evaluate(() => {
    for (const sheet of document.styleSheets) {
      let rules = [];
      try {
        rules = [...sheet.cssRules];
      } catch {
        continue;
      }
      const r = rules.find((x) => x.conditionText?.includes("prefers-reduced-transparency"));
      if (r) return r.cssText;
    }
    return "";
  });
  expect(rule).toContain(".site-header");
  expect(rule).toContain("backdrop-filter: none");
  expect(rule).toContain("background: var(--header)");
});
