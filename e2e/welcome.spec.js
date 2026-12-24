// /welcome onboarding wizard (spec section 6 item 2): four steps, skippable,
// progress kept on the server, finishing stored server side, tour held back.
/* global window, document */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, dbRun, dbAll } from "./helpers.js";

async function member(browser, { lang = "en", name = "Wizard Member", keepTour = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
  const page = await ctx.newPage();
  const email = uniqueEmail("wiz");
  await signUp(page, { name, email, keepTour });
  await verifyEmail(email);
  return { ctx, page, email };
}
const status = (page) => page.request.get("/api/v1/me/onboarding").then((r) => r.json());

test("four steps: pathway, profile, communities, people; finish is stored and the tour comes after", async ({ browser }) => {
  // Three members who opted in to the directory, to be followed in step 4. Members left opted in
  // by earlier specs would be suggested too.
  await dbRun("UPDATE Users SET discoverable = 0 WHERE discoverable = 1");
  for (let i = 1; i <= 3; i++) {
    const other = await member(browser, { name: `Suggest Person ${i}` });
    await dbRun("UPDATE Users SET discoverable = 1 WHERE email = ?", [other.email]);
    await other.ctx.close();
  }
  const { ctx, page, email } = await member(browser);
  await page.goto("/welcome");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome to USAM Communities");
  // No tour over the wizard.
  await expect(page.getByTestId("tour")).toHaveCount(0);

  // Step 1: pathway.
  await expect(page.getByTestId("welcome-step-title")).toHaveText("Step 1 of 4: Choose your pathway");
  await page.getByRole("radio", { name: /FreelanceSpace/ }).check();
  await page.getByRole("button", { name: "Next" }).click();

  // Step 2: profile (name, headline, language, optional photo).
  await expect(page.getByTestId("welcome-step-title")).toBeFocused();
  await expect(page.getByTestId("welcome-step-title")).toHaveText("Step 2 of 4: Complete your profile");
  await page.getByLabel("Headline").fill("Product designer in Cairo");
  await page.getByRole("button", { name: "Next" }).click();
  await expect.poll(async () => (await dbAll("SELECT headline, persona FROM Users WHERE email = ?", [email]))[0]).toEqual({ headline: "Product designer in Cairo", persona: "freelancespace" });

  // Step 3: join a community.
  await expect(page.getByTestId("welcome-step-title")).toHaveText("Step 3 of 4: Join communities");
  const list = page.getByTestId("welcome-communities");
  await expect(list.locator("li").first()).toBeVisible();
  await list.getByRole("button", { name: /^Join FreelanceSpace$/ }).click();
  await expect(list.getByText("Joined")).toHaveCount(1);
  await page.getByRole("button", { name: "Next" }).click();

  // Step 4: follow 3 people.
  await expect(page.getByTestId("welcome-step-title")).toHaveText("Step 4 of 4: Follow 3 people");
  const people = page.getByTestId("welcome-people");
  await expect(people.locator("li")).toHaveCount(3);
  await expect(page.getByTestId("follow-count")).toHaveText("Followed 0 of 3");
  for (const n of [1, 2, 3]) await people.getByRole("button", { name: `Follow Suggest Person ${n}` }).click();
  await expect(page.getByTestId("follow-count")).toHaveText("Followed 3 of 3");
  await page.getByRole("button", { name: "Finish" }).click();
  await page.waitForURL("**/home");
  expect((await status(page)).status).toBe("done");
  // The first-run tour comes after the wizard, once.
  await expect(page.getByTestId("tour")).toBeVisible();
  await page.keyboard.press("Escape");
  // The wizard does not reopen; the finished state shows instead.
  await page.goto("/welcome");
  await expect(page.getByText("You have already finished setup")).toBeVisible();
  await expect(page.getByTestId("welcome-wizard")).toHaveCount(0);
  await ctx.close();
});

test("progress is remembered: reload and come back later at the same step", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/welcome");
  await page.getByRole("radio", { name: /HR Connect/ }).check();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByTestId("welcome-step-title")).toHaveText("Step 3 of 4: Join communities");
  await page.reload();
  await expect(page.getByTestId("welcome-step-title")).toHaveText("Step 3 of 4: Join communities");
  expect(await status(page)).toMatchObject({ status: "in_progress", step: 2, pathway: "hrconnect" });
  // Back works and never loses what was saved.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByTestId("welcome-step-title")).toHaveText("Step 2 of 4: Complete your profile");
  await ctx.close();
});

test("skip is available on every step, is stored, and shows the tour next", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.waitForURL("**/home");
  expect((await status(page)).status).toBe("skipped");
  await expect(page.getByTestId("tour")).toBeVisible();
  await ctx.close();
});

test("a community with rules asks for the acceptance before joining", async ({ browser }) => {
  await dbRun("UPDATE Communities SET rulesEn = ?, rulesAr = ? WHERE slug = ?", ["Be kind to everyone.", "كن لطيفًا مع الجميع.", "studentzone"]);
  const { ctx, page, email } = await member(browser);
  await page.goto("/welcome");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  const list = page.getByTestId("welcome-communities");
  await list.getByRole("button", { name: "Join StudentZone" }).click();
  const confirm = list.getByRole("button", { name: "Join", exact: true });
  await expect(confirm).toBeDisabled();
  await list.getByLabel("I accept the rules of this community").check();
  await confirm.click();
  await expect(list.getByText("Joined")).toHaveCount(1);
  const rows = await dbAll("SELECT a.rulesHash FROM CommunityRuleAcceptances a JOIN Users u ON u.id = a.UserId WHERE u.email = ?", [email]);
  expect(rows).toHaveLength(1);
  await dbRun("UPDATE Communities SET rulesEn = NULL, rulesAr = NULL WHERE slug = ?", ["studentzone"]);
  await ctx.close();
});

test("a new member is sent to /welcome from /home, and the tour waits (the server says pending)", async ({ browser }) => {
  const { ctx, page } = await member(browser);
  // The server runs with the redirect off for the other specs: answer /me as the live server does.
  await page.route("**/api/v1/me", async (route) => {
    try {
      const r = await route.fetch();
      const json = await r.json();
      await route.fulfill({ response: r, json: { ...json, onboarding: { status: "pending", step: 0, pathway: null, pending: true } } });
    } catch {
      // A /me request still in flight when the test ends: the page is already closed.
    }
  });
  await page.goto("/home");
  await page.waitForURL("**/welcome");
  await expect(page.getByTestId("welcome-wizard")).toBeVisible();
  await expect(page.getByTestId("tour")).toHaveCount(0);
  // A link the member followed is not hijacked: only /home is redirected.
  await page.goto("/events");
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByTestId("tour")).toHaveCount(0);
  await ctx.close();
});

test("Arabic: the wizard is right to left and uses Arabic text", async ({ browser }) => {
  const { ctx, page } = await member(browser, { lang: "ar", name: "عضو الإعداد" });
  await page.goto("/welcome");
  await expect(page.getByTestId("welcome-step-title")).toHaveText("الخطوة 1 من 4: اختر مسارك");
  expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page.getByTestId("welcome-step-title")).toHaveText("الخطوة 2 من 4: أكمل ملفك");
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await ctx.close();
});
