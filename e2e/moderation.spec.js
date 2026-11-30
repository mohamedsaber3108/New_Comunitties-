// COM-ADM-07 (matrix ADM-06 UI): a moderator mutes a member from Admin >
// Moderation; the member sees why when posting is refused, appeals from
// Settings; a second moderator accepts the appeal and the member can post.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, dbAll } from "./helpers.js";

async function person(browser, name, role) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "en");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail(name.toLowerCase());
  await signUp(page, { name, email });
  await verifyEmail(email);
  if (role) await makeAdmin(email, role);
  const [u] = await dbAll("SELECT username FROM Users WHERE email = ?", [email]);
  return { ctx, page, email, username: u.username };
}
const REASON = "Posted the same link in every thread";

test("mute from Admin > Moderation, member sees why, appeals, another moderator lifts", async ({ browser }) => {
  test.setTimeout(120_000);
  const member = await person(browser, "Mona");
  await member.page.goto("/communities/launchpad");
  await member.page.getByRole("button", { name: /join community/i }).click();
  await expect(member.page.getByRole("button", { name: /leave community/i })).toBeVisible();

  const mod = await person(browser, "Moderator", "moderator");
  await mod.page.goto("/admin?tab=moderation");
  await expect(mod.page.getByRole("button", { name: "Moderation", exact: true })).toHaveAttribute("aria-current", "page");
  await mod.page.getByLabel("Username").fill("@" + member.username);
  await mod.page.getByLabel("Days (blank for the default)").fill("3");
  await mod.page.getByLabel("Reason (the member sees it)").fill(REASON);
  await mod.page.getByRole("button", { name: "Save and tell the member" }).click();
  await expect(mod.page.getByText("Saved. The member was told the reason.")).toBeVisible();
  const row = mod.page.locator(".moderation-row", { hasText: "@" + member.username });
  await expect(row).toContainText("Muted in LaunchPad");
  await expect(row).toContainText(REASON);
  // A moderator cannot act on another moderator: plain words, not a code.
  const other = await person(browser, "Second", "moderator");
  await mod.page.getByLabel("Username").fill(other.username);
  await mod.page.getByLabel("Reason (the member sees it)").fill(REASON);
  await mod.page.getByRole("button", { name: "Save and tell the member" }).click();
  await expect(mod.page.getByText(/your rank or higher/)).toBeVisible();
  if (process.env.E2E_DIR) await mod.page.screenshot({ path: `${process.env.E2E_DIR}/moderation-admin.png`, fullPage: true });

  // The member tries to post: the notice says what, until when and why.
  await member.page.goto("/feed");
  await member.page.getByRole("button", { name: "LaunchPad", exact: true }).click();
  await member.page.locator("form.compose textarea").fill("Buy my course now");
  await member.page.getByRole("button", { name: /publish/i }).first().click();
  const notice = member.page.locator(".toast-restricted");
  await expect(notice).toHaveAttribute("role", "alert");
  await expect(notice).toContainText("Your account is muted until");
  await expect(notice).toContainText(REASON);
  await expect(notice.getByRole("link", { name: "See details or appeal" })).toHaveAttribute("href", "/settings?tab=moderation");
  if (process.env.E2E_DIR) await member.page.screenshot({ path: `${process.env.E2E_DIR}/moderation-notice.png` });

  // Appeal from Settings.
  await member.page.goto("/settings?tab=moderation");
  const mine = member.page.locator("#moderation");
  await expect(mine.getByRole("heading", { name: "Mutes and bans" })).toBeFocused();
  await expect(mine).toContainText("Muted in LaunchPad");
  await expect(mine).toContainText(REASON);
  await mine.getByRole("button", { name: "Appeal" }).click();
  const send = mine.getByRole("button", { name: "Send appeal" });
  await expect(send).toBeDisabled();
  await mine.getByLabel("Why should this be lifted?").fill("I shared it once to help, I will not repeat it.");
  await send.click();
  await expect(mine).toContainText("Appeal under review");
  await expect(mine.getByRole("button", { name: "Appeal" })).toHaveCount(0);

  // The moderator who acted cannot decide; the second moderator can.
  await mod.page.goto("/admin?tab=moderation");
  const ap = mod.page.locator(".moderation-row", { hasText: "I shared it once" });
  await ap.getByRole("button", { name: "Accept and lift" }).click();
  await mod.page.locator(".perk-apply-panel textarea").fill("Fair enough, first time");
  await mod.page.locator(".perk-apply-panel").getByRole("button", { name: "Accept and lift" }).click();
  await expect(mod.page.getByText("The person who acted cannot decide its appeal.")).toBeVisible();

  await other.page.goto("/admin?tab=moderation");
  const ap2 = other.page.locator(".moderation-row", { hasText: "I shared it once" });
  await ap2.getByRole("button", { name: "Accept and lift" }).click();
  await other.page.locator(".perk-apply-panel textarea").fill("Fair enough, first time");
  await other.page.locator(".perk-apply-panel").getByRole("button", { name: "Accept and lift" }).click();
  await expect(other.page.getByText("Decision saved. The member was told.")).toBeVisible();
  await expect(other.page.locator(".moderation-row", { hasText: "I shared it once" })).toHaveCount(0);

  // The member can post again and sees the appeal result.
  await member.page.goto("/settings?tab=moderation");
  await expect(member.page.locator("#moderation")).toContainText("Appeal accepted");
  await member.page.goto("/feed");
  await member.page.getByRole("button", { name: "LaunchPad", exact: true }).click();
  await member.page.locator("form.compose textarea").fill("Thanks, back to normal posts");
  await member.page.getByRole("button", { name: /publish/i }).first().click();
  await expect(member.page.locator(".toast.toast-success")).toContainText("Your post is published");
  for (const p of [member, mod, other]) await p.ctx.close();
});

test("Settings hides the section when a member has no mute or ban; a plain member cannot open Admin > Moderation", async ({ browser }) => {
  const m = await person(browser, "Plain");
  await m.page.goto("/settings");
  await expect(m.page.getByRole("heading", { name: "Blocked members" })).toBeVisible();
  await expect(m.page.locator("#moderation")).toHaveCount(0);
  await m.page.goto("/admin?tab=moderation");
  await expect(m.page.getByText("You do not have access")).toBeVisible();
  await m.ctx.close();
});
