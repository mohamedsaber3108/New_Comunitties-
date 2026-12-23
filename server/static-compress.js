// Compressed delivery of the built app (dist). The build writes .br and .gz
// files next to every compressible file (scripts/precompress.mjs); here the
// right one is chosen from Accept-Encoding. Only static files and the app
// HTML shell are ever compressed: API responses are not touched, so secrets
// and per-user data never meet a compression side channel (BREACH).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export const COMPRESSIBLE = new Set([".js", ".mjs", ".css", ".html", ".svg", ".json", ".webmanifest", ".txt", ".xml"]);
const SUFFIX = { br: ".br", gzip: ".gz" };

// Parses Accept-Encoding into {coding: q}. Unknown codings are kept (ignored later).
export function parseAcceptEncoding(header) {
  const q = {};
  for (const part of String(header || "").split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    if (!name) continue;
    let value = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(p);
      if (m) value = Number.isFinite(Number(m[1])) ? Number(m[1]) : 0;
    }
    q[name.trim()] = value;
  }
  return q;
}

// The encodings the client accepts, best first, limited to br and gzip.
export function acceptedEncodings(header) {
  const q = parseAcceptEncoding(header);
  const star = q["*"];
  const val = (n) => (n in q ? q[n] : star ?? 0);
  const list = [];
  if (val("br") > 0) list.push({ enc: "br", q: val("br"), rank: 2 });
  if (val("gzip") > 0 || val("x-gzip") > 0) list.push({ enc: "gzip", q: Math.max(val("gzip"), val("x-gzip")), rank: 1 });
  return list.sort((a, b) => b.q - a.q || b.rank - a.rank).map((x) => x.enc);
}

const isFile = async (f) => {
  try {
    return (await fs.promises.stat(f)).isFile();
  } catch {
    return false;
  }
};

// Middleware placed before express.static(dist). It rewrites the request to
// the precompressed sibling and sets Content-Encoding; express.static then
// sends it with its usual ETag, Cache-Control and Range handling.
export function precompressedStatic(dist) {
  const root = path.resolve(dist);
  return async (req, res, next) => {
    try {
      if ((req.method !== "GET" && req.method !== "HEAD") || req.path.startsWith("/api")) return next();
      const ext = path.extname(req.path).toLowerCase();
      if (!COMPRESSIBLE.has(ext)) return next();
      res.vary("Accept-Encoding");
      if (req.headers.range) return next(); // byte ranges apply to the identity file
      const wanted = acceptedEncodings(req.headers["accept-encoding"]);
      if (!wanted.length) return next();
      let rel;
      try {
        rel = decodeURIComponent(req.path);
      } catch {
        return next();
      }
      const file = path.resolve(root, "." + path.posix.normalize("/" + rel));
      if (!file.startsWith(root + path.sep)) return next();
      for (const enc of wanted) {
        if (!(await isFile(file + SUFFIX[enc]))) continue;
        res.set("Content-Encoding", enc);
        res.type(ext); // Content-Type of the original file, not of .br/.gz
        req.url = req.url.replace(/^([^?]*)/, (p) => p + SUFFIX[enc]);
        return next();
      }
      return next();
    } catch {
      return next();
    }
  };
}

// For express.static's setHeaders: the file path without a .br/.gz suffix, so
// the cache and PWA rules see the real name.
export const originalPath = (filePath) => filePath.replace(/\.(br|gz)$/, "");

// The app HTML shell. `file` is dist/index.html; a precompressed sibling is
// used when it exists. Text built on the fly (site settings applied) is
// gzipped, with a small cache keyed by the final body.
const cache = new Map();
const CACHE_MAX = 8;
export function gzipCached(body) {
  let buf = cache.get(body);
  if (buf) {
    cache.delete(body);
  } else {
    buf = zlib.gzipSync(Buffer.from(body, "utf8"), { level: 9 });
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  }
  cache.set(body, buf);
  return buf;
}

export function sendHtmlBody(req, res, body) {
  res.type("html");
  res.vary("Accept-Encoding");
  const text = String(body);
  if (text.length >= 1024 && acceptedEncodings(req?.headers?.["accept-encoding"]).includes("gzip")) {
    const buf = gzipCached(text);
    res.set("Content-Encoding", "gzip");
    res.set("Content-Length", String(buf.length));
    return res.end(req.method === "HEAD" ? undefined : buf);
  }
  return res.send(text);
}

// Picks dist/index.html.br or .gz for the client; returns false when none fits.
export async function sendPrecompressedFile(req, res, file) {
  res.vary("Accept-Encoding");
  if (req?.headers?.range) return false;
  for (const enc of acceptedEncodings(req?.headers?.["accept-encoding"])) {
    if (!(await isFile(file + SUFFIX[enc]))) continue;
    res.type("html");
    res.set("Content-Encoding", enc);
    await new Promise((resolve, reject) =>
      res.sendFile(file + SUFFIX[enc], { dotfiles: "allow", headers: { "Content-Type": "text/html; charset=utf-8" } }, (e) => (e ? reject(e) : resolve())),
    );
    return true;
  }
  return false;
}
