import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import express from "express";
import { setPwaHeaders } from "./pwa.js";

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");

async function withServer(fn) {
  const app = express();
  app.use(express.static(pub, { index: false, setHeaders: (res, f) => setPwaHeaders(res, f) }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test("manifest is valid and uses existing brand icons", () => {
  const m = JSON.parse(fs.readFileSync(path.join(pub, "site.webmanifest"), "utf8"));
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, "/");
  assert.ok(m.theme_color && m.name && m.short_name);
  for (const size of ["192x192", "512x512"])
    for (const purpose of ["any", "maskable"])
      assert.ok(m.icons.some((i) => i.sizes === size && i.purpose === purpose), `${size} ${purpose}`);
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(pub, i.src)), i.src);
});

test("server serves manifest and sw with correct headers", async () => {
  await withServer(async (base) => {
    const sw = await fetch(`${base}/sw.js`);
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get("content-type"), /javascript/);
    assert.equal(sw.headers.get("cache-control"), "no-cache");
    assert.equal(sw.headers.get("service-worker-allowed"), "/");
    const mf = await fetch(`${base}/site.webmanifest`);
    assert.match(mf.headers.get("content-type"), /application\/manifest\+json/);
    assert.equal(mf.headers.get("cache-control"), "no-cache");
    const off = await fetch(`${base}/offline.html`);
    assert.equal(off.status, 200);
    const html = await off.text();
    assert.match(html, /<html lang="ar" dir="rtl">/);
    assert.match(html, /You are offline/);
    assert.ok(!/<script/i.test(html));
  });
});

test("other files get no pwa header override", () => {
  const set = [];
  assert.equal(setPwaHeaders({ set: (...a) => set.push(a) }, "/x/dist/assets/app.js"), false);
  assert.equal(set.length, 0);
});

function runWorker() {
  const listeners = {};
  const cachePuts = [];
  const self = {
    location: { origin: "https://example.test" },
    addEventListener: (t, f) => (listeners[t] = f),
  };
  const ctx = {
    self,
    URL,
    Response: { error: () => "error" },
    caches: {
      match: async () => undefined,
      open: async () => ({ put: async (r) => cachePuts.push(r.url), addAll: async () => {} }),
      keys: async () => [],
    },
    fetch: async () => ({ ok: true, type: "basic", headers: new Headers(), clone() { return this; } }),
  };
  vm.runInNewContext(fs.readFileSync(path.join(pub, "sw.js"), "utf8"), ctx);
  const fire = (url, init = {}) => {
    let responded = false;
    const request = {
      url,
      method: init.method || "GET",
      mode: init.mode || "no-cors",
      headers: new Headers(init.headers || {}),
    };
    listeners.fetch({ request, respondWith: () => (responded = true) });
    return responded;
  };
  return { fire, cachePuts, listeners };
}

test("service worker never handles or caches /api, auth, non-GET or cross-origin", async () => {
  const { fire, cachePuts } = runWorker();
  assert.equal(fire("https://example.test/api/auth/me"), false);
  assert.equal(fire("https://example.test/api"), false);
  assert.equal(fire("https://example.test/api/x", { mode: "navigate" }), false);
  assert.equal(fire("https://example.test/assets/a.js", { headers: { authorization: "Bearer x" } }), false);
  assert.equal(fire("https://example.test/assets/a.js", { method: "POST" }), false);
  assert.equal(fire("https://other.test/assets/a.js"), false);
  assert.equal(fire("https://example.test/members/private.json"), false);
  assert.equal(cachePuts.length, 0);
});

test("service worker handles shell assets and navigations only", () => {
  const { fire, listeners } = runWorker();
  assert.equal(fire("https://example.test/assets/app-1.js"), true);
  assert.equal(fire("https://example.test/brand/icon-512.png"), true);
  assert.equal(fire("https://example.test/community", { mode: "navigate" }), true);
  assert.equal(listeners.install !== undefined && listeners.activate !== undefined, true);
});

test("service worker source has no skipWaiting and no /api cache entry", () => {
  const src = fs.readFileSync(path.join(pub, "sw.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/skipWaiting|clients\.claim/.test(src));
  const m = src.match(/const PRECACHE = \[([\s\S]*?)\]/);
  assert.ok(m && !m[1].includes("/api"));
});
