// COM-ADM-11 (matrix ADM-14): an admin edits a program title in Arabic, saves
// a draft, previews it (not public), publishes it, sees it on the public page,
// then rolls back. The text is put back at the end so later specs see the
// original content.
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, verifyEmail, makeAdmin } from "./helpers.js";

const SAVE = /Save draft|حفظ المسودة/;
const PUBLISH = /^(Publish|نشر)$/;
const TITLE = "#hub-programs-0-titleAr";

test("admin edits a program title: draft, preview, publish, roll back", async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    localStorage.setItem("usam-lang", "ar");
    sessionStorage.setItem("usam-intro-seen", "1");
  });
  const page = await ctx.newPage();
  const email = uniqueEmail("hubcontent");
  await signUp(page, { name: "Hub Editor", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  const visitor = await (await browser.newContext()).newPage();
  await visitor.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  try {
    await page.goto("/admin?tab=hubcontent");
    await expect(page.locator(TITLE)).toBeVisible();
    const original = await page.locator(TITLE).inputValue();
    const a = `${original} أ`;
    const b = `${original} ب`;
    const edit = async (title) => {
      await page.locator(TITLE).fill(title);
      await page.getByRole("button", { name: SAVE }).click();
      await expect(page.getByRole("button", { name: PUBLISH })).toBeEnabled();
    };

    // Draft: saved, previewed, and not public.
    await edit(a);
    await visitor.goto("/programs");
    await expect(visitor.getByRole("heading", { name: original, exact: true })).toBeVisible();
    await expect(visitor.getByRole("heading", { name: a, exact: true })).toHaveCount(0);
    const [preview] = await Promise.all([ctx.waitForEvent("page"), page.locator('a[href="/admin/content-preview/programs"]').click()]);
    await expect(preview.getByRole("heading", { name: a, exact: true })).toBeVisible();
    await expect(preview.locator(".preview-banner")).toBeVisible();
    await preview.close();

    // Publish: the public page shows it.
    await page.getByRole("button", { name: PUBLISH }).click();
    await visitor.goto("/programs");
    await expect(visitor.getByRole("heading", { name: a, exact: true })).toBeVisible();

    // A second version, then roll back to the first.
    await edit(b);
    await page.getByRole("button", { name: PUBLISH }).click();
    await visitor.goto("/programs");
    await expect(visitor.getByRole("heading", { name: b, exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Roll back to version|استرجاع النسخة/ }).first().click();
    await visitor.goto("/programs");
    await expect(visitor.getByRole("heading", { name: a, exact: true })).toBeVisible();

    // Put the original text back.
    await page.locator(TITLE).waitFor();
    await expect(page.locator(TITLE)).toHaveValue(a);
    await edit(original);
    await page.getByRole("button", { name: PUBLISH }).click();
    await visitor.goto("/programs");
    await expect(visitor.getByRole("heading", { name: original, exact: true })).toBeVisible();
  } finally {
    await ctx.close();
    await visitor.context().close();
  }
});
