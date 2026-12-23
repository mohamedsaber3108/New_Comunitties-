// Admin console role rules (src/admin/access.js): one source for the route
// guard, the sidebar, the palette and the old ?tab= redirects.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN_SECTIONS, canAccess, defaultKey, isStaffRole, legacyTabPath, sectionForPath } from "../src/admin/access.js";

test("members and guests have no admin sections", () => {
  for (const s of ADMIN_SECTIONS) {
    assert.equal(canAccess("member", s.key), false, s.key);
    assert.equal(canAccess(undefined, s.key), false, s.key);
  }
  assert.equal(isStaffRole("member"), false);
});

test("a moderator opens only the content queue, reports and moderation", () => {
  const open = ADMIN_SECTIONS.filter((s) => canAccess("moderator", s.key)).map((s) => s.key);
  assert.deepEqual(open.sort(), ["contentqueue", "moderation", "reports"]);
  assert.equal(defaultKey("moderator"), "reports");
});

test("super_admin-only sections are hidden from admin", () => {
  for (const key of ["exports", "settings"]) {
    assert.equal(canAccess("admin", key), false, key);
    assert.equal(canAccess("super_admin", key), true, key);
  }
  assert.equal(canAccess("admin", "users"), true);
  assert.equal(defaultKey("admin"), "overview");
});

test("old ?tab= links map to the new paths and fall back by role", () => {
  assert.equal(legacyTabPath("admin", "audit"), "/admin/ops/audit");
  assert.equal(legacyTabPath("admin", "hubcontent"), "/admin/content/pages");
  assert.equal(legacyTabPath("admin", "nope"), "/admin");
  assert.equal(legacyTabPath("admin", "exports"), "/admin");
  assert.equal(legacyTabPath("moderator", "exports"), "/admin/content/reports");
  assert.equal(legacyTabPath("moderator", "moderation"), "/admin/content/moderation");
  assert.equal(legacyTabPath("super_admin", "exports"), "/admin/ops/exports");
});

test("every old tab key still has a section", () => {
  const old = [
    "overview", "analytics", "health", "communities", "contentqueue", "contentrules", "reports", "moderation", "contact", "mentors", "organizations", "challenges", "content", "hubcontent", "workflows",
    "events", "checkin", "offers", "perks", "subscriptions", "payments", "approvals", "plans", "coupons",
    "users", "flags", "cms", "jobs", "status", "roles", "audit", "exports",
  ];
  for (const k of old) assert.ok(ADMIN_SECTIONS.some((s) => s.key === k), k);
  assert.equal(sectionForPath("/admin/billing/").key, "subscriptions");
});
