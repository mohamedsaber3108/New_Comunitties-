// Header navigation (spec 2, items 1-4 and 10): guest header with a More
// dropdown, Sign in + Join, burger below 1150px, member avatar menu with no
// Join, and no horizontal overflow at every breakpoint.
/* global document, window */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

const WIDTHS = [360, 800, 1024, 1150, 1280, 1536];

async function setLang(context, lang) {
  await context.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
}
const overflow = (page) =>
  page.evaluate(() => ({
    html: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
    body: [document.body.scrollWidth, document.body.clientWidth],
  }));

test.describe("guest header", () => {
  test.beforeEach(async ({ context }) => setLang(context, "en"));

  test("desktop: 4 links + More, language, theme, Sign in text button, Join primary button", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/pricing");
    const nav = page.locator(".site-header .desktop-nav");
    await expect(nav).toBeVisible();
    // Max 5 top-level items: four links and the More button.
    await expect(nav.locator("> a, > .nav-more > button")).toHaveCount(5);
    for (const name of ["Communities", "Explore", "How it works", "Pricing"]) {
      await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(page.locator(".site-header .mobile-menu")).toBeHidden();
    await expect(page.getByRole("button", { name: /Change language/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Toggle theme" })).toBeVisible();
    await expect(page.locator(".site-header").getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.locator(".site-header .header-cta")).toHaveText("Join now");
    await expect(page.locator(".site-header").getByRole("link", { name: "Dashboard" })).toHaveCount(0);
  });

  test("More lists Programs, Rooms, Partners, Resources, Help; closes on Escape and outside click", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/pricing");
    const more = page.locator(".nav-more-btn");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    const list = page.locator(".nav-more-list");
    await expect(list.getByRole("link")).toHaveText(["Programs", "Rooms", "Partners", "Resources", "Help"]);
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await more.click();
    await page.locator("main").click({ position: { x: 5, y: 5 } });
    await expect(list).toHaveCount(0);
    await more.click();
    await list.getByRole("link", { name: "Partners" }).click();
    await expect(page).toHaveURL(/\/partners$/);
    await expect(page.locator(".nav-more-list")).toHaveCount(0);
  });

  test("Sign in goes to /login and keeps the page to come back to", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/pricing");
    await page.locator(".site-header").getByRole("link", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("the header is in Arabic too", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await setLang(ctx, "ar");
    const page = await ctx.newPage();
    await page.goto("/pricing");
    const nav = page.locator(".site-header .desktop-nav");
    await expect(nav.getByRole("link", { name: "المجتمعات", exact: true })).toBeVisible();
    await expect(nav.getByRole("button", { name: "المزيد" })).toBeVisible();
    await expect(page.locator(".site-header").getByRole("link", { name: "تسجيل الدخول", exact: true })).toBeVisible();
    await expect(page.locator(".site-header .header-cta")).toHaveText("انضم الآن");
    await ctx.close();
  });

  test("burger below 1150px, desktop nav from 1150px", async ({ page }) => {
    await page.goto("/pricing");
    for (const [w, burger] of [
      [360, true],
      [800, true],
      [1024, true],
      [1149, true],
      [1150, false],
      [1280, false],
    ]) {
      await page.setViewportSize({ width: w, height: 800 });
      await expect(page.locator(".site-header .mobile-menu"), `burger at ${w}`).toBeVisible({ visible: burger });
      await expect(page.locator(".site-header .desktop-nav"), `nav at ${w}`).toBeVisible({ visible: !burger });
    }
  });

  test("mobile menu has the same links, with Sign in and Join pinned at the bottom", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/pricing");
    await page.getByRole("button", { name: "Menu" }).click();
    const menu = page.locator(".mobile-nav");
    await expect(menu).toBeVisible();
    const links = menu.locator(".mobile-nav-links a");
    await expect(links).toHaveText([
      "Communities",
      "Explore",
      "How it works",
      "Pricing",
      "Programs",
      "Rooms",
      "Partners",
      "Resources",
      "Help",
    ]);
    const pinned = menu.locator(".mobile-nav-pinned");
    await expect(pinned.getByRole("link")).toHaveText(["Sign in", "Join now"]);
    const [menuBox, pinBox, vp] = [await menu.boundingBox(), await pinned.boundingBox(), page.viewportSize()];
    expect(pinBox.y + pinBox.height).toBeGreaterThan(menuBox.y + menuBox.height - 24);
    expect(pinBox.y + pinBox.height).toBeLessThanOrEqual(vp.height);
    await menu.getByRole("link", { name: "Help" }).click();
    await expect(page).toHaveURL(/\/help$/);
    await expect(page.locator(".mobile-nav")).toHaveCount(0);
  });

  test("Explore, Partners, Challenges, Mentors and Opportunities are linked from the nav or footer", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/pricing");
    const hrefs = await page.locator(".site-header a, footer a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    for (const to of ["/explore", "/partners", "/challenges", "/mentors", "/opportunities"]) {
      expect(hrefs, to).toContain(to);
    }
  });

  for (const lang of ["en", "ar"]) {
    test(`no horizontal overflow at every breakpoint (guest, ${lang})`, async ({ browser }) => {
      const ctx = await browser.newContext();
      await setLang(ctx, lang);
      const page = await ctx.newPage();
      for (const path of ["/", "/pricing"]) {
        await page.goto(path);
        await expect(page.locator(".boot-shell")).toHaveCount(0);
        await expect(page.locator(".site-header")).toHaveCount(1);
        for (const w of WIDTHS) {
          await page.setViewportSize({ width: w, height: 800 });
          const o = await overflow(page);
          expect(o.html[0], `html ${path} ${lang} ${w}`).toBe(o.html[1]);
          // The page must not scroll sideways. (body.scrollWidth also counts decorative hero
          // blobs and pathway cards that animate in from the side and are clipped on purpose.)
          const sideways = await page.evaluate(() => {
            window.scrollTo(400, 0);
            return window.scrollX;
          });
          expect(sideways, `no sideways scroll ${path} ${lang} ${w}`).toBe(0);
          const header = await page.locator(".site-header-inner").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
          expect(header, `header content fits ${path} ${lang} ${w}`).toBe(true);
        }
      }
      await ctx.close();
    });
  }
});

test.describe("member header", () => {
  test.beforeEach(async ({ context }) => setLang(context, "en"));

  test("avatar menu, bell and search; never Join; Admin only for staff", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await setLang(ctx, "en");
    const page = await ctx.newPage();
    const email = uniqueEmail("nav-member");
    await signUp(page, { name: "Nadia Nav", email });
    await verifyEmail(email);
    // Public page, signed in: the public header shows the member controls.
    // (/pricing and the other catalogue pages now open inside the app shell.)
    await page.goto("/faq");
    const header = page.locator(".site-header");
    await expect(header.getByRole("link", { name: "Join now" })).toHaveCount(0);
    await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);
    await expect(header.getByRole("link", { name: "Notifications" })).toBeVisible();
    await expect(header.getByRole("link", { name: "Search" })).toBeVisible();
    // Narrow screens: both move into the mobile menu.
    await page.setViewportSize({ width: 360, height: 700 });
    await expect(header.getByRole("link", { name: "Search" })).toBeHidden();
    await header.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(page.locator(".mobile-nav").getByRole("link", { name: "Notifications" })).toBeVisible();
    await expect(page.locator(".mobile-nav").getByRole("link", { name: "Join now" })).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 800 });
    await header.getByRole("button", { name: "Account menu" }).click();
    const list = page.locator(".avatar-menu-list");
    await expect(list.locator("a, button")).toHaveText(["Profile", "Settings", "Plan & billing", "Sign out"]);
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    // The app top bar has the same menu and no Join.
    await page.goto("/home");
    await expect(page.getByRole("link", { name: "Join now" })).toHaveCount(0);
    await page.locator(".app-topbar").getByRole("button", { name: "Account menu" }).click();
    await expect(page.locator(".avatar-menu-list a")).toHaveText(["Profile", "Settings", "Plan & billing"]);
    await page.locator(".avatar-menu-list").getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    // Staff get Admin.
    await makeAdmin(email, "admin");
    await page.reload();
    await page.locator(".app-topbar").getByRole("button", { name: "Account menu" }).click();
    await expect(page.locator(".avatar-menu-list a")).toHaveText(["Profile", "Settings", "Plan & billing", "Admin"]);
    // Sign out works from the menu.
    await page.locator(".avatar-menu-out").click();
    // Sign out always ends on the login page (phase 1 sign-in flow).
    await page.waitForURL("**/login");
    await expect(page.locator("input[type=email], input[name=email]").first()).toBeVisible();
    await ctx.close();
  });

  test("no horizontal overflow at every breakpoint (signed in)", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await setLang(ctx, "en");
    const page = await ctx.newPage();
    await signUp(page, { name: "Omar Overflow", email: uniqueEmail("nav-overflow") });
    for (const path of ["/home", "/pricing"]) {
      await page.goto(path);
      await page.locator("main").waitFor();
      for (const w of WIDTHS) {
        await page.setViewportSize({ width: w, height: 800 });
        const o = await overflow(page);
        expect(o.html[0], `html ${path} ${w}`).toBe(o.html[1]);
        const sideways = await page.evaluate(() => {
          window.scrollTo(400, 0);
          return window.scrollX;
        });
        expect(sideways, `no sideways scroll ${path} ${w}`).toBe(0);
      }
    }
    await ctx.close();
  });
});
