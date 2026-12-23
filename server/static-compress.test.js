// Compressed delivery of dist: negotiation, headers, bytes, fallbacks.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import zlib from "node:zlib";
import http from "node:http";
import express from "express";
import { precompressedStatic, originalPath, acceptedEncodings, sendHtmlBody } from "./static-compress.js";
import { setPwaHeaders } from "./pwa.js";
import { precompressDir } from "../scripts/precompress.mjs";

const JS = "export const hello = " + JSON.stringify("x".repeat(3000)) + ";\n";
const CSS = "a{color:red}\n".repeat(400);
const SW = "self.addEventListener('fetch',()=>{});\n".repeat(60);
let dir, server, base;

// Plain http client: fetch() would decompress and hide Content-Encoding.
function get(route, headers = {}, method = "GET") {
  return new Promise((resolve, reject) => {
    const u = new URL(base + route);
    const r = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on("error", reject);
    r.end();
  });
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "usam-compress-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "assets", "app-abc.js"), JS);
  fs.writeFileSync(path.join(dir, "assets", "only-gz.css"), CSS);
  fs.writeFileSync(path.join(dir, "assets", "plain.js"), JS);
  fs.writeFileSync(path.join(dir, "assets", "tiny.js"), "let a=1;");
  fs.writeFileSync(path.join(dir, "sw.js"), SW);
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>x</title>" + "<p>hello</p>".repeat(200));
  fs.writeFileSync(path.join(dir, "logo.png"), Buffer.alloc(3000, 7));
  precompressDir(dir);
  fs.rmSync(path.join(dir, "assets", "only-gz.css.br")); // missing .br
  fs.rmSync(path.join(dir, "assets", "plain.js.br"));
  fs.rmSync(path.join(dir, "assets", "plain.js.gz")); // no compressed copy at all
  const app = express();
  app.use(precompressedStatic(dir));
  app.use(
    express.static(dir, {
      index: false,
      setHeaders(res, filePath) {
        filePath = originalPath(filePath);
        if (setPwaHeaders(res, filePath)) return;
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.set("Cache-Control", "public, max-age=31536000, immutable");
        else res.set("Cache-Control", "public, max-age=3600");
      },
    }),
  );
  app.get("/api/data.json", (req, res) => res.json({ secret: "s".repeat(3000) }));
  app.get("/page", (req, res) => sendHtmlBody(req, res, "<html>" + "<b>dynamic</b>".repeat(300) + "</html>"));
  await new Promise((r) => (server = app.listen(0, "127.0.0.1", r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("build step: .br and .gz only for files of 1 KB or more and only when smaller", () => {
  assert.ok(fs.existsSync(path.join(dir, "assets", "app-abc.js.br")));
  assert.ok(fs.existsSync(path.join(dir, "assets", "app-abc.js.gz")));
  assert.ok(!fs.existsSync(path.join(dir, "assets", "tiny.js.br")));
  assert.ok(!fs.existsSync(path.join(dir, "logo.png.br")));
});

test("brotli is served when the client accepts it, bytes match the original", async () => {
  const r = await get("/assets/app-abc.js", { "Accept-Encoding": "gzip, deflate, br" });
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-encoding"], "br");
  assert.match(r.headers["content-type"], /^(text|application)\/javascript/);
  assert.equal(r.headers.vary, "Accept-Encoding");
  assert.equal(r.headers["content-length"], String(r.body.length));
  assert.match(r.headers["cache-control"], /immutable/);
  assert.ok(r.headers.etag);
  assert.equal(zlib.brotliDecompressSync(r.body).toString(), JS);
  assert.ok(r.body.length < JS.length / 4);
});

test("gzip when brotli is not accepted", async () => {
  const r = await get("/assets/app-abc.js", { "Accept-Encoding": "gzip" });
  assert.equal(r.headers["content-encoding"], "gzip");
  assert.equal(zlib.gunzipSync(r.body).toString(), JS);
});

test("no Accept-Encoding, identity and unknown encodings get the plain file", async () => {
  for (const h of [undefined, "identity", "zstd, deflate", "br;q=0", "gzip;q=0, br;q=0"]) {
    const r = await get("/assets/app-abc.js", h === undefined ? {} : { "Accept-Encoding": h });
    assert.equal(r.headers["content-encoding"], undefined, String(h));
    assert.equal(r.body.toString(), JS);
    assert.equal(r.headers.vary, "Accept-Encoding");
  }
});

test("q-values decide the order", async () => {
  assert.deepEqual(acceptedEncodings("gzip;q=1.0, br;q=0.5"), ["gzip", "br"]);
  assert.deepEqual(acceptedEncodings("br;q=0.2, gzip;q=0.8"), ["gzip", "br"]);
  assert.deepEqual(acceptedEncodings("*"), ["br", "gzip"]);
  assert.deepEqual(acceptedEncodings("*;q=0, gzip"), ["gzip"]);
  assert.deepEqual(acceptedEncodings("br;q=0, gzip"), ["gzip"]);
  const r = await get("/assets/app-abc.js", { "Accept-Encoding": "br;q=0.3, gzip;q=0.9" });
  assert.equal(r.headers["content-encoding"], "gzip");
});

test("missing .br falls back to .gz, missing both falls back to identity", async () => {
  const a = await get("/assets/only-gz.css", { "Accept-Encoding": "br, gzip" });
  assert.equal(a.headers["content-encoding"], "gzip");
  assert.match(a.headers["content-type"], /text\/css/);
  assert.equal(zlib.gunzipSync(a.body).toString(), CSS);
  const b = await get("/assets/plain.js", { "Accept-Encoding": "br, gzip" });
  assert.equal(b.headers["content-encoding"], undefined);
  assert.equal(b.body.toString(), JS);
});

test("HEAD returns the encoded headers and no body", async () => {
  const r = await get("/assets/app-abc.js", { "Accept-Encoding": "br" }, "HEAD");
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-encoding"], "br");
  assert.equal(r.body.length, 0);
  assert.ok(Number(r.headers["content-length"]) > 0);
});

test("a Range request gets the identity bytes", async () => {
  const r = await get("/assets/app-abc.js", { "Accept-Encoding": "br", Range: "bytes=0-9" });
  assert.equal(r.status, 206);
  assert.equal(r.headers["content-encoding"], undefined);
  assert.equal(r.body.toString(), JS.slice(0, 10));
});

test("conditional request returns 304 for the encoded variant", async () => {
  const first = await get("/assets/app-abc.js", { "Accept-Encoding": "br" });
  const r = await get("/assets/app-abc.js", { "Accept-Encoding": "br", "If-None-Match": first.headers.etag });
  assert.equal(r.status, 304);
});

test("service worker keeps its headers and content type", async () => {
  const r = await get("/sw.js", { "Accept-Encoding": "br" });
  assert.equal(r.headers["content-encoding"], "br");
  assert.equal(r.headers["cache-control"], "no-cache");
  assert.equal(r.headers["service-worker-allowed"], "/");
  assert.match(r.headers["content-type"], /text\/javascript/);
  assert.equal(zlib.brotliDecompressSync(r.body).toString(), SW);
});

test("images and other types are never compressed", async () => {
  const r = await get("/logo.png", { "Accept-Encoding": "br, gzip" });
  assert.equal(r.headers["content-encoding"], undefined);
  assert.equal(r.body.length, 3000);
});

test("API responses are never compressed, even for .json paths", async () => {
  const r = await get("/api/data.json", { "Accept-Encoding": "br, gzip" });
  assert.equal(r.headers["content-encoding"], undefined);
  assert.equal(JSON.parse(r.body.toString()).secret.length, 3000);
});

test("path traversal and unknown files fall through", async () => {
  const r = await get("/assets/..%2f..%2fetc/passwd.js", { "Accept-Encoding": "br" });
  assert.equal(r.status, 404);
  const n = await get("/assets/nope.js", { "Accept-Encoding": "br" });
  assert.equal(n.status, 404);
});

test("generated HTML is gzipped on the fly, same bytes, Vary set, HEAD ok", async () => {
  const plain = await get("/page", {});
  assert.equal(plain.headers["content-encoding"], undefined);
  const a = await get("/page", { "Accept-Encoding": "br, gzip" });
  assert.equal(a.headers["content-encoding"], "gzip");
  assert.equal(a.headers.vary, "Accept-Encoding");
  assert.equal(zlib.gunzipSync(a.body).toString(), plain.body.toString());
  assert.equal(a.headers["content-length"], String(a.body.length));
  const again = await get("/page", { "Accept-Encoding": "gzip" });
  assert.deepEqual(again.body, a.body);
  const h = await get("/page", { "Accept-Encoding": "gzip" }, "HEAD");
  assert.equal(h.headers["content-encoding"], "gzip");
  assert.equal(h.body.length, 0);
});
