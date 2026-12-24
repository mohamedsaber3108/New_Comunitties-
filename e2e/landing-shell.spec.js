// First paint without the app script: the built index.html carries a static
// copy of the landing header + hero (scripts/landing-shell.mjs). boot.js
// shows the copy of the saved language on "/" only, then starts the app,
// which replaces it with the same text. No inline script (CSP).
/* global document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { HERO_COPY } from "../src/landing/heroCopy.js";
import { AUTH_LABELS, GUEST_PRIMARY, MORE_LABEL } from "../src/nav/navConfig.js";

const headline = (lang) => HERO_COPY.lines.map((l) => l[lang]).join(" ");

test("the HTML carries both shells, no inline script, and the app is started by boot.js", async ({ request }) => {
  const html = await (await request.get("/")).text();
  for (const lang of ["ar", "en"]) {
    expect(html).toContain(`data-boot-shell="${lang}"`);
    expect(html).toContain(`aria-label="${headline(lang)}"`);
  }
  // Every script tag has a src: the CSP allows no inline script.
  for (const m of html.matchAll(/<script([^>]*)>/g)) expect(m[1]).toMatch(/\bsrc=/);
  expect(html).toContain('<script src="/boot.js"></script>');
  expect(html).toMatch(/<meta name="usam-app" content="\/assets\/index-[^"]+\.js">/);
  // The app script is not in the HTML any more: boot.js adds it.
  expect(html).not.toMatch(/<script type="module"/);
});

for (const lang of ["ar", "en"]) {
  test(`the shell paints before the app, then the app takes over with the same text, ${lang}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 823 } });
    await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    // Hold the app script, to look at the shell alone.
    let release;
    const held = new Promise((r) => (release = r));
    await page.route("**/assets/index-*.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const shell = page.locator(`.boot-shell[lang="${lang}"]`);
    await expect(shell).toBeVisible();
    await expect(page.locator(".boot-shell:visible")).toHaveCount(1);
    expect(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir])).toEqual([
      lang,
      lang === "ar" ? "rtl" : "ltr",
    ]);
    await expect(shell.locator("h1")).toHaveAttribute("aria-label", headline(lang));
    // The shell header is built from src/nav/navConfig.js: same links as the app header,
    // the More button, Sign in and Join.
    await expect(shell.locator(".desktop-nav > a")).toHaveText(GUEST_PRIMARY.map((i) => i[lang]));
    await expect(shell.locator(".desktop-nav .nav-more-btn")).toHaveText(MORE_LABEL[lang]);
    await expect(shell.locator(".header-actions .header-signin")).toHaveText(AUTH_LABELS.signin[lang]);
    await expect(shell.locator(".header-actions .header-cta")).toHaveText(AUTH_LABELS.join[lang]);
    // The header logo uses the small copy.
    await expect
      .poll(() => shell.locator("img.brand-logo").evaluate((img) => img.currentSrc))
      .toMatch(/usam-navigation-logo-240\.webp$/);
    release();
    // React puts the same header items there (same text, working More button).
    await expect(page.locator(".boot-shell")).toHaveCount(0);
    await expect(page.locator(".site-header .desktop-nav > a")).toHaveText(GUEST_PRIMARY.map((i) => i[lang]));
    await expect(page.locator(".site-header .nav-more-btn")).toHaveText(MORE_LABEL[lang]);
    await expect(page.locator(".site-header .header-signin")).toHaveText(AUTH_LABELS.signin[lang]);
    // React replaces the shell with the real hero, same headline.
    await expect(page.locator(".boot-shell")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: headline(lang) })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.classList.contains("boot-home"))).toBe(false);
    // The swap does not fade the page.
    expect(await page.locator("main#main").evaluate((m) => m.classList.contains("page-fade"))).toBe(false);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test("other pages never show the shell and start the app at once", async ({ browser }) => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  const page = await ctx.newPage();
  await page.goto("/pricing", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".boot-shell:visible")).toHaveCount(0);
  await expect(page.locator("h1").first()).toBeVisible({ timeout: 3000 });
  await expect(page.locator(".boot-shell")).toHaveCount(0);
  await ctx.close();
});
