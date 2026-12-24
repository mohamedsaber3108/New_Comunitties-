// FE-07 (COM-FE-04), SEC-07: fonts are self-hosted. No request goes to
// Google Fonts, the Arabic and Latin fonts load from this site, and the CSP
// no longer allows the Google font hosts.
/* global document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";

for (const lang of ["ar", "en"]) {
  test(`fonts load from this site only (${lang})`, async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript((l) => {
      localStorage.setItem("usam-lang", l);
      sessionStorage.setItem("usam-intro-seen", "1");
    }, lang);
    const page = await ctx.newPage();
    const outside = [];
    const fonts = [];
    const refused = [];
    page.on("console", (m) => {
      if (/Refused to load the font|Content Security Policy/i.test(m.text())) refused.push(m.text());
    });
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) outside.push(r.url());
      if (u.pathname.endsWith(".woff2")) fonts.push(u);
    });
    const res = await page.goto("/");
    const csp = res.headers()["content-security-policy"] || "";
    expect(csp).not.toMatch(/googleapis|gstatic/);
    // font-src is exactly self: no data:, no outside host.
    expect(csp).toMatch(/font-src .self.(;|$)/);
    await page.evaluate(() => document.fonts.ready);
    const ok = await page.evaluate(async (l) => {
      const fam = l === "ar" ? "Tajawal" : "DM Sans";
      const sample = l === "ar" ? "مرحبا" : "Hello";
      await document.fonts.load(`800 40px "${fam}"`, sample);
      return document.fonts.check(`800 40px "${fam}"`, sample);
    }, lang);
    expect(ok).toBe(true);
    expect(outside).toEqual([]);
    expect(refused).toEqual([]);
    expect(fonts.length).toBeGreaterThan(0);
    const origin = new URL(page.url()).origin;
    for (const f of fonts) {
      expect(f.origin).toBe(origin);
      expect(f.pathname).toMatch(/^\/assets\/.+\.woff2$/);
    }
    if (process.env.E2E_DIR) await page.screenshot({ path: `${process.env.E2E_DIR}/fonts-${lang}.png` });
    await ctx.close();
  });
}

// Only the first-paint fonts of the saved language are preloaded.
const PRELOADS = {
  ar: { "/": [/tajawal-arabic-400/, /tajawal-arabic-800/], "/login": [/tajawal-arabic-400/, /tajawal-arabic-800/] },
  en: { "/": [/dmsans-latin-[^e]/, /manrope-latin-[^e]/], "/login": [/dmsans-latin-[^e]/] },
};
for (const lang of ["ar", "en"]) {
  for (const route of ["/", "/login"]) {
    test(`preloads only the first-paint fonts (${lang} ${route})`, async ({ browser }) => {
      const ctx = await browser.newContext();
      await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
      const page = await ctx.newPage();
      await page.goto(route);
      const hrefs = await page.evaluate(() =>
        [...document.querySelectorAll('link[rel="preload"][as="font"]')].map((l) => l.getAttribute("href")),
      );
      const want = PRELOADS[lang][route];
      expect(hrefs.length).toBe(want.length);
      for (const re of want) expect(hrefs.some((h) => re.test(h)), `${re} in ${hrefs}`).toBe(true);
      await ctx.close();
    });
  }
}

test("the font licences are served", async ({ request }) => {
  for (const f of ["dmsans", "manrope", "tajawal"]) {
    const r = await request.get(`/fonts/LICENSES/${f}-OFL.txt`);
    expect(r.status()).toBe(200);
    expect(await r.text()).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i);
  }
});
