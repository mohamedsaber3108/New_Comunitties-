import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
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

test("service worker only skips waiting after a page message, and has no /api cache entry", () => {
  const src = fs.readFileSync(path.join(pub, "sw.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/clients\.claim/.test(src));
  // skipWaiting is allowed only inside the SKIP_WAITING message handler.
  const calls = src.match(/skipWaiting\(/g) || [];
  assert.equal(calls.length, 1);
  assert.match(src, /type === "SKIP_WAITING"\) self\.skipWaiting\(\)/);
  const m = src.match(/const PRECACHE = \[([\s\S]*?)\]/);
  assert.ok(m && !m[1].includes("/api"));
});

test("manifest has Feed and Messages shortcuts that are real app routes", async () => {
  const m = JSON.parse(fs.readFileSync(path.join(pub, "site.webmanifest"), "utf8"));
  const { ROUTE_PATHS } = await import("../src/routePaths.js");
  const urls = (m.shortcuts || []).map((s) => s.url);
  assert.deepEqual(urls.sort(), ["/feed", "/messages"]);
  for (const s of m.shortcuts) {
    assert.ok(s.name && s.short_name);
    assert.ok(ROUTE_PATHS.includes(s.url));
    for (const i of s.icons || []) assert.ok(fs.existsSync(path.join(pub, i.src)));
  }
});

// Minimal PNG reader (8-bit RGB/RGBA, not interlaced) for the maskable check.
function readPng(file) {
  const b = fs.readFileSync(file);
  let o = 8;
  let w, h, ch;
  const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o);
    const type = b.toString("ascii", o + 4, o + 8);
    const data = b.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      assert.equal(data[8], 8);
      assert.equal(data[12], 0, "not interlaced");
      ch = data[9] === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(data);
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= ch ? out[y * stride + x - ch] : 0;
      const up = y ? out[(y - 1) * stride + x] : 0;
      const c = x >= ch && y ? out[(y - 1) * stride + x - ch] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = up;
      else if (f === 3) p = (a + up) >> 1;
      else if (f === 4) {
        const q = a + up - c, pa = Math.abs(q - a), pb = Math.abs(q - up), pc = Math.abs(q - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      out[y * stride + x] = (v + p) & 255;
    }
  }
  return { w, h, ch, px: out };
}

test("maskable icons are separate files and keep the artwork inside the central safe zone", () => {
  const m = JSON.parse(fs.readFileSync(path.join(pub, "site.webmanifest"), "utf8"));
  const mask = m.icons.filter((i) => i.purpose === "maskable");
  const any = m.icons.filter((i) => i.purpose === "any");
  assert.ok(mask.length >= 2);
  for (const i of mask) assert.ok(!any.some((a) => a.src === i.src), "maskable must not reuse an any icon");
  for (const i of mask) {
    const { w, h, ch, px } = readPng(path.join(pub, i.src));
    assert.equal(`${w}x${h}`, i.sizes);
    // Safe zone: a circle of radius 40% of the size around the centre.
    const r = 0.4 * w, cx = w / 2, cy = h / 2;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= r) continue;
        const k = (y * w + x) * ch;
        assert.ok(px[k] > 240 && px[k + 1] > 240 && px[k + 2] > 240, `artwork outside safe zone at ${x},${y} in ${i.src}`);
      }
  }
});

test("service worker push handler shows a minimal notification and opens only same-site links", () => {
  const shown = [];
  const opened = [];
  const listeners = {};
  const ctx = {
    self: {
      location: { origin: "https://example.test" },
      addEventListener: (t, f) => (listeners[t] = f),
      registration: { showNotification: async (t, o) => shown.push([t, o]) },
    },
    URL,
    Response: {},
    caches: {},
    fetch: async () => {},
    clients: { matchAll: async () => [], openWindow: async (h) => opened.push(h) },
  };
  vm.runInNewContext(fs.readFileSync(path.join(pub, "sw.js"), "utf8"), ctx);
  const push = (d) => {
    let p;
    listeners.push({ data: { json: () => d }, waitUntil: (x) => (p = x) });
    return p;
  };
  push({ title: "USAM", body: "New message", href: "/messages", lang: "en" });
  assert.equal(shown[0][1].data.href, "/messages");
  assert.equal(shown[0][1].dir, "ltr");
  push({ title: "x", body: "y", href: "https://evil.test/" });
  assert.equal(shown[1][1].data.href, "/notifications");
  push({ title: "x", body: "y", href: "//evil.test/" });
  assert.equal(shown[2][1].data.href, "/notifications");
  let closed = false;
  let waited;
  listeners.notificationclick({ notification: { close: () => (closed = true), data: { href: "/feed" } }, waitUntil: (x) => (waited = x) });
  return waited.then(() => {
    assert.ok(closed);
    assert.deepEqual(opened, ["/feed"]);
  });
});
