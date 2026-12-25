// Accessibility scan coverage (feature 50). e2e/a11y.spec.js runs axe on a list of pages in
// CI (the `e2e` job runs the whole Playwright suite, which includes it). A page nobody
// listed is a page nobody scans, so this test fails when a new static route or admin
// section is added without being listed there or named below with a reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN_SECTIONS } from "../src/admin/access.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

// Not scanned by a11y.spec.js, each with the reason. Keep this short.
const EXEMPT = {
  // Pages that need a one-time token or payment id in the address.
  "/reset-password": "needs a reset token",
  "/verify-email": "needs a verification token",
  "/pay/return": "needs a payment attempt",
  // Redirects (a <Navigate> or an alias component): the target page is scanned.
  "/dashboard": "redirect to /home",
  "/my-submissions": "redirect to /me/activity",
  "/activity": "redirect to /me/activity",
  "/my-events": "redirect to /me/activity",
  "/participation": "redirect to /me/activity",
  "/offers": "redirect to /perks",
  "/jobs": "redirect to /opportunities",
  "/me": "alias of /me/activity",
  // Known gaps: real pages not scanned yet. Add each to the member group of a11y.spec.js
  // (and fix what axe finds) rather than growing this list.
  "/join": "known gap: invite landing page",
  "/challenges": "known gap",
  "/mentorship": "known gap",
  "/mentors": "known gap",
  "/organizations": "known gap",
  "/opportunities": "known gap",
  "/billing": "known gap",
  "/organization/new": "known gap",
};
// Admin sections reached only for special roles or that are redirects.
const ADMIN_EXEMPT = {
  "/admin/people/mentors": "table pages share the admin list shell (users page is scanned)",
  "/admin/people/organizations": "same",
  "/admin/people/contact": "same",
  "/admin/communities/groups": "same",
  "/admin/communities/challenges": "same",
  "/admin/communities/events": "same",
  "/admin/communities/checkin": "same",
  "/admin/communities/workflows": "same",
  "/admin/content/pages": "same",
  "/admin/content/reports": "same",
  "/admin/content/moderation": "same",
  "/admin/billing": "redirects to a billing page",
  "/admin/billing/payments": "same list shell",
  "/admin/billing/approvals": "same list shell",
  "/admin/billing/coupons": "same list shell",
  "/admin/growth/offers": "same list shell",
  "/admin/growth/perks": "same list shell",
  "/admin/growth/cms": "same list shell",
  "/admin/growth/content": "same list shell",
  "/admin/ops/jobs": "same list shell",
  "/admin/ops/roles": "same list shell",
  "/admin/ops/audit": "same list shell (legacy /admin?tab=audit is scanned)",
  "/admin/ops/exports": "same list shell",
  "/admin/ops/events": "same list shell",
  "/admin/analytics": "known gap: charts page",
};

function specPages() {
  const src = read("e2e/a11y.spec.js");
  const block = src.slice(src.indexOf("const GROUPS"), src.indexOf("// Rules that must pass"));
  return new Set([...block.matchAll(/"(\/[^"]*)"/g)].map((m) => m[1].split("?")[0]));
}

test("every static public or member route is scanned by axe or exempt with a reason", () => {
  const scanned = specPages();
  const routes = [...read("src/main.jsx").matchAll(/path="(\/[^"*:]*)"/g)].map((m) => m[1]).filter((p) => !p.endsWith("/") || p === "/");
  const unique = [...new Set(routes)].filter((p) => !p.startsWith("/admin"));
  assert.ok(unique.length > 40, `found ${unique.length} routes, the pattern may be broken`);
  const missing = unique.filter((p) => !scanned.has(p) && !Object.hasOwn(EXEMPT, p));
  assert.deepEqual(missing, [], "add these to GROUPS in e2e/a11y.spec.js or to EXEMPT here with a reason");
  const stale = Object.keys(EXEMPT).filter((p) => scanned.has(p));
  assert.deepEqual(stale, [], "exempt but scanned: remove from EXEMPT");
});

test("every admin section is scanned by axe or exempt with a reason", () => {
  const scanned = specPages();
  const missing = ADMIN_SECTIONS.map((s) => s.path).filter((p) => !scanned.has(p) && !Object.hasOwn(ADMIN_EXEMPT, p));
  assert.deepEqual(missing, [], "add these to the admin group in e2e/a11y.spec.js or to ADMIN_EXEMPT here");
  const stale = Object.keys(ADMIN_EXEMPT).filter((p) => scanned.has(p));
  assert.deepEqual(stale, []);
});

test("CI runs the whole Playwright suite, which includes the a11y spec", () => {
  const wf = read(".github/workflows/check.yml");
  assert.match(wf, /npm run test:e2e/);
  assert.ok(fs.existsSync(path.join(ROOT, "e2e/a11y.spec.js")));
  assert.match(read("package.json"), /"test:e2e": "playwright test"/);
  const cfg = read("playwright.config.js");
  assert.ok(!/testIgnore|grep:|grepInvert/.test(cfg), "playwright.config.js must not filter out specs");
});
