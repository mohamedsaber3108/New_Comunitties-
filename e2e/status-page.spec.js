// /status (public) and /500 (spec section 6 item 5), and the admin incident form.
/* global window, document, PopStateEvent */ // only inside evaluate() callbacks
import { test, expect } from "@playwright/test";
import { uniqueEmail, signUp, makeAdmin, verifyEmail } from "./helpers.js";

const setLang = (ctx, lang) =>
  ctx.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);

test("a visitor sees the current status and no incidents; the page leaks no internals", async ({ browser }) => {
  const ctx = await browser.newContext();
  await setLang(ctx, "en");
  const page = await ctx.newPage();
  await page.goto("/status");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Is the platform working right now?");
  await expect(page.getByTestId("status-banner")).toContainText("All systems operational");
  await expect(page.getByText("No incidents recorded")).toBeVisible();
  const components = page.locator(".status-components li");
  await expect(components).toHaveCount(2);
  await expect(page.locator(".site-header")).toBeVisible();
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/sqlite|postgres|localhost|127\.0\.0\.1|stack|version|sha|node/i);
  const api = await (await page.request.get("/api/v1/status")).json();
  expect(JSON.stringify(api)).not.toMatch(/sqlite|postgres|localhost|gitSha|startedAt|uptime/i);
  await ctx.close();
});

test("an admin posts an incident from Security & ops, the public page shows it, resolving clears the status", async ({ browser }) => {
  const actx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await setLang(actx, "en");
  const admin = await actx.newPage();
  const email = uniqueEmail("stadm");
  await signUp(admin, { name: "Status Admin", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  await admin.goto("/admin/ops/incidents");
  await expect(admin.getByRole("heading", { level: 1, name: "Status incidents" })).toBeVisible();
  await admin.getByLabel("Title (Arabic)").fill("بطء في تحميل الصفحات");
  await admin.getByLabel("Title (English)").fill("Slow page loads");
  await admin.getByLabel("Details (English)").fill("We are looking into slow pages.");
  await admin.getByLabel("Impact").selectOption("major");
  await admin.getByRole("button", { name: "Post incident" }).click();
  await expect(admin.getByText("The incident is posted on the status page.")).toBeVisible();
  await expect(admin.getByTestId("incident-list")).toContainText("Slow page loads");

  const vctx = await browser.newContext();
  await setLang(vctx, "en");
  const visitor = await vctx.newPage();
  await visitor.goto("/status");
  await expect(visitor.getByTestId("status-banner")).toContainText("Some services are degraded");
  await expect(visitor.getByTestId("status-incident").first()).toContainText("Slow page loads");
  await expect(visitor.getByTestId("status-incident").first()).toContainText("We are looking into slow pages.");
  await expect(visitor.getByRole("heading", { name: "Ongoing incidents" })).toBeVisible();

  // Arabic text for the Arabic reader.
  await vctx.addInitScript(() => localStorage.setItem("usam-lang", "ar"));
  await visitor.reload();
  await expect(visitor.getByTestId("status-incident").first()).toContainText("بطء في تحميل الصفحات");

  await admin.getByRole("combobox", { name: /Incident status: Slow page loads/ }).selectOption("resolved");
  await expect(admin.getByText("The incident was updated.")).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByTestId("status-banner")).toBeVisible();
  await expect(visitor.getByRole("heading", { name: /Ongoing|حوادث جارية/ })).toHaveCount(0);
  await expect(visitor.getByTestId("status-incident")).toHaveCount(1);
  await vctx.close();
  await actx.close();
});

test("a member cannot open the incident admin page; the API refuses a member write", async ({ browser }) => {
  const ctx = await browser.newContext();
  await setLang(ctx, "en");
  const page = await ctx.newPage();
  await signUp(page, { name: "Plain", email: uniqueEmail("stmem") });
  await page.goto("/admin/ops/incidents");
  await expect(page.getByText("You do not have access")).toBeVisible();
  const r = await page.request.post("/api/v1/admin/incidents", { data: { titleAr: "عنوان طويل", titleEn: "A title" } });
  expect(r.status()).toBe(403);
  await ctx.close();
});

test("status page shows an error state with Retry when the API fails", async ({ browser }) => {
  const ctx = await browser.newContext();
  await setLang(ctx, "en");
  const page = await ctx.newPage();
  let fail = true;
  await page.route("**/api/v1/status", (route) => (fail ? route.fulfill({ status: 500, json: { error: "internal_error" } }) : route.continue()));
  await page.goto("/status");
  await expect(page.getByRole("button", { name: /Retry|Try again/i })).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: /Retry|Try again/i }).click();
  await expect(page.getByTestId("status-banner")).toBeVisible();
  await ctx.close();
});

test("/500 shows a friendly page with a request id and links home (English and Arabic)", async ({ browser }) => {
  for (const [lang, h1, home] of [["en", "Something went wrong on our side.", "Home"], ["ar", "حدث خطأ من جانبنا.", "الرئيسية"]]) {
    const ctx = await browser.newContext();
    await setLang(ctx, lang);
    const page = await ctx.newPage();
    await page.goto("/500?rid=req-abc12345");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    await expect(page.getByTestId("request-id")).toHaveText("req-abc12345");
    await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(1);
    await page.locator("main").getByRole("link", { name: home }).click();
    await expect(page).toHaveURL(/\/$/);
    // A bad id in the address is ignored, never printed.
    await page.goto("/500?rid=%3Cb%3Ebad%3C/b%3E");
    await expect(page.getByTestId("request-id")).toHaveText(/^c-[0-9a-f]{8}$/);
    await ctx.close();
  }
});

test("the id of a failed server answer is the one the /500 page shows", async ({ browser }) => {
  const ctx = await browser.newContext();
  await setLang(ctx, "en");
  const page = await ctx.newPage();
  await page.route("**/api/v1/plans", (route) => route.fulfill({ status: 500, headers: { "x-request-id": "req-from-server-77" }, json: { error: "internal_error" } }));
  await page.goto("/pricing");
  await expect(page.getByRole("button", { name: /Retry|Try again/i })).toBeVisible();
  // Move to /500 inside the app (no reload), so the remembered id is still there.
  await page.evaluate(() => {
    window.history.pushState({}, "", "/500");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.getByTestId("request-id")).toHaveText("req-from-server-77");
  await ctx.close();
});

test("a page that throws while rendering shows the real error screen inside the layout", async ({ browser }) => {
  const ctx = await browser.newContext();
  await setLang(ctx, "en");
  const page = await ctx.newPage();
  // A plan list of the wrong shape makes the pricing page throw while it renders.
  await page.route("**/api/v1/plans", (route) => route.fulfill({ status: 200, json: { items: 5, currency: 7 } }));
  await page.goto("/pricing");
  const screen = page.getByTestId("server-error");
  await expect(screen).toBeVisible();
  await expect(screen.getByRole("heading", { level: 1 })).toHaveText("Something went wrong on our side.");
  await expect(page.getByTestId("request-id")).toHaveText(/^c-[0-9a-f]{8}$/);
  await expect(page.locator("header.site-header")).toBeVisible();
  await expect(screen.getByRole("link", { name: "Home" })).toBeVisible();
  await ctx.close();
});
