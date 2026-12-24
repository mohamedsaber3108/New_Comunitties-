// Community detail tabs (spec section 6 item 3): Posts / Members / Events /
// About / Rules, tab kept in the URL, rules acceptance on join.
/* global window, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, dbRun, dbAll } from "./helpers.js";

async function member(browser, { lang = "en", name = "Tab Member", discoverable = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
  const page = await ctx.newPage();
  const email = uniqueEmail("ctab");
  await signUp(page, { name, email });
  await verifyEmail(email);
  if (discoverable) await dbRun("UPDATE Users SET discoverable = 1 WHERE email = ?", [email]);
  return { ctx, page, email };
}

test("tabs are addressable, keyboard operable, and Back goes to the communities list", async ({ browser }) => {
  const m = await member(browser);
  await m.page.goto("/communities/launchpad");
  const tabs = m.page.getByRole("tablist", { name: "Community sections" });
  await expect(tabs.getByRole("tab")).toHaveText(["Posts", "Members", "Events", "About", "Rules"]);
  await expect(tabs.getByRole("tab", { name: "Posts" })).toHaveAttribute("aria-selected", "true");
  await expect(m.page.getByRole("link", { name: "Back to Communities" })).toBeVisible();
  await expect(m.page.getByRole("navigation", { name: "Breadcrumb" }).locator("[aria-current=page]")).toHaveText("LaunchPad");
  for (const [name, key] of [["Members", "members"], ["Events", "events"], ["About", "about"], ["Rules", "rules"]]) {
    await tabs.getByRole("tab", { name }).click();
    await expect(m.page).toHaveURL(new RegExp(`\\?tab=${key}$`));
    await expect(tabs.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
  }
  // Deep link and the browser's own Back between tabs.
  await m.page.goto("/communities/launchpad?tab=about");
  await expect(m.page.getByTestId("community-about")).toBeVisible();
  await tabs.getByRole("tab", { name: "Rules" }).click();
  await m.page.goBack();
  await expect(m.page.getByTestId("community-about")).toBeVisible();
  // Keyboard: arrows move focus, Enter opens.
  await tabs.getByRole("tab", { name: "About" }).focus();
  await m.page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "Rules" })).toBeFocused();
  await m.page.keyboard.press("Enter");
  await expect(tabs.getByRole("tab", { name: "Rules" })).toHaveAttribute("aria-selected", "true");
  // An unknown tab falls back to Posts.
  await m.page.goto("/communities/launchpad?tab=nonsense");
  await expect(tabs.getByRole("tab", { name: "Posts" })).toHaveAttribute("aria-selected", "true");
  await m.ctx.close();
});

test("the posts load only on the Posts tab", async ({ browser }) => {
  const m = await member(browser);
  const posts = [];
  m.page.on("request", (r) => {
    if (/\/api\/v1\/posts\?community=launchpad/.test(r.url())) posts.push(r.url());
  });
  await m.page.goto("/communities/launchpad?tab=about");
  await expect(m.page.getByTestId("community-about")).toBeVisible();
  await m.page.waitForTimeout(500);
  expect(posts).toHaveLength(0);
  await m.page.getByRole("tab", { name: "Posts" }).click();
  await expect.poll(() => posts.length).toBe(1);
  await m.ctx.close();
});

test("members tab: paginated list of members who opted in, with a Load more button", async ({ browser }) => {
  const viewer = await member(browser, { name: "Tab Viewer" });
  // 26 visible members so the first page of 24 has a second page.
  const [{ id }] = await dbAll("SELECT id FROM Communities WHERE slug = 'launchpad'");
  const stamp = Date.now();
  for (let i = 0; i < 26; i++) {
    const uid = `00000000-0000-4000-8000-${String(stamp + i).slice(-12).padStart(12, "0")}`;
    await dbRun(
      "INSERT INTO Users (id, name, username, email, passwordHash, role, persona, language, discoverable, emailVerified, status, isDeleted, skills, bio, location, avatarUrl, createdAt, updatedAt) VALUES (?, ?, ?, ?, '!x', 'member', 'launchpad', 'en', 1, 1, 'active', 0, '[]', '', '', '', strftime('%Y-%m-%d %H:%M:%f +00:00', 'now', '-' || ? || ' seconds'), datetime('now'))",
      [uid, `Roster ${String(i).padStart(2, "0")}`, `roster-${stamp}-${i}`, `roster-${stamp}-${i}@example.test`, i + 1],
    );
    await dbRun("INSERT INTO Memberships (id, UserId, CommunityId, createdAt, updatedAt) VALUES (?, ?, ?, datetime('now'), datetime('now'))", [`10000000-0000-4000-8000-${String(stamp + i).slice(-12).padStart(12, "0")}`, uid, id]);
  }
  await viewer.page.goto("/communities/launchpad?tab=members");
  const list = viewer.page.getByTestId("community-members");
  await expect(list.locator("li")).toHaveCount(24);
  await viewer.page.getByRole("button", { name: "Load more" }).click();
  await expect(list.locator("li").nth(25)).toBeVisible();
  await expect(viewer.page.getByRole("button", { name: "Load more" })).toHaveCount(0);
  // A member links to the profile page.
  await expect(list.locator("a").first()).toHaveAttribute("href", /^\/members\//);
  // Nobody who did not opt in is listed (the viewer did not).
  await expect(list.getByText("Tab Viewer")).toHaveCount(0);
  await viewer.ctx.close();
});

test("events tab lists the community's events; About and Rules show the admin-edited text", async ({ browser }) => {
  await dbRun("UPDATE Communities SET descriptionEn = ?, rulesEn = ?, rulesAr = ? WHERE slug = 'hrconnect'", ["Edited by the admins: hiring talks.", "Rule one: be kind.\nRule two: no spam.", "القاعدة الأولى: كن لطيفًا."]);
  const [{ id }] = await dbAll("SELECT id FROM Communities WHERE slug = 'hrconnect'");
  await dbRun(
    "INSERT INTO Events (id, title, description, startsAt, timezone, venue, capacity, status, priceType, priceEgp, CommunityId, createdAt, updatedAt) VALUES ('20000000-0000-4000-8000-000000000001', 'HR Hiring Night', 'x', datetime('now', '+3 day'), 'Africa/Cairo', 'Cairo Hub', 40, 'published', 'free', 0, ?, datetime('now'), datetime('now'))",
    [id],
  );
  // Events that earlier specs left in LaunchPad would hide its empty state.
  await dbRun("UPDATE Events SET status = 'cancelled' WHERE CommunityId = (SELECT id FROM Communities WHERE slug = 'launchpad')");
  const m = await member(browser);
  await m.page.goto("/communities/hrconnect?tab=events");
  const ev = m.page.getByTestId("community-events");
  await expect(ev.getByText("HR Hiring Night")).toBeVisible();
  await ev.getByRole("link", { name: /HR Hiring Night/ }).click();
  await expect(m.page).toHaveURL(/\/events\/20000000-/);
  await m.page.goto("/communities/launchpad?tab=events");
  await expect(m.page.getByText("No upcoming events")).toBeVisible();
  await m.page.goto("/communities/hrconnect?tab=about");
  await expect(m.page.getByTestId("community-about")).toContainText("Edited by the admins: hiring talks.");
  await m.page.goto("/communities/hrconnect?tab=rules");
  await expect(m.page.getByTestId("community-rules")).toContainText("Rule one: be kind.");
  await expect(m.page.getByTestId("community-rules")).toContainText("Rule two: no spam.");
  await m.page.goto("/communities/launchpad?tab=rules");
  await expect(m.page.getByText("No rules set yet")).toBeVisible();
  await m.ctx.close();
  const ar = await member(browser, { lang: "ar", name: "عضو التبويبات" });
  await ar.page.goto("/communities/hrconnect?tab=rules");
  await expect(ar.page.getByTestId("community-rules")).toContainText("القاعدة الأولى: كن لطيفًا.");
  expect(await ar.page.evaluate(() => document.documentElement.dir)).toBe("rtl");
  await ar.ctx.close();
  await dbRun("UPDATE Communities SET descriptionEn = NULL, rulesEn = NULL, rulesAr = NULL WHERE slug = 'hrconnect'");
});

test("joining a community with rules shows the rules and needs 'I accept the rules'", async ({ browser }) => {
  await dbRun("UPDATE Communities SET rulesEn = ?, rulesAr = ? WHERE slug = 'freelancespace'", ["Respect every freelancer.", "احترم كل مستقل."]);
  const m = await member(browser);
  await m.page.goto("/communities/freelancespace");
  await m.page.locator(".community-banner .join-button").click();
  const dialog = m.page.getByRole("dialog", { name: /Rules of/ });
  await expect(dialog).toContainText("Respect every freelancer.");
  const join = dialog.getByRole("button", { name: "Join", exact: true });
  await expect(join).toBeDisabled();
  await dialog.getByLabel("I accept the rules").check();
  await join.click();
  await expect(m.page.locator(".community-banner .join-button")).toContainText("Leave");
  expect(await dbAll("SELECT a.id FROM CommunityRuleAcceptances a JOIN Users u ON u.id = a.UserId WHERE u.email = ?", [m.email])).toHaveLength(1);
  // Leaving and joining again with the same rules needs no second acceptance.
  await m.page.locator(".community-banner .join-button").click();
  await expect(m.page.locator(".community-banner .join-button")).toContainText("Join");
  await m.page.locator(".community-banner .join-button").click();
  await expect(m.page.locator(".community-banner .join-button")).toContainText("Leave");
  await expect(m.page.getByRole("dialog")).toHaveCount(0);
  // Esc closes the dialog without joining.
  await dbRun("UPDATE Communities SET rulesEn = 'Changed rules.' WHERE slug = 'freelancespace'");
  await m.page.locator(".community-banner .join-button").click();
  await m.page.locator(".community-banner .join-button").click();
  await expect(m.page.getByRole("dialog")).toContainText("Changed rules.");
  await m.page.keyboard.press("Escape");
  await expect(m.page.getByRole("dialog")).toHaveCount(0);
  await expect(m.page.locator(".community-banner .join-button")).toContainText("Join");
  await dbRun("UPDATE Communities SET rulesEn = NULL, rulesAr = NULL WHERE slug = 'freelancespace'");
  await m.ctx.close();
});

test("an admin-created community (no persona card) opens, with its own name and text", async ({ browser }) => {
  await dbRun(
    "INSERT INTO Communities (id, slug, nameAr, nameEn, descriptionAr, descriptionEn, isOfficial, visibility, createdAt, updatedAt) VALUES ('30000000-0000-4000-8000-000000000001', 'ai-builders', 'بُناة الذكاء', 'AI Builders', 'نص', 'People who build with AI.', 0, 'public', datetime('now'), datetime('now'))",
  );
  const m = await member(browser);
  await m.page.goto("/communities/ai-builders?tab=about");
  await expect(m.page.getByRole("heading", { level: 1 })).toHaveText("AI Builders");
  await expect(m.page.getByTestId("community-about")).toContainText("People who build with AI.");
  await m.page.goto("/communities/no-such-community");
  await expect(m.page.getByText("This page isn’t here.")).toBeVisible();
  await m.ctx.close();
});
