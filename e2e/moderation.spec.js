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
  await member.page.getByRole("button", { name: /join community/i }).first().click();
  await expect(member.page.getByRole("button", { name: /leave community/i })).toBeVisible();

  const mod = await person(browser, "Moderator", "moderator");
  await mod.page.goto("/admin?tab=moderation");
  await expect(mod.page.getByRole("tab", { name: "Moderation", exact: true })).toHaveAttribute("aria-selected", "true");
  await mod.page.getByLabel("Username").fill("@" + member.username);
  await mod.page.locator(".admin-moderation select[name=community]").selectOption("launchpad");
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
  // A refusal looks like an error (alert), not like a saved change.
  const refusal = mod.page.locator(".toast.toast-error");
  await expect(refusal).toContainText(/your rank or higher/);
  await expect(refusal).toHaveAttribute("role", "alert");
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
  // The bare error code is never shown, and the notice stays until closed.
  await expect(member.page.getByText("muted", { exact: true })).toHaveCount(0);
  await expect(member.page.locator(".toast")).toHaveCount(1);
  if (process.env.E2E_DIR) await member.page.screenshot({ path: `${process.env.E2E_DIR}/moderation-notice.png` });
  await member.page.waitForTimeout(6500);
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);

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
  await expect(ap).toContainText("You took this action, so another moderator decides.");
  await expect(ap.getByRole("button", { name: "Accept and lift" })).toHaveCount(0);
  await expect(mod.page.locator("#mod-appeals-title .unread-badge")).toHaveText("1");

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
  await m.page.goto("/settings/privacy");
  await expect(m.page.getByRole("heading", { name: "Blocked members" })).toBeVisible();
  await expect(m.page.locator("#moderation")).toHaveCount(0);
  await m.page.goto("/admin?tab=moderation");
  await expect(m.page.getByText("You do not have access")).toBeVisible();
  await m.ctx.close();
});

test("Arabic: the notice reads in Arabic with an Arabic date; a 403 that is not a mute or ban shows no notice", async ({ browser }) => {
  test.setTimeout(90_000);
  const member = await person(browser, "Arabic");
  await member.page.goto("/communities/launchpad");
  await member.page.getByRole("button", { name: /join community/i }).first().click();
  await expect(member.page.getByRole("button", { name: /leave community/i })).toBeVisible();
  // Any other refusal (here: reporting an admin-only route) must not open the notice.
  await member.page.goto("/admin");
  await expect(member.page.getByText("You do not have access")).toBeVisible();
  await expect(member.page.locator(".toast-restricted")).toHaveCount(0);

  const mod = await person(browser, "ArModerator", "moderator");
  await mod.page.goto("/admin?tab=moderation");
  await mod.page.getByLabel("Username").fill(member.username);
  await mod.page.locator(".admin-moderation select[name=community]").selectOption("launchpad");
  await mod.page.getByLabel("Reason (the member sees it)").fill("روابط متكررة في كل المحادثات");
  await mod.page.getByRole("button", { name: "Save and tell the member" }).click();
  await expect(mod.page.getByText("Saved. The member was told the reason.")).toBeVisible();

  await member.page.evaluate(() => localStorage.setItem("usam-lang", "ar"));
  await member.ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await member.page.goto("/feed");
  await member.page.getByRole("button", { name: "LaunchPad", exact: true }).click();
  await member.page.locator("form.compose textarea").fill("منشور تجريبي");
  await member.page.locator("form.compose").evaluate((f) => f.requestSubmit());
  const notice = member.page.locator(".toast-restricted");
  await expect(notice).toContainText("حسابك مكتوم مؤقتًا");
  await expect(notice).toContainText("روابط متكررة في كل المحادثات");
  // Arabic date digits and the inline-end edge on the right in RTL.
  await expect(notice.locator("strong bdi")).toHaveText(/[\u0660-\u0669]/);
  await expect(notice.getByRole("link", { name: "اعرض التفاصيل أو اعترض" })).toBeVisible();
  if (process.env.E2E_DIR) await member.page.screenshot({ path: `${process.env.E2E_DIR}/moderation-notice-ar.png` });
  for (const p of [member, mod]) await p.ctx.close();
});

test("COM-ADM-07c: a rate limit answer (429) shows plain words in English and Arabic", async ({ browser }) => {
  const mod = await person(browser, "Busy", "moderator");
  // The e2e server runs with limits off, so the browser gets the 429 here.
  await mod.page.route("**/api/v1/admin/moderation", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "too_many_requests" }) })
      : route.fallback(),
  );
  const submit = async (button) => {
    await mod.page.getByLabel(/^(Username|اسم المستخدم)$/).fill("anyone");
    await mod.page.getByLabel(/^(Reason \(the member sees it\)|السبب \(يراه العضو\))$/).fill(REASON);
    await mod.page.getByRole("button", { name: button }).click();
  };
  await mod.page.goto("/admin?tab=moderation");
  await submit("Save and tell the member");
  const toast = mod.page.locator(".toast.toast-error");
  await expect(toast).toHaveAttribute("role", "alert");
  await expect(toast).toHaveText(/Too many requests in a short time\. Wait a little, then try again\./);
  await expect(toast).not.toContainText("too_many_requests");

  await mod.ctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await mod.page.goto("/admin?tab=moderation");
  await expect(mod.page.locator("html")).toHaveAttribute("lang", "ar");
  await submit("احفظ وأبلغ العضو");
  await expect(mod.page.locator(".toast.toast-error")).toHaveText(/طلبات كثيرة في وقت قصير/);
  await mod.ctx.close();
});
