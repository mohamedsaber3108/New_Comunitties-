// SEO and browser assets: robots, sitemap, icons, social image, per-route titles.
import { test, expect } from "@playwright/test";

test("robots.txt points at the sitemap", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toContain("Sitemap:");
  expect(body).toContain("Disallow: /admin");
  // Member-only pages are not indexed; /members, /mentors and /messages-style pages are not caught by a loose prefix.
  expect(body).toContain("Disallow: /me/");
  expect(body).toContain("Disallow: /me$");
  expect(body).not.toMatch(/^Disallow: \/me$/m);
  for (const old of ["/activity", "/participation", "/my-events", "/my-submissions"]) expect(body).toContain(`Disallow: ${old}`);
});

test("sitemap.xml lists public pages, not admin", async ({ request }) => {
  const res = await request.get("/sitemap.xml");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("xml");
  const body = await res.text();
  expect(body).toContain("/pricing");
  expect(body).not.toContain("/admin");
  // Signed-in pages and the old redirecting addresses are never listed.
  for (const p of ["/me", "/me/activity", "/activity", "/participation", "/my-events", "/my-submissions", "/offers"]) expect(body).not.toContain(`${p}</loc>`);
});

test("favicon and og:image resolve", async ({ page, request }) => {
  await page.goto("/");
  const icon = await page.locator('link[rel="icon"]').first().getAttribute("href");
  expect((await request.get(icon)).status()).toBe(200);
  const og = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(og).toMatch(/^https:\/\//);
  // The absolute URL is the production origin; check the same file on this server.
  const local = new URL(og).pathname;
  expect((await request.get(local)).status()).toBe(200);
  expect(await page.locator('meta[name="twitter:card"]').getAttribute("content")).toBe("summary_large_image");
});

test("title changes per route and language", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  await page.goto("/");
  const home = await page.title();
  await page.goto("/pricing");
  await expect.poll(() => page.title()).not.toBe(home);
  const en = await page.title();
  expect(en).toContain("Pricing");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/pricing$/);
  await page.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await page.goto("/pricing");
  await expect.poll(() => page.title()).not.toBe(en);
});
