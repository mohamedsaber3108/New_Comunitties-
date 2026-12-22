// COM-NF-03: help page and USAM product links (NF-15, NF-16).
/* global document */ // only inside browser callbacks
import { test, expect } from "@playwright/test";

const TITLES = {
  en: ["Getting started", "Groups and posts", "Events", "Account and two-step sign-in", "Privacy and reporting", "Other USAM products"],
  ar: ["البدء", "المجتمعات والمنشورات", "الفعاليات", "الحساب والتحقق بخطوتين", "الخصوصية والإبلاغ", "منتجات USAM الأخرى"],
};

async function open(page, lang) {
  await page.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
}

test("Help opens from the footer", async ({ page }) => {
  await open(page, "en");
  await page.goto("/");
  await page.locator("footer").getByRole("link", { name: "Help", exact: true }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("Help opens from the top nav (More menu)", async ({ page }) => {
  await open(page, "en");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.locator(".desktop-nav").getByRole("button", { name: "More" }).click();
  await page.locator(".nav-more-list").getByRole("link", { name: "Help", exact: true }).click();
  await expect(page).toHaveURL(/\/help$/);
});

for (const lang of ["en", "ar"]) {
  test(`all sections are visible in ${lang}`, async ({ page }) => {
    await open(page, lang);
    await page.goto("/help");
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    for (const title of TITLES[lang]) {
      await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
    }
  });
}

test("product links are safe and coming-soon items have no href", async ({ page }) => {
  await open(page, "en");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/help");
  const links = page.locator(".help-products a");
  await expect(links).toHaveCount(4);
  for (const a of await links.all()) {
    await expect(a).toHaveAttribute("target", "_blank");
    await expect(a).toHaveAttribute("rel", "noopener noreferrer");
    const href = await a.getAttribute("href");
    expect(href).toMatch(/^https:\/\/[a-z-]*\.?usamif\.com\/?$/);
    expect(href).not.toMatch(/[?#]/);
  }
  const soon = page.locator("[data-coming-soon]");
  await expect(soon).toHaveCount(1);
  await expect(soon.first()).toContainText("Coming soon");
  await expect(soon.first()).not.toHaveAttribute("href", /.*/);
  expect(await page.locator("[data-coming-soon] a").count()).toBe(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
