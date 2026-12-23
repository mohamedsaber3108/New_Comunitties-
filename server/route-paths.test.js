// The server's list of app pages (src/routePaths.js) must match the
// <Route path> list in src/main.jsx, and unknown pages answer 404.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ROUTE_PATHS, isAppRoute } from "../src/routePaths.js";
import { ADMIN_PATHS, ADMIN_SECTIONS } from "../src/admin/access.js";

test("routePaths.js lists exactly the routes in main.jsx", () => {
  const src = fs.readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  // /admin/* is one splat route; its pages are declared in src/admin/access.js.
  const inApp = [...new Set([...src.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "*"))].sort();
  const listed = [...ROUTE_PATHS].filter((p) => !ADMIN_PATHS.includes(p)).concat("/admin/*").sort();
  assert.deepEqual(listed, inApp);
  for (const p of ADMIN_PATHS) assert.ok(ROUTE_PATHS.includes(p), p);
});

test("every admin section has a unique path and key, and /admin/* pages are served", () => {
  assert.equal(new Set(ADMIN_SECTIONS.map((s) => s.path)).size, ADMIN_SECTIONS.length);
  assert.equal(new Set(ADMIN_SECTIONS.map((s) => s.key)).size, ADMIN_SECTIONS.length);
  for (const p of ["/admin", "/admin/users", "/admin/users/42", "/admin/billing", "/admin/settings", "/admin/ops/audit"]) assert.ok(isAppRoute(p), p);
});

test("isAppRoute matches pages and params, not unknown paths", () => {
  for (const p of ["/", "/pricing", "/pricing/", "/communities/launchpad", "/posts/abc-123", "/admin/content-preview/program"])
    assert.ok(isAppRoute(p), p);
  for (const p of ["/no-such-page", "/communities/a/b", "/admin/x/y/z", "/pricingx", "/wp-login.php"]) assert.ok(!isAppRoute(p), p);
});

// The route table (src/nav/routes.js) gives every route a parent.
import { ROUTES, matchRoute, parentOf, ancestorsOf } from "../src/nav/routes.js";

test("every client route is in the route table, and the table has no parent cycle", () => {
  const table = new Set(ROUTES.map((r) => r.path));
  for (const p of ROUTE_PATHS) assert.ok(table.has(p), `no table entry for ${p}`);
  // Table entries that are not routes: the old /dashboard and /jobs redirects and the planned organization page.
  for (const r of ROUTES) assert.ok(ROUTE_PATHS.includes(r.path) || r.planned || ["/dashboard", "/jobs"].includes(r.path), `unknown route ${r.path}`);
  for (const r of ROUTES) {
    const sample = r.path.replace(/:[A-Za-z]+/g, "x");
    const chain = ancestorsOf(sample, true);
    assert.ok(chain.length <= 4, `${r.path} chain too long`);
    for (const a of chain) assert.ok(a.to !== sample, `${r.path} is its own ancestor`);
    for (const pr of [r.parent]) assert.ok(pr === null || pr === "HOME" || table.has(pr) || ROUTES.some((x) => x.path === pr), `${r.path} parent ${pr}`);
  }
});

test("parents: roots have none, detail pages go to their list, the rest go home", () => {
  assert.equal(parentOf("/", true), null);
  assert.equal(parentOf("/home", true), null);
  assert.equal(parentOf("/events/12", true).to, "/events");
  assert.equal(parentOf("/members/sara", true).to, "/members");
  assert.equal(parentOf("/communities/launchpad", false).to, "/communities");
  assert.equal(parentOf("/posts/p1", true).to, "/feed");
  assert.equal(parentOf("/organizations/acme", true).to, "/organizations");
  assert.equal(parentOf("/pricing", true).to, "/home");
  assert.equal(parentOf("/pricing", false).to, "/");
  assert.equal(parentOf("/pay/return", true).to, "/billing");
  assert.equal(parentOf("/admin/users/42", true).to, "/admin/users");
  assert.equal(matchRoute("/pay/return").route.path, "/pay/return");
  assert.equal(matchRoute("/events/12/").params.id, "12");
});
