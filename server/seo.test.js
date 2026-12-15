// SEO: the sitemap lists public pages and never admin or API paths.
import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";

process.env.NODE_ENV = "test";
const { registerSeoRoutes, buildSitemap } = await import("./seo.js");

test("buildSitemap lists public routes and escapes", () => {
  const xml = buildSitemap("https://example.test", ["a&b"]);
  assert.match(xml, /<loc>https:\/\/example\.test\/pricing<\/loc>/);
  assert.match(xml, /<loc>https:\/\/example\.test\/<\/loc>/);
  assert.match(xml, /resources\/a&amp;b/);
  assert.ok(!xml.includes("/admin"));
  assert.ok(!xml.includes("/api"));
});

test("GET /sitemap.xml serves XML with public pages only", async () => {
  const app = express();
  registerSeoRoutes(app, {});
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/sitemap.xml`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /xml/);
    const body = await res.text();
    assert.match(body, /<urlset/);
    for (const p of ["/pricing", "/communities/launchpad", "/faq"]) assert.ok(body.includes(p), p);
    assert.ok(!body.includes("/events<"), "events stays out while it is off");
    assert.ok(!body.includes("/admin"));
    assert.ok(!body.includes("/settings"));
  } finally {
    server.close();
  }
});
