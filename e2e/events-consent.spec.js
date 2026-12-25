/* global window, document */ // used only inside page.evaluate() callbacks
// COM-SHC-05: the "Help improve the hub" switch in Settings is off by default,
// can be saved on and off again, keeps its value after a reload, and the
// switch and its text pass axe in Arabic and English.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { uniqueEmail, signUp } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

// COM-SHC-05b: the privacy page has the event logging section, and the
// Settings switch links to it.
for (const [lang, title, link] of [
  ["en", "Usage logging", "Read the details"],
  ["ar", "تسجيل الاستخدام", "اقرأ التفاصيل"],
]) {
  test(`privacy page: event section and the Settings link (${lang})`, async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
    const page = await ctx.newPage();
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByTestId("event-logging")).toContainText(lang === "en" ? "180 days" : "١٨٠");
    await signUp(page, { name: "Privacy Reader", email: uniqueEmail("privacy") });
    await page.goto("/settings/privacy");
    await page.getByRole("link", { name: link }).click();
    await expect(page).toHaveURL(/\/privacy#event-logging$/);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await ctx.close();
  });
}

for (const [lang, label] of [
  ["en", "Help improve the hub"],
  ["ar", "ساعد في تحسين المنصة"],
]) {
  test(`settings switch: off by default, save on, reload, save off (${lang})`, async ({ browser }) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
    const page = await ctx.newPage();
    await signUp(page, { name: "Consent Member", email: uniqueEmail("consent") });
    await page.goto("/settings/privacy");
    const box = page.getByRole("checkbox", { name: new RegExp(label) });
    await expect(box).not.toBeChecked();

    // The first settings form is the profile form that holds the switch.
    const save = page.locator("form.settings-form").first().locator("button.button-accent");
    await box.check();
    await save.click();
    await expect.poll(async () => (await page.request.get("/api/v1/me")).json().then((j) => j.user.analyticsConsent)).toBe(true);
    await page.reload();
    await expect(page.getByRole("checkbox", { name: new RegExp(label) })).toBeChecked();

    // The page for this switch has no axe violation on the switch itself.
    // The page fade blends colours while it runs; measure after it ends.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
          .map((a) => a.finished.catch(() => {})),
      ),
    );
    await page.evaluate(axeSource);
    const found = await page.evaluate(async () => {
      const r = await window.axe.run(document.querySelector("form.settings-form"), { resultTypes: ["violations"] });
      return r.violations.filter((v) => v.impact === "critical" || v.impact === "serious").map((v) => v.id);
    });
    expect(found).toEqual([]);

    await page.getByRole("checkbox", { name: new RegExp(label) }).uncheck();
    await save.click();
    await expect.poll(async () => (await page.request.get("/api/v1/me")).json().then((j) => j.user.analyticsConsent)).toBe(false);
    await ctx.close();
  });
}
