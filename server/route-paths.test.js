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
