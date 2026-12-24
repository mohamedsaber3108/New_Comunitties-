// A signed-in member's page must be drawn once, in the member shell: no public
// layout first, no remount when GET /me answers, one data fetch, low CLS.
/* global window, document, PerformanceObserver */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail } from "./helpers.js";

async function member(browser, lang = "en") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
  const page = await ctx.newPage();
  const email = uniqueEmail("boot");
  await signUp(page, { name: "Boot Member", email });
  await verifyEmail(email);
  return { ctx, page };
}

test("the session hint cookie is readable, holds no secret, and goes away on sign-out", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  const cookies = await ctx.cookies();
  const hint = cookies.find((c) => c.name === "usam_s");
  expect(hint?.value).toBe("1");
  expect(hint?.httpOnly).toBe(false);
  expect(cookies.find((c) => c.name === "usam_session")?.httpOnly).toBe(true);
  await page.request.post("/api/v1/auth/logout");
  expect((await ctx.cookies()).find((c) => c.name === "usam_s")).toBeUndefined();
  await ctx.close();
});

for (const path of ["/communities/launchpad"]) {
  test(`${path}: one data fetch, no public layout, no remount, no layout shift`, async ({ browser }) => {
    const { ctx, page } = await member(browser);
    await page.addInitScript(() => {
      window.__cls = 0;
      window.__publicSeen = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
      // Any time the public header or footer is drawn for a member, count it
      // (the hidden static landing shell inside .boot-shell does not count).
      new MutationObserver(() => {
        if (document.querySelector("#root > :not(.boot-shell) .site-header, #root > :not(.boot-shell) .site-footer, #root > .site-header")) window.__publicSeen++;
      }).observe(document, { childList: true, subtree: true });
    });
    const hits = { detail: 0, posts: 0 };
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (u.pathname === "/api/v1/communities/launchpad") hits.detail++;
      if (u.pathname === "/api/v1/posts" && u.searchParams.get("community") === "launchpad") hits.posts++;
    });
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".app-topbar")).toBeVisible();
    // Mark the page's own elements; a remount would create new ones.
    await page.evaluate(() => {
      document.querySelector("h1").dataset.mark = "first";
      document.querySelector("main").dataset.mark = "first";
    });
    await page.waitForTimeout(1500);
    await expect(page.locator("h1")).toHaveAttribute("data-mark", "first");
    await expect(page.locator("main")).toHaveAttribute("data-mark", "first");
    expect(hits).toEqual({ detail: 1, posts: 1 });
    expect(await page.evaluate(() => window.__publicSeen)).toBe(0);
    expect(await page.evaluate(() => window.__cls)).toBeLessThan(0.05);
    await ctx.close();
  });
}

test("a visitor keeps the public layout and is not shown the member shell", async ({ page }) => {
  await page.goto("/communities/launchpad");
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator(".site-header")).toBeVisible();
  await expect(page.locator(".app-topbar")).toHaveCount(0);
  await expect(page.getByTestId("shell-skeleton")).toHaveCount(0);
});
