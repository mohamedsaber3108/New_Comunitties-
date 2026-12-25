// T-11 accessibility baseline (prompt 009) and T-15 checks (prompt 021).
//
// Runs axe-core on key pages in Arabic and English at 360 px and 1280 px.
// A test fails on: any critical axe error, any sideways scroll at 360 px, or
// a page whose <html lang/dir> does not match the language under test.
// Every finding (all impacts) is written to
// $E2E_DIR/a11y-<group>-<lang>.json, one file per test, rewritten each run.
/* global document, window */ // used only inside page.evaluate() callbacks
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { uniqueEmail, signUp, makeAdmin, verifyEmail } from "./helpers.js";

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const GROUPS = {
  public: { role: null, signedIn: false, pages: ["/", "/pricing", "/help", "/login", "/signup", "/privacy", "/status", "/500", "/programs", "/rooms", "/partners", "/faq", "/contact", "/about", "/how-it-works", "/guidelines", "/terms", "/refund-policy", "/accessibility", "/explore", "/resources", "/forgot-password", "/403"] },
  member: {
    role: null,
    signedIn: true,
    // /me/activity: the shared Tabs (COM-SHC-02), with the old /participation panels. The catalogue pages
    // (/pricing, /communities, /perks, /programs) open inside the app shell for a member.
    pages: ["/home", "/feed", "/events", "/checkout/plus?cycle=monthly", "/settings", "/messages", "/search", "/members?q=a&community=launchpad&sort=name", "/me/activity", "/me/activity?tab=groups", "/pricing", "/communities", "/communities/launchpad", "/perks", "/programs", "/welcome", "/settings/profile", "/settings/account", "/settings/security", "/settings/notifications", "/settings/privacy", "/settings/billing", "/communities/launchpad?tab=members", "/communities/launchpad?tab=events", "/communities/launchpad?tab=about", "/communities/launchpad?tab=rules", "/status", "/notifications", "/saved", "/invite", "/feed?community=launchpad", "/messages?tab=requests"],
  },
  // ?tab=audit: the shared Tabs with a tab other than the first open (COM-SHC-02).
  admin: {
    role: "admin",
    signedIn: true,
    pages: [
      "/admin",
      "/admin?tab=hubcontent",
      "/admin?tab=audit",
      "/admin/users",
      "/admin/users/new",
      "/admin/communities",
      "/admin/content",
      "/admin/content/rules",
      "/admin/billing/plans",
      "/admin/billing/revenue",
      "/admin/ops/incidents",
      "/admin?tab=status",
      "/admin/ops/status",
      "/admin/ops/logs",
      "/admin/ops/backups",
      "/admin/growth/flags",
      "/admin/growth/referrals",
      "/admin/growth/broadcasts",
      "/admin/growth/digest",
      "/admin/billing/gateway",
      "/admin/health",
      "/admin/settings",
    ],
  },
};
// Rules that must pass on every scanned page (issue #16, FE-03), besides any critical issue.
const MUST_PASS = ["color-contrast", "label-content-name-mismatch", "landmark-one-main", "region", "heading-order", "landmark-unique"];
const LANGS = ["ar", "en"];
const WIDTHS = [360, 1280];

async function scan(page, url, lang, width) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(url);
  // Signed-in pages keep polling, so network idle never comes. Wait for real
  // content instead: a heading is shown and no loading skeleton is left.
  // :visible so a hidden heading (a closed drawer) cannot pass the wait early.
  await page.locator("h1:visible, h2:visible").first().waitFor();
  // The landing first paints a static shell; measure the app that replaces it.
  await expect(page.locator(".boot-shell")).toHaveCount(0);
  await expect(page.locator(".skeleton-grid")).toHaveCount(0);
  // The page fade (FE-05) blends colours while it runs; measure after it.
  // Only animations that end: endless ones (the ticker) never finish.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  // Rows below the fold fade in only when scrolled to (data-reveal). Show them
  // all and let the short fade end, or axe measures contrast mid-fade.
  // Rows are tagged a moment after they render, so reveal in two passes.
  for (const wait of [350, 600]) {
    await page.waitForTimeout(wait);
    await page.evaluate(() => document.querySelectorAll("[data-reveal]:not([data-revealed])").forEach((el) => el.setAttribute("data-revealed", "")));
  }
  const [docLang, dir] = await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir]);
  // evaluate() runs through the browser protocol, so the app CSP (script-src
  // self) stays on and is not weakened for the test.
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ["violations"] });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.length,
      sample: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
    }));
  });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  // When the page scrolls sideways, name the deepest elements that stick out.
  const wide = overflow > 0
    ? await page.evaluate(() => {
        const w = document.documentElement.clientWidth;
        const drawerOpen = document.querySelector(".sidebar.open");
        return [...document.querySelectorAll("body *")]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            // The CLOSED mobile drawer sits off-screen on every page; skip it.
            if (!drawerOpen && el.closest(".sidebar")) return false;
            return r.width > 0 && (r.right > w + 1 || r.left < -1);
          })
          .filter((el, _, all) => !all.some((o) => o !== el && el.contains(o)))
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")} ${Math.round(el.getBoundingClientRect().width)}px`);
      })
    : [];
  return { url, lang, width, docLang, dir, overflow, wide, violations };
}

async function openPage(browser, lang, group) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  if (group.signedIn) {
    await ctx.addInitScript(() => localStorage.setItem("usam-lang", "en"));
    const email = uniqueEmail(`a11y-${group.role || "member"}`);
    await signUp(page, { name: "Axe Tester", email });
    await verifyEmail(email);
    if (group.role) await makeAdmin(email, group.role);
  }
  // Added last, so it runs last on every navigation and wins.
  await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
  return { ctx, page };
}

// FE-10: the open first-run tour passes the same axe checks.
for (const lang of LANGS) {
  test(`open first-run tour, ${lang}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await ctx.addInitScript((l) => localStorage.setItem("usam-lang", l), lang);
    const email = uniqueEmail("a11y-tour");
    await signUp(page, { name: "Axe Tour", email, keepTour: true });
    const problems = [];
    try {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto("/home");
        await page.getByTestId("tour").waitFor();
        await page.evaluate(() =>
          Promise.all(
            document
              .getAnimations()
              .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
              .map((a) => a.finished.catch(() => {})),
          ),
        );
        await page.evaluate(axeSource);
        const found = await page.evaluate(async () => {
          const r = await window.axe.run(document, { resultTypes: ["violations"] });
          return r.violations.map((v) => ({ id: v.id, impact: v.impact }));
        });
        for (const v of found.filter((x) => x.impact === "critical" || MUST_PASS.includes(x.id)))
          problems.push(`tour ${width}px: ${v.id}`);
      }
    } finally {
      await ctx.close();
    }
    expect(problems).toEqual([]);
  });
}

// SHC-05: the open emoji picker (light and dark) has no axe violation and does
// not make the page scroll sideways at 320 px.
test.describe("emoji picker accessibility", () => {
  test.setTimeout(120_000);
  for (const lang of LANGS) {
    test(`open picker, ${lang}`, async ({ browser }) => {
      const { ctx, page } = await openPage(browser, lang, { role: null, signedIn: true });
      try {
        await page.goto("/communities/launchpad");
        // The page draws once /me has answered: wait for its button first.
        await page.locator(".join-button").waitFor();
        const join = page.getByRole("button", { name: /Join community|انضم/ });
        if (await join.count()) await join.first().click();
        await page.goto("/feed?community=launchpad");
        await page.setViewportSize({ width: 320, height: 800 });
        await page.locator(".emoji-btn").first().waitFor();
        // The feed itself may already scroll sideways at 320 px; the picker must add nothing.
        const before = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await page.locator(".emoji-btn").first().click();
        await page.locator(".emoji-pop, .sheet").waitFor();
        await page.evaluate(axeSource);
        for (const theme of ["light", "dark"]) {
          await page.evaluate((th) => document.documentElement.setAttribute("data-theme", th), theme);
          const bad = await page.evaluate(async () => {
            const r = await window.axe.run(document.querySelector(".emoji-pop, .sheet"), { resultTypes: ["violations"] });
            return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
          });
          expect(bad, theme).toEqual([]);
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(before, "feed before the picker opens").toBeLessThanOrEqual(0);
        expect(overflow).toBeLessThanOrEqual(0);
      } finally {
        await ctx.close();
      }
    });
  }
});

// COM-ADM-09: the open admin palette (light and dark) has no axe violation and
// does not make the page scroll sideways at 320 px.
test.describe("admin palette accessibility", () => {
  test.setTimeout(120_000);
  for (const lang of LANGS) {
    test(`open palette, ${lang}`, async ({ browser }) => {
      const { ctx, page } = await openPage(browser, lang, { role: "super_admin", signedIn: true });
      try {
        await page.setViewportSize({ width: 320, height: 800 });
        await page.goto("/admin");
        await page.locator("h1:visible").first().waitFor();
        await page.keyboard.press("Control+k");
        await page.getByRole("dialog").getByRole("combobox").waitFor();
        await page.evaluate(axeSource);
        for (const theme of ["light", "dark"]) {
          await page.evaluate((th) => document.documentElement.setAttribute("data-theme", th), theme);
          // The dialog fades in; measure colours after it ends.
          await page.evaluate(() =>
            Promise.all(
              document
                .getAnimations()
                .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
                .map((a) => a.finished.catch(() => {})),
            ),
          );
          const bad = await page.evaluate(async () => {
            const r = await window.axe.run(document.querySelector(".admin-palette-box"), { resultTypes: ["violations"] });
            return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
          });
          expect(bad, theme).toEqual([]);
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      } finally {
        await ctx.close();
      }
    });
  }
});

// COM-SHC-03: each shared state (loading, empty, error, stale note, toasts) has
// no axe violation in light and dark, in Arabic and English.
test.describe("shared states accessibility", () => {
  test.setTimeout(120_000);
  const JSON_HEAD = { contentType: "application/json" };
  for (const lang of LANGS) {
    test(`loading, empty, error, stale and toasts, ${lang}`, async ({ browser }) => {
      const { ctx, page } = await openPage(browser, lang, { role: null, signedIn: true });
      const POSTS = /\/api\/v1\/posts\?community=launchpad/;
      let mode = "hold";
      let release;
      const gate = new Promise((r) => (release = r));
      await page.route(POSTS, async (route) => {
        if (mode === "hold") await gate;
        if (mode === "fail") return route.fulfill({ ...JSON_HEAD, status: 500, body: '{"error":"server_error"}' });
        return route.fulfill({ ...JSON_HEAD, status: 200, body: '{"items":[],"nextCursor":null}' });
      });
      async function check(selector, label) {
        await page.evaluate(axeSource);
        for (const theme of ["light", "dark"]) {
          await page.evaluate((th) => document.documentElement.setAttribute("data-theme", th), theme);
          await page.evaluate(() =>
            Promise.all(
              document
                .getAnimations()
                .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
                .map((a) => a.finished.catch(() => {})),
            ),
          );
          const bad = await page.evaluate(async (sel) => {
            const r = await window.axe.run(document.querySelector(sel), { resultTypes: ["violations"] });
            return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
          }, selector);
          expect(bad, `${label} ${theme}`).toEqual([]);
        }
      }
      try {
        await page.goto("/communities/launchpad");
        await page.locator(".skeleton-grid").waitFor();
        await check(".skeleton-grid", "loading");
        mode = "ok";
        release();
        await page.locator(".empty").first().waitFor();
        await check(".empty", "empty");
        mode = "fail";
        await page.reload();
        await page.locator(".load-error").waitFor();
        await check(".load-error", "error");
        // Toasts: a success, an error and a restricted notice at once.
        mode = "ok";
        await page.locator(".load-error button").click();
        await page.locator(".empty").first().waitFor();
        await page.evaluate(() => window.dispatchEvent(new CustomEvent("usam:restricted", { detail: { error: "muted", reason: "Test" } })));
        await page.locator(".toast-region .toast").first().waitFor();
        await check(".toast-region", "toasts");
      } finally {
        await ctx.close();
      }
    });
  }
});

test.describe("accessibility baseline", () => {
  test.setTimeout(240_000);
  for (const lang of LANGS) {
    for (const [name, group] of Object.entries(GROUPS)) {
      test(`${name} pages, ${lang}`, async ({ browser }) => {
        const { ctx, page } = await openPage(browser, lang, group);
        const rows = [];
        const problems = [];
        try {
          for (const url of group.pages) {
            for (const width of WIDTHS) {
              const r = await scan(page, url, lang, width);
              rows.push(r);
              const wantDir = lang === "ar" ? "rtl" : "ltr";
              if (r.docLang !== lang || r.dir !== wantDir)
                problems.push(`${url} ${width}px: html lang=${r.docLang} dir=${r.dir}, expected ${lang}/${wantDir}`);
              for (const v of r.violations.filter((x) => x.impact === "critical" || MUST_PASS.includes(x.id)))
                problems.push(`${url} ${width}px: ${v.id}`);
              if (width === 360 && r.overflow > 0) problems.push(`${url} 360px: sideways scroll ${r.overflow}px`);
            }
          }
        } finally {
          const out = path.join(process.env.E2E_DIR || ".", `a11y-${name}-${lang}.json`);
          fs.writeFileSync(out, JSON.stringify(rows, null, 2));
          await ctx.close();
        }
        expect(problems).toEqual([]);
      });
    }
  }
});
