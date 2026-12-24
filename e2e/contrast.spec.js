// FE-06b: text contrast in the dark and the light theme at phone width
// (320 px), checked with axe color-contrast only, plus a screenshot of each
// page for an eye check. The general a11y spec fails on critical issues only;
// colour contrast is "serious", so it is checked here on its own.
/* global window, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { uniqueEmail, signUp, verifyEmail } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const PUBLIC = ["/", "/pricing", "/communities", "/events", "/login"];
const MEMBER = ["/home", "/feed", "/settings", "/me/activity", "/pricing", "/communities"];

async function contrast(page, url, theme, lang) {
  await page.goto(url);
  await page.locator("h1:visible, h2:visible").first().waitFor();
  // The landing first paints a static shell; measure the app that replaces it.
  await expect(page.locator(".boot-shell")).toHaveCount(0);
  await expect(page.locator(".skeleton-grid")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  if (process.env.E2E_DIR) {
    const name = `contrast-${theme}-${lang}-${url.replace(/\W+/g, "_") || "home"}.png`;
    await page.screenshot({ path: path.join(process.env.E2E_DIR, name), fullPage: true });
  }
  // Fades and staggers (FE-05) blend colours while they run, so wait until every
  // finite animation is done. Endless ones (the ticker) never finish.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: ["color-contrast"], resultTypes: ["violations"] });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")}: ${n.any[0]?.message || v.help}`));
  });
}

for (const theme of ["dark", "light"]) {
  for (const lang of ["ar", "en"]) {
    test(`contrast at 320 px, ${theme} theme, ${lang}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const ctx = await browser.newContext({ viewport: { width: 320, height: 720 } });
      await ctx.addInitScript(
        ([t, l]) => {
          localStorage.setItem("usam-theme", t);
          localStorage.setItem("usam-lang", l);
          sessionStorage.setItem("usam-intro-seen", "1");
        },
        [theme, lang],
      );
      const page = await ctx.newPage();
      const problems = [];
      for (const url of PUBLIC) for (const p of await contrast(page, url, theme, lang)) problems.push(`${url} ${p}`);
      // Sign up through English labels, then the language init script above wins on the next load.
      await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
      const email = uniqueEmail(`contrast-${theme}-${lang}`);
      await signUp(page, { name: "Contrast Tester", email });
      await verifyEmail(email);
      await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
      for (const url of MEMBER) for (const p of await contrast(page, url, theme, lang)) problems.push(`${url} ${p}`);
      await ctx.close();
      expect(problems).toEqual([]);
    });
  }
}
