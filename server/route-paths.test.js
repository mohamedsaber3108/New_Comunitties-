// The server's list of app pages (src/routePaths.js) must match the
// <Route path> list in src/main.jsx, and unknown pages answer 404.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ROUTE_PATHS, isAppRoute } from "../src/routePaths.js";

test("routePaths.js lists exactly the routes in main.jsx", () => {
  const src = fs.readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  const inApp = [...new Set([...src.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "*"))].sort();
  assert.deepEqual([...ROUTE_PATHS].sort(), inApp);
});

test("isAppRoute matches pages and params, not unknown paths", () => {
  for (const p of ["/", "/pricing", "/pricing/", "/communities/launchpad", "/posts/abc-123", "/admin/content-preview/program"])
    assert.ok(isAppRoute(p), p);
  for (const p of ["/no-such-page", "/communities/a/b", "/admin/x/y/z", "/pricingx", "/wp-login.php"]) assert.ok(!isAppRoute(p), p);
});
