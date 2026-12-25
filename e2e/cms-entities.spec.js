/* global document, window */ // used only inside page.evaluate() callbacks
// CMS entities and public detail pages (spec section 7 item 10, section 6 item 1):
// 1. an admin creates a program in the form (with an image), publishes it, sees it on /programs and
//    on its detail page, unpublishes it and the page is a 404, then deletes it;
// 2. every detail page (program, room, partner, organization, mentor, offer) in English and Arabic:
//    heading, Back and breadcrumbs, image or text, related items, call to action, not-found state,
//    axe at 360 px and 1280 px, no sideways scroll.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import { uniqueEmail, signUp, verifyEmail, makeAdmin, makePng } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const rand = () => Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6) || "abcdef";

async function adminPage(browser, lang = "en") {
  const ctx = await browser.newContext();
  await ctx.addInitScript((l) => {
    localStorage.setItem("usam-lang", l);
    sessionStorage.setItem("usam-intro-seen", "1");
  }, lang);
  const page = await ctx.newPage();
  const email = uniqueEmail("cms");
  await signUp(page, { name: "CMS Admin", email });
  await verifyEmail(email);
  await makeAdmin(email, "admin");
  await page.reload();
  return { ctx, page };
}

const post = async (page, url, body) => {
  const r = await page.request.fetch(`/api/v1${url}`, { method: "POST", data: body });
  return { status: r.status(), body: await r.json().catch(() => ({})) };
};

// Public detail pages must have no critical or serious finding. The admin shell is held to the same bar as e2e/a11y.spec.js (critical + the MUST_PASS rules).
const MUST_PASS = ["color-contrast", "label-content-name-mismatch", "landmark-one-main", "region", "heading-order", "landmark-unique"];
async function axeCheck(page, label, shell = false) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  for (const wait of [350, 600]) {
    await page.waitForTimeout(wait);
    await page.evaluate(() => document.querySelectorAll("[data-reveal]:not([data-revealed])").forEach((el) => el.setAttribute("data-revealed", "")));
  }
  await page.evaluate(axeSource);
  const found = await page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ["violations"] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, sample: v.nodes.slice(0, 2).map((n) => n.target.join(" ")) }));
  });
  const bad = found.filter((v) => v.impact === "critical" || (shell ? MUST_PASS.includes(v.id) : v.impact === "serious"));
  expect(bad, `${label}: axe`).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${label}: sideways scroll`).toBeLessThanOrEqual(0);
}

test("admin creates a program with an image, publishes it, the public page shows it, unpublishing makes it a 404", async ({ browser }) => {
  test.setTimeout(150_000);
  const tag = rand();
  const slug = `e2e-prog-${tag}`;
  const { ctx, page } = await adminPage(browser, "en");
  const visitor = await (await browser.newContext()).newPage();
  await visitor.addInitScript(() => localStorage.setItem("usam-lang", "en"));
  try {
    await page.goto("/admin/growth/content");
    await expect(page.getByRole("tab", { name: "Programs", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "New program" }).first().click();
    await expect(page).toHaveURL(/\/admin\/growth\/content\/programs\/new$/);

    // Empty form: the problem is named and nothing is sent.
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Lowercase letters" })).toBeVisible();

    // Markup is refused on the page, before the server.
    await page.getByLabel("Slug").fill(slug);
    await page.getByLabel("Title (Arabic)").fill(`برنامج ${tag}`);
    await page.getByLabel("Title (English)").fill("<b>Bad</b>");
    await page.getByLabel("Summary (Arabic)").fill("ملخص البرنامج");
    await page.getByLabel("Summary (English)").fill("Program summary");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Do not use the characters" })).toBeVisible();

    await page.getByLabel("Title (English)").fill(`Program ${tag}`);
    await page.getByLabel("Long description (English)").fill("First paragraph.\n\nSecond paragraph with <nothing>.".replace("<nothing>", "details"));
    await page.getByLabel("Length (English)").fill("4 weeks");
    await page.getByLabel("Community").selectOption("launchpad");
    // Image: needs a description in both languages.
    await page.locator("#cms-f-imageFile").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: makePng(64, 32) });
    await expect(page.getByText("An image is set.")).toBeVisible();
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Describe the image." }).first()).toBeVisible();
    await page.getByLabel("Image description (Arabic)").fill("صورة البرنامج");
    await page.getByLabel("Image description (English)").fill(`Cover of ${tag}`);
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page).toHaveURL(/\/admin\/growth\/content$/);

    // Draft: listed in admin, not public.
    const row = page.locator("tr", { hasText: slug });
    await expect(row).toBeVisible();
    await expect(row.getByText("Draft")).toBeVisible();
    const gone = await visitor.goto(`/programs/${slug}`);
    expect(gone.status()).toBe(404);
    await expect(visitor.getByTestId("detail-not-found")).toBeVisible();

    // Publish from the list.
    await row.getByRole("button", { name: /^Publish/ }).click();
    await expect(row.getByText("Published", { exact: true })).toBeVisible();
    const ok = await visitor.goto(`/programs/${slug}`);
    expect(ok.status()).toBe(200);
    await expect(visitor.getByRole("heading", { level: 1, name: `Program ${tag}` })).toBeVisible();
    await expect(visitor).toHaveTitle(new RegExp(`Program ${tag}`));
    const img = visitor.locator(".detail-image");
    await expect(img).toHaveAttribute("alt", `Cover of ${tag}`);
    await expect(img).toHaveAttribute("width", /^\d+$/);
    await expect(img).toHaveAttribute("height", /^\d+$/);
    await expect(visitor.getByText("Second paragraph with details.")).toBeVisible();
    await expect(visitor.getByRole("navigation", { name: "Breadcrumb" })).toContainText(`Program ${tag}`);
    await expect(visitor.getByTestId("page-back")).toBeVisible();
    // The server put the title in the HTML for crawlers.
    const html = await (await visitor.request.fetch(`/programs/${slug}`)).text();
    // The page is Arabic by default, so the crawler text is the Arabic title and summary.
    expect(html).toContain(`<title>برنامج ${tag} · `);
    expect(html).toContain('<meta name="description" content="ملخص البرنامج"/>');
    expect(html).toContain(`<link rel="canonical" href="http://127.0.0.1:${process.env.E2E_PORT || 3111}/programs/${slug}"/>`);
    // The public list links to it and the sitemap lists it.
    await visitor.goto("/programs");
    await expect(visitor.locator(`a[href="/programs/${slug}"]`).first()).toBeVisible();
    expect(await (await visitor.request.fetch("/sitemap.xml")).text()).toContain(`/programs/${slug}<`);

    // Unpublish: 404 again, off the sitemap.
    await page.goto("/admin/growth/content");
    await page.locator("tr", { hasText: slug }).getByRole("button", { name: /^Unpublish/ }).click();
    await expect(page.locator("tr", { hasText: slug }).getByText("Draft")).toBeVisible();
    const again = await visitor.goto(`/programs/${slug}`);
    expect(again.status()).toBe(404);
    await expect(visitor.getByTestId("detail-not-found")).toBeVisible();
    expect(await (await visitor.request.fetch("/sitemap.xml")).text()).not.toContain(slug);

    // Delete with a confirmation: Cancel keeps it, Delete removes it.
    const del = page.locator("tr", { hasText: slug }).getByRole("button", { name: /^Delete/ });
    await del.click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("tr", { hasText: slug })).toBeVisible();
    await del.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.locator("tr", { hasText: slug })).toHaveCount(0);
    // With no rows left the public list is back on the built-in text.
    await visitor.goto("/programs");
    await expect(visitor.getByRole("heading", { name: "Founder Readiness", exact: true })).toBeVisible();
  } finally {
    await ctx.close();
    await visitor.context().close();
  }
});

test("every detail page works in English and Arabic: states, links, axe at 360 and 1280", async ({ browser }) => {
  test.setTimeout(240_000);
  const tag = rand();
  const { ctx, page } = await adminPage(browser, "en");
  const made = [];
  try {
    const mk = async (type, slug, extra = {}) => {
      const r = await post(page, `/admin/cms/${type}`, { slug, titleAr: `عنوان ${slug}`, titleEn: `Title ${slug}`, summaryAr: "ملخص قصير", summaryEn: "Short summary", descriptionEn: "A long description.", published: true, ...extra });
      expect(r.status).toBe(201);
      made.push([type, r.body.item.id]);
    };
    await mk("programs", `dp-${tag}-a`, { persona: "launchpad", lengthEn: "2 weeks" });
    await mk("programs", `dp-${tag}-b`, { persona: "launchpad" });
    await mk("rooms", `dr-${tag}-a`, { formatEn: "6 members" });
    await mk("partners", `dpa-${tag}-a`, { websiteUrl: "https://example.com" });

    // An approved organization, a published mentor and a published offer.
    const org = await post(page, "/organizations", { name: `Acme ${tag}`, description: "Org description", sector: "Tech" });
    expect(org.status).toBe(201);
    expect((await page.request.fetch(`/api/v1/admin/organizations/${org.body.id}`, { method: "PATCH", data: { status: "approved" } })).status()).toBe(200);
    const orgSlug = (await (await page.request.fetch(`/api/v1/organizations/${org.body.id}`)).json()).item.slug;
    expect(orgSlug).toMatch(/^acme-/);
    const mentor = await post(page, "/mentors", { expertise: `Pricing ${tag}`, availability: "Weekends" });
    expect(mentor.status).toBe(200);
    expect((await page.request.fetch(`/api/v1/admin/mentors/${mentor.body.id}`, { method: "PATCH", data: { published: true } })).status()).toBe(200);
    const offer = await post(page, "/admin/offers", { title: `Offer ${tag}`, quantity: 3, description: "Offer description", terms: "Offer terms", code: "HIDDEN-CODE" });
    expect(offer.status).toBe(201);

    const pages = [
      { path: `/programs/dp-${tag}-a`, heading: `Title dp-${tag}-a`, headingAr: `عنوان dp-${tag}-a`, related: true, cta: /Sign up to start|Start in your community/ },
      { path: `/rooms/dr-${tag}-a`, heading: `Title dr-${tag}-a`, headingAr: `عنوان dr-${tag}-a`, cta: /Sign up to apply|Apply to join/ },
      { path: `/partners/dpa-${tag}-a`, heading: `Title dpa-${tag}-a`, headingAr: `عنوان dpa-${tag}-a`, cta: /partnership request/ },
      { path: `/organizations/${orgSlug}`, heading: `Acme ${tag}`, headingAr: `Acme ${tag}`, cta: /Sign up to get in touch|Contact us/ },
      { path: `/mentors/${mentor.body.id}`, heading: "CMS Admin", headingAr: "CMS Admin", cta: /Request mentorship|Sign in to request/ },
      { path: `/offers/${offer.body.id}`, heading: `Offer ${tag}`, headingAr: `Offer ${tag}`, cta: /Claim this offer|Sign in to claim/ },
    ];
    for (const lang of ["en", "ar"]) {
      const vctx = await browser.newContext();
      await vctx.addInitScript((l) => {
        localStorage.setItem("usam-lang", l);
        sessionStorage.setItem("usam-intro-seen", "1");
      }, lang);
      const v = await vctx.newPage();
      try {
        for (const p of pages) {
          const res = await v.goto(p.path);
          expect(res.status(), p.path).toBe(200);
          await expect(v.getByRole("heading", { level: 1, name: lang === "en" ? p.heading : p.headingAr })).toBeVisible();
          await expect(v.getByTestId("detail-page")).toBeVisible();
          await expect(v.getByTestId("page-back")).toBeVisible();
          await expect(v.getByRole("navigation", { name: lang === "en" ? "Breadcrumb" : "مسار التنقل" })).toBeVisible();
          if (lang === "en") await expect(v.getByRole("main").getByText(p.cta).first()).toBeVisible();
          expect(await v.evaluate(() => document.documentElement.dir)).toBe(lang === "ar" ? "rtl" : "ltr");
          if (p.related) await expect(v.getByTestId("detail-related")).toBeVisible();
          // Private data stays private.
          const body = await v.locator("body").innerText();
          expect(body).not.toContain("HIDDEN-CODE");
          expect(body).not.toContain("@example.test");
          for (const width of [360, 1280]) {
            await v.setViewportSize({ width, height: 800 });
            await axeCheck(v, `${p.path} ${lang} ${width}`);
          }
          await v.setViewportSize({ width: 1280, height: 800 });
        }
        // Not-found state for each kind (and an HTTP 404).
        for (const bad of ["/programs/no-such-item", "/rooms/no-such-item", "/partners/no-such-item", "/organizations/no-such-org", "/mentors/00000000-0000-4000-8000-000000000000", "/offers/00000000-0000-4000-8000-000000000000"]) {
          const res = await v.goto(bad);
          expect(res.status(), bad).toBe(404);
          await expect(v.getByTestId("detail-not-found")).toBeVisible();
          await expect(v.getByRole("heading", { level: 1 })).toBeVisible();
        }
        await v.setViewportSize({ width: 360, height: 800 });
        await v.goto("/programs/no-such-item");
        await axeCheck(v, `not-found ${lang}`);
      } finally {
        await vctx.close();
      }
    }

    // The list pages link to the detail pages.
    const vctx = await browser.newContext();
    await vctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
    const v = await vctx.newPage();
    await v.goto("/rooms");
    await v.locator(`a[href="/rooms/dr-${tag}-a"]`).first().click();
    await expect(v).toHaveURL(new RegExp(`/rooms/dr-${tag}-a$`));
    await vctx.close();

    // The member can open the admin lists for offers and perks (edit and delete live there).
    await page.goto("/admin/growth/content?type=offers");
    await expect(page.locator("tr", { hasText: `Offer ${tag}` })).toBeVisible();
    await page.locator("tr", { hasText: `Offer ${tag}` }).getByRole("link", { name: /^Edit/ }).click();
    await page.getByLabel("Title").fill(`Offer ${tag} edited`);
    await page.getByRole("button", { name: "Save" }).click();
    await page.goto("/admin/growth/content?type=offers");
    await expect(page.locator("tr", { hasText: `Offer ${tag} edited` })).toBeVisible();
    await page.locator("tr", { hasText: `Offer ${tag} edited` }).getByRole("button", { name: /^Delete/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.locator("tr", { hasText: `Offer ${tag}` })).toHaveCount(0);

    await page.goto("/admin/growth/content?type=perks");
    await page.getByRole("link", { name: "New perk" }).first().click();
    const perkSlug = `perk-${tag}`;
    await page.getByLabel("Slug").fill(perkSlug);
    await page.getByLabel("Provider", { exact: true }).fill("Acme");
    await page.getByLabel("Product").fill("Credits");
    await page.getByLabel("Category").fill("cloud");
    await page.getByLabel("Title (Arabic)").fill("ميزة");
    await page.getByLabel("Title (English)").fill(`Perk ${tag}`);
    await page.getByLabel("Summary (Arabic)").fill("ملخص");
    await page.getByLabel("Summary (English)").fill("Summary");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.locator("tr", { hasText: perkSlug })).toBeVisible();
    await page.locator("tr", { hasText: perkSlug }).getByRole("button", { name: /^Delete/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.locator("tr", { hasText: perkSlug })).toHaveCount(0);

    // The admin pages themselves pass axe.
    for (const url of ["/admin/growth/content", "/admin/growth/content/programs/new"]) {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await axeCheck(page, url, true);
    }
  } finally {
    for (const [type, id] of made) await page.request.fetch(`/api/v1/admin/cms/${type}/${id}`, { method: "DELETE" }).catch(() => {});
    await ctx.close();
  }
});
