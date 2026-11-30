// SHC-01 design tokens and FE-06 brand surfaces.
/* global document, getComputedStyle */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";

test.beforeEach(async ({ context }) =>
  context.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  }),
);

const tokens = (page) =>
  page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return Object.fromEntries(
      ["--space-2", "--space-8", "--radius-xs", "--radius-2xl", "--focus-ring-width", "--shadow-lg"].map((n) => [
        n,
        s.getPropertyValue(n).trim(),
      ]),
    );
  });

for (const theme of ["light", "dark"]) {
  test(`${theme}: tokens, page wash, glass header, card glow`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("usam-theme", t), theme);
    await page.goto("/");
    if (theme === "dark") await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const t = await tokens(page);
    expect(t["--space-2"]).toBe("8px");
    expect(t["--space-8"]).toBe("64px");
    expect(t["--radius-xs"]).toBe("4px");
    expect(t["--radius-2xl"]).toBe("32px");
    expect(t["--focus-ring-width"]).toBe("3px");
    expect(t["--shadow-lg"]).not.toBe("");

    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundImage);
    expect(bodyBg).toContain("radial-gradient");

    const header = page.locator(".site-header").first();
    const glass = await header.evaluate((el) => {
      const s = getComputedStyle(el);
      return { filter: s.backdropFilter, bg: s.backgroundColor };
    });
    expect(glass.filter).toContain("blur");
    // See-through: the colour has an alpha below 1.
    expect(glass.bg).toMatch(/rgba?\(.*,\s*0?\.\d+\)|color\(.* \/ 0?\.\d+\)/);

    const card = page.locator(".feature, .explore-card, .resource-card, .perk-card").first();
    await expect(card).toBeAttached();
    {
      await card.scrollIntoViewIfNeeded();
      await card.hover();
      await expect
        .poll(() => card.evaluate((el) => getComputedStyle(el).boxShadow))
        .toContain("0px 0px 0px 1px");
    }
  });
}

test("reduced transparency keeps the header solid", async ({ page }) => {
  await page.goto("/");
  // Chromium has no prefers-reduced-transparency emulation; check the rule
  // is in the stylesheet instead.
  const hasRule = await page.evaluate(() =>
    [...document.styleSheets].some((sheet) => {
      try {
        return [...sheet.cssRules].some((r) => r.cssText.includes("prefers-reduced-transparency") && r.cssText.includes("site-header"));
      } catch {
        return false;
      }
    }),
  );
  expect(hasRule).toBe(true);
});
