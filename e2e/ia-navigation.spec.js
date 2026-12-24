// Phase 3 information architecture (spec section 2, items 5-9): members stay
// in the app shell, grouped sidebar, mobile bottom bar, merged pages with
// redirects, and the PageHeader Back + breadcrumbs from the route table.
/* global window, document, getComputedStyle */ // only inside evaluate() callbacks
import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, dbAll, dbRun } from "./helpers.js";

const setLang = (context, lang) =>
  context.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);

async function member(browser, { lang = "en", name = "IA Member", viewport = { width: 1280, height: 800 } } = {}) {
  const ctx = await browser.newContext({ viewport });
  await setLang(ctx, lang);
  const page = await ctx.newPage();
  const email = uniqueEmail("ia");
  await signUp(page, { name, email });
  await verifyEmail(email);
  const [row] = await dbAll("SELECT username FROM Users WHERE email = ?", [email]);
  return { ctx, page, email, username: row.username };
}

test("a signed-in member stays inside the app shell on the catalogue pages", async ({ browser }) => {
  const m = await member(browser);
  for (const path of ["/pricing", "/communities", "/programs", "/rooms", "/resources", "/perks", "/communities/launchpad"]) {
    await m.page.goto(path);
    await expect(m.page.locator(".app-topbar"), path).toBeVisible();
    await expect(m.page.locator(".sidebar"), path).toBeVisible();
    await expect(m.page.locator(".site-header"), path).toHaveCount(0);
    await expect(m.page.locator("footer.site-footer, .site-footer"), path).toHaveCount(0);
  }
  // The top bar crumb comes from the route table, not a fixed "Communities".
  await m.page.goto("/pricing");
  await expect(m.page.getByTestId("topbar-crumb")).toHaveText(/USAM\s*\/\s*Pricing/);
  await m.page.goto("/events");
  await expect(m.page.getByTestId("topbar-crumb")).toHaveText(/USAM\s*\/\s*Events/);
  await expect(m.page.getByTestId("topbar-crumb")).not.toContainText("Communities");
  await m.ctx.close();
});

test("a visitor keeps the public layout on the same pages", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await setLang(ctx, "en");
  const page = await ctx.newPage();
  for (const path of ["/pricing", "/communities", "/programs", "/rooms", "/resources", "/perks"]) {
    await page.goto(path);
    await expect(page.locator(".site-header"), path).toBeVisible();
    await expect(page.locator(".app-topbar"), path).toHaveCount(0);
    await expect(page.locator(".sidebar"), path).toHaveCount(0);
    await expect(page.getByTestId("bottom-nav"), path).toHaveCount(0);
  }
  // /offers is one page with /perks.
  await page.goto("/offers");
  await expect(page).toHaveURL(/\/perks\?tab=offers$/);
  await ctx.close();
});

test("sidebar: five groups (Admin for staff), collapsible and remembered, no icon used twice", async ({ browser }) => {
  const m = await member(browser);
  await m.page.goto("/home");
  const side = m.page.locator(".sidebar");
  const heads = side.locator(".side-group-toggle");
  await expect(heads).toHaveText(["Home", "Discover", "People", "Me"]);
  // Links per group.
  const nav = (name) => side.getByRole("navigation", { name, exact: true });
  await expect(nav("Home").getByRole("link")).toHaveText(["My space", "Feed", "Messages", "Notifications"]);
  await expect(nav("People").getByRole("link")).toHaveText(["Members", "Mentors", "Mentorship", "Organizations"]);
  await expect(nav("Me").getByRole("link")).toHaveText(["My profile", "My activity", "Saved", "Plan & billing", "Settings"]);
  // The merged and redirected pages are not linked.
  for (const gone of ["/activity", "/participation", "/my-events", "/my-submissions", "/offers"]) {
    await expect(side.locator(`a[href="${gone}"]`)).toHaveCount(0);
  }
  // Unique icons: every item draws a different lucide icon.
  const icons = await side.locator("a.side-link > svg").evaluateAll((svgs) => svgs.map((s) => [...s.classList].find((c) => /^lucide-(?!.*icon$)/.test(c) && c !== "lucide") || s.getAttribute("class")));
  expect(icons.length).toBeGreaterThan(15);
  expect(new Set(icons).size, icons.join(",")).toBe(icons.length);
  // Collapse Discover; it stays collapsed after a reload.
  const discover = heads.nth(1);
  await expect(discover).toHaveAttribute("aria-expanded", "true");
  await discover.click();
  await expect(discover).toHaveAttribute("aria-expanded", "false");
  await expect(side.getByRole("link", { name: "Rooms", exact: true })).toBeHidden();
  await m.page.reload();
  await expect(heads.nth(1)).toHaveAttribute("aria-expanded", "false");
  await expect(side.getByRole("link", { name: "Rooms", exact: true })).toBeHidden();
  await heads.nth(1).click();
  await expect(side.getByRole("link", { name: "Rooms", exact: true })).toBeVisible();
  // Staff also get Admin.
  await makeAdmin(m.email, "admin");
  await m.page.reload();
  await expect(heads).toHaveText(["Home", "Discover", "People", "Me", "Admin"]);
  await m.ctx.close();
});

test("mobile bottom bar: Home, Feed, Communities, Messages (badge), Me; hidden for visitors and on desktop", async ({ browser }) => {
  const a = await member(browser, { name: "Amal Bar", viewport: { width: 390, height: 780 } });
  const b = await member(browser, { name: "Badr Bar", viewport: { width: 1280, height: 800 } });
  const origin = new URL(a.page.url()).origin;
  const call = async (page, url, method, data) => {
    const r = await page.request.fetch(url, { method, data, headers: { Origin: origin } });
    expect(r.ok(), `${method} ${url} -> ${r.status()}`).toBeTruthy();
    return r.json();
  };
  for (const x of [a, b]) {
    await call(x.page, "/api/v1/me", "PATCH", { messagesEnabled: true, discoverable: true, dmPolicy: "everyone" });
    await call(x.page, "/api/v1/communities/launchpad/join", "POST");
  }
  await a.page.goto("/home");
  const bar = a.page.getByTestId("bottom-nav");
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("link")).toHaveText(["Home", "Feed", "Communities", "Messages", "Me"]);
  await expect(bar.getByTestId("bottom-badge-messages")).toHaveCount(0);
  // Safe-area padding is part of the bar; the page has room under it.
  const room = await a.page.evaluate(() => {
    const nav = document.querySelector('[data-testid="bottom-nav"]');
    const main = document.querySelector(".app-main");
    return { bar: nav.getBoundingClientRect().height, pad: parseFloat(getComputedStyle(main).paddingBottom), fixed: getComputedStyle(nav).position };
  });
  expect(room.fixed).toBe("fixed");
  expect(room.pad).toBeGreaterThanOrEqual(room.bar);
  // The last thing on a long page can be scrolled clear of the bar.
  await a.page.goto("/pricing");
  await a.page.waitForSelector(".app-main h1");
  await a.page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect.poll(() => a.page.evaluate(() => Math.round(window.scrollY + window.innerHeight))).toBeGreaterThanOrEqual(await a.page.evaluate(() => document.documentElement.scrollHeight) - 2);
  const gap = await a.page.evaluate(() => {
    const nav = document.querySelector('[data-testid="bottom-nav"]').getBoundingClientRect().top;
    const main = document.querySelector(".app-main");
    // Where the page content ends: the bottom of <main> minus its bottom padding.
    const contentEnd = main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom);
    return nav - contentEnd;
  });
  expect(gap).toBeGreaterThanOrEqual(-1);

  // Badr writes to Amal: the Messages item shows the unread count.
  const started = await call(b.page, "/api/v1/messages/start", "POST", { username: a.username });
  await call(b.page, `/api/v1/messages/${started.id}`, "POST", { body: "Hello from the bar test" });
  await expect(bar.getByTestId("bottom-badge-messages")).toHaveText("1");
  await expect(bar.getByRole("link", { name: /Messages, unread 1/ })).toBeVisible();
  // Me opens the member's own profile.
  await bar.getByRole("link", { name: "Me", exact: true }).click();
  await expect(a.page).toHaveURL(new RegExp(`/members/${a.username}$`));
  // Desktop: no bottom bar (the sidebar is there).
  await b.page.goto("/home");
  await expect(b.page.getByTestId("bottom-nav")).toBeHidden();
  // Visitors never get it.
  const guestCtx = await a.page.context().browser().newContext({ viewport: { width: 390, height: 780 } });
  const guest = await guestCtx.newPage();
  await guest.goto("/communities");
  await expect(guest.getByTestId("bottom-nav")).toHaveCount(0);
  await guestCtx.close();
  await a.ctx.close();
  await b.ctx.close();
});

test("old routes redirect; /me/activity holds the four pages as tabs; /me is the own profile in edit mode", async ({ browser }) => {
  const m = await member(browser);
  const { page } = m;
  const cases = [
    ["/activity", /\/me\/activity\?tab=activity$/],
    ["/my-events", /\/me\/activity\?tab=events$/],
    ["/my-submissions", /\/me\/activity\?tab=submissions$/],
    ["/participation", /\/me\/activity\?tab=groups$/],
    ["/participation?tab=preferences", /\/me\/activity\?tab=preferences$/],
  ];
  for (const [from, to] of cases) {
    await page.goto(from);
    await expect(page, from).toHaveURL(to);
  }
  await page.goto("/me/activity");
  const tabs = page.getByRole("tab");
  await expect(tabs).toContainText(["My activity", "My events", "My submissions", "Groups & chapters", "Notification preferences", "Organization teams"]);
  await expect(page.getByRole("tab", { name: "My activity", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { level: 1, name: "My activity" })).toBeVisible();
  await expect(page.getByText("Your journey starts here")).toBeVisible();
  await page.getByRole("tab", { name: "My events", exact: true }).click();
  await expect(page).toHaveURL(/tab=events$/);
  await expect(page.getByText("No registrations yet")).toBeVisible();
  await page.getByRole("tab", { name: "My submissions", exact: true }).click();
  await expect(page.getByText("No submissions yet")).toBeVisible();
  await page.getByRole("tab", { name: "Notification preferences", exact: true }).click();
  await expect(page.getByRole("tabpanel")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("tab", { name: "My submissions", exact: true })).toHaveAttribute("aria-selected", "true");

  // /me keeps working: it opens the own profile in edit mode.
  await page.goto("/me");
  await expect(page).toHaveURL(new RegExp(`/members/${m.username}\\?edit=1$`));
  await expect(page.getByRole("heading", { level: 2, name: "Basic information" })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page).toHaveURL(new RegExp(`/members/${m.username}$`));
  await expect(page.getByRole("heading", { level: 2, name: "Basic information" })).toHaveCount(0);
  await page.getByRole("button", { name: "Edit profile" }).click();
  await expect(page).toHaveURL(/edit=1$/);
  // Signed out, /me asks for sign-in and returns.
  await m.ctx.clearCookies();
  await page.goto("/me");
  await expect(page).toHaveURL(/\/login$/);
  await m.ctx.close();
});

test("PageHeader: Back names its parent, follows the route table, works from the keyboard, breadcrumbs on detail pages", async ({ browser }) => {
  const m = await member(browser);
  const { page } = m;
  const id = randomUUID();
  const stamp = new Date().toISOString().replace("T", " ").replace("Z", " +00:00");
  await dbRun(
    `INSERT INTO Events (id, title, startsAt, capacity, status, priceType, priceEgp, timezone, createdAt, updatedAt) VALUES (?, ?, ?, 20, 'published', 'free', 0, 'Africa/Cairo', ?, ?)`,
    [id, "IA Back Meetup", new Date(Date.now() + 5 * 86400_000).toISOString().replace("T", " ").replace("Z", " +00:00"), stamp, stamp],
  );
  // From the list: Back steps back in history to /events.
  await page.goto("/events");
  await page.locator("article", { hasText: "IA Back Meetup" }).getByRole("link", { name: "Explore more" }).click();
  await expect(page).toHaveURL(new RegExp(`/events/${id}$`));
  const back = page.getByRole("link", { name: "Back to Events" });
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute("href", "/events");
  const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("listitem")).toHaveText(["My space", "Events", "IA Back Meetup"]);
  await expect(crumbs.locator("[aria-current=page]")).toHaveText("IA Back Meetup");
  await back.click();
  await expect(page).toHaveURL(/\/events$/);

  // Opened directly (no history): Back goes to the parent from the table.
  await page.goto(`/events/${id}`);
  // The signed-in layout can replace the page once after load; focus on the
  // replaced Back link is lost, so focus and press again until it navigates.
  await expect(async () => {
    if (!/\/events$/.test(page.url())) {
      await back.focus();
      await page.keyboard.press("Enter");
    }
    await expect(page).toHaveURL(/\/events$/, { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
  await page.goto("/communities/launchpad");
  await expect(page.getByRole("link", { name: "Back to Communities" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator("[aria-current=page]")).toHaveText("LaunchPad");
  await page.goto(`/members/${m.username}`);
  await expect(page.getByRole("link", { name: "Back to Members" })).toBeVisible();
  // Non-root list pages go home; the root pages have no Back.
  await page.goto("/pricing");
  await expect(page.getByRole("link", { name: "Back to My space" })).toHaveAttribute("href", "/home");
  await page.goto("/home");
  await expect(page.getByTestId("page-back")).toHaveCount(0);
  // Same page, other tab (history has an entry for the same path): Back goes to the parent, not the other tab.
  await page.goto("/me/activity");
  await page.getByRole("tab", { name: "My events", exact: true }).click();
  await page.getByRole("link", { name: "Back to My space" }).click();
  await expect(page).toHaveURL(/\/home$/);
  // A visitor sees Back to the public home.
  await m.ctx.clearCookies();
  await page.goto("/pricing");
  await expect(page.getByRole("link", { name: "Back to Home" })).toHaveAttribute("href", "/");
  await m.ctx.close();
});

test("Arabic: Back and breadcrumbs mirror in RTL and carry Arabic names", async ({ browser }) => {
  const m = await member(browser, { lang: "ar", name: "عضو الاختبار" });
  const { page } = m;
  await page.goto("/communities/launchpad");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const back = page.getByTestId("page-back");
  await expect(back).toHaveAttribute("aria-label", "رجوع إلى المجتمعات");
  await expect(back).toHaveText("رجوع");
  // The arrow is flipped so it points to the start of the line (right).
  // Polled: the page can re-render once when the signed-in layout takes
  // over, which detaches the first svg (computed style "" or "none").
  await expect
    .poll(() => back.locator("svg").evaluate((s) => getComputedStyle(s).transform))
    .toMatch(/^matrix\(-1,/);
  // Breadcrumbs: logical order, no letter-spacing on Arabic text.
  const crumbs = page.getByRole("navigation", { name: "مسار التنقل" });
  await expect(crumbs).toBeVisible();
  const spacing = await crumbs.evaluate((n) => getComputedStyle(n).letterSpacing);
  expect(["normal", "0px"]).toContain(spacing);
  const crumb = await page.getByTestId("topbar-crumb").evaluate((n) => getComputedStyle(n).letterSpacing);
  expect(["normal", "0px"]).toContain(crumb);
  // Sidebar groups and bottom bar are Arabic, and the sidebar sits at the right edge.
  await expect(page.locator(".side-group-toggle")).toHaveText(["الرئيسية", "اكتشف", "الناس", "حسابي"]);
  const x = await page.locator(".sidebar").evaluate((n) => n.getBoundingClientRect().right);
  expect(Math.round(x)).toBe(1280);
  await page.setViewportSize({ width: 390, height: 780 });
  await expect(page.getByTestId("bottom-nav").getByRole("link")).toHaveText(["الرئيسية", "المنشورات", "المجتمعات", "الرسائل", "أنا"]);
  await back.click();
  await expect(page).toHaveURL(/\/communities$/);
  await m.ctx.close();
});

test("no horizontal overflow on the moved pages for a member (360 and 1280, Arabic and English)", async ({ browser }) => {
  for (const lang of ["en", "ar"]) {
    const m = await member(browser, { lang });
    for (const width of [360, 1280]) {
      await m.page.setViewportSize({ width, height: 800 });
      for (const path of ["/pricing", "/communities", "/perks", "/me/activity", "/programs"]) {
        await m.page.goto(path);
        const sizes = await m.page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
        expect(sizes.s, `${lang} ${width} ${path}`).toBeLessThanOrEqual(sizes.c);
      }
    }
    await m.ctx.close();
  }
});
