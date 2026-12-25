// Link previews (round 8, P1 item 9; migration 0033).
//   GET /api/v1/link-preview?url=https://...   signed in; feature flag linkpreview.enabled (default OFF,
//                                              a missing flag counts as OFF here)
// The SERVER fetches the page, so every step is guarded against SSRF:
//   - only http and https, only ports 80 and 443, no user:password in the URL;
//   - the host name is resolved first and EVERY address must be public: loopback,
//     private, link-local (incl. the cloud metadata address), CGNAT, multicast,
//     reserved and IPv4-mapped IPv6 forms of those are refused;
//   - the connection is made to the address that was checked (no second lookup,
//     so DNS rebinding cannot swap it);
//   - redirects are followed by hand, at most 3, and each hop is checked again;
//   - at most 256 KB are read, 4 seconds in total, and only text/html answers count;
//   - the result (title, description, site name; never images or HTML) is cached
//     24 hours, a failure 1 hour. Failures answer the same generic "no preview".
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import crypto from "node:crypto";
import { createLimiter } from "./ratelimit.js";
import { evaluateFlag } from "./flags.js";

export const MAX_BYTES = 256 * 1024;
export const TIMEOUT_MS = 4000;
export const MAX_REDIRECTS = 3;
export const OK_TTL_MS = 24 * 3600_000;
export const FAIL_TTL_MS = 3600_000;
const TYPES = ["text/html", "application/xhtml+xml"];

// ---- address rules ---------------------------------------------------------
function v4Parts(ip) {
  const p = ip.split(".").map(Number);
  return p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? p : null;
}

export function isBlockedV4(ip) {
  const p = v4Parts(ip);
  if (!p) return true;
  const [a, b, c] = p;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

// Expands an IPv6 text form into 8 numbers, or null.
function v6Groups(ip) {
  let s = ip.split("%")[0].toLowerCase();
  let tail = [];
  const dot = s.lastIndexOf(".");
  if (dot !== -1) {
    const i = s.lastIndexOf(":");
    const v4 = v4Parts(s.slice(i + 1));
    if (!v4) return null;
    tail = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]];
    s = s.slice(0, i + 1) + "0:0";
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = 8 - head.length - rest.length;
  if ((halves.length === 1 && fill !== 0) || fill < 0) return null;
  const all = [...head, ...(halves.length === 2 ? Array(fill).fill("0") : []), ...rest].map((h) => Number.parseInt(h, 16));
  if (all.length !== 8 || all.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  if (tail.length) {
    all[6] = tail[0];
    all[7] = tail[1];
  }
  return all;
}

export function isBlockedV6(ip) {
  const g = v6Groups(ip);
  if (!g) return true;
  const [a, b, c, d, e, f, x, y] = g;
  // :: and ::1
  if (g.slice(0, 7).every((n) => n === 0) && (y === 0 || y === 1)) return true;
  // IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d) and NAT64 (64:ff9b::/96): judge the v4 part.
  const v4 = `${x >> 8}.${x & 255}.${y >> 8}.${y & 255}`;
  if ((a | b | c | d | e) === 0 && (f === 0xffff || f === 0)) return isBlockedV4(v4);
  if (a === 0x64 && b === 0xff9b && (c | d | e | f) === 0) return isBlockedV4(v4);
  if ((a & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((a & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((a & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (old)
  if ((a & 0xff00) === 0xff00) return true; // multicast
  if (a === 0x2001 && b === 0x0db8) return true; // documentation
  if (a === 0x2002) return isBlockedV4(`${b >> 8}.${b & 255}.${c >> 8}.${c & 255}`); // 6to4
  return false;
}

export const isBlockedIp = (ip) => (net.isIPv4(ip) ? isBlockedV4(ip) : net.isIPv6(ip) ? isBlockedV6(ip) : true);

// "https://example.org/a" -> URL, or null when the shape is not allowed.
export function parseTarget(raw) {
  if (typeof raw !== "string" || raw.length > 500 || /[\s\p{Cc}]/u.test(raw)) return null;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) return null;
  if (u.port && !["80", "443"].includes(u.port)) return null;
  if (!u.hostname || u.hostname.length > 253) return null;
  u.hash = "";
  return u;
}

// Resolves the host and returns ONE public address, or null when any address is not public.
export async function publicAddress(hostname, lookup = dns.lookup) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return isBlockedIp(host) ? null : { address: host, family: net.isIPv6(host) ? 6 : 4 };
  const list = await lookup(host, { all: true, verbatim: true });
  if (!list?.length || list.some((a) => isBlockedIp(a.address))) return null;
  return list[0];
}

// ---- one guarded request ---------------------------------------------------
function getOnce(u, addr, signal) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(
      {
        protocol: u.protocol,
        host: u.hostname.replace(/^\[|\]$/g, ""),
        port: u.port || (u.protocol === "https:" ? 443 : 80),
        path: u.pathname + u.search,
        method: "GET",
        headers: { "User-Agent": "USAM-LinkPreview/1.0", Accept: "text/html", "Accept-Encoding": "identity" },
        // Connect to the address that was checked; do not resolve again.
        lookup: (_h, _o, cb) => cb(null, addr.address, addr.family),
        servername: net.isIP(u.hostname.replace(/^\[|\]$/g, "")) ? undefined : u.hostname,
        signal,
      },
      resolve,
    );
    req.on("error", reject);
    req.end();
  });
}

async function readCapped(res) {
  const chunks = [];
  let n = 0;
  for await (const c of res) {
    n += c.length;
    if (n > MAX_BYTES) {
      res.destroy();
      break;
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(Number.parseInt(n, 16), 0x10ffff)))
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const plain = (s, max) => decode(String(s || "")).replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// Title, description and site name from the head of an HTML page. Text only.
export function parseHead(html) {
  const head = html.slice(0, MAX_BYTES);
  const meta = {};
  for (const m of head.matchAll(/<meta\s+([^>]*?)\/?>/gi)) {
    const attrs = {};
    for (const a of m[1].matchAll(/([a-z:-]+)\s*=\s*("([^"]*)"|'([^']*)')/gi)) attrs[a[1].toLowerCase()] = a[3] ?? a[4] ?? "";
    const key = (attrs.property || attrs.name || "").toLowerCase();
    if (key && attrs.content !== undefined && !(key in meta)) meta[key] = attrs.content;
  }
  const t = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return {
    title: plain(meta["og:title"] || meta["twitter:title"] || t?.[1], 200),
    description: plain(meta["og:description"] || meta["twitter:description"] || meta.description, 400),
    siteName: plain(meta["og:site_name"], 100),
  };
}

// Fetches a preview with every guard above. Returns { ok:true, title, description, siteName, url } or { ok:false }.
// `deps` lets tests inject the DNS lookup and the single request function.
export async function fetchPreview(rawUrl, deps = {}) {
  const lookup = deps.lookup || dns.lookup;
  const once = deps.getOnce || getOnce;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    let u = parseTarget(rawUrl);
    for (let hop = 0; u && hop <= MAX_REDIRECTS; hop++) {
      const addr = await publicAddress(u.hostname, lookup);
      if (!addr) return { ok: false };
      const res = await once(u, addr, ctl.signal);
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume?.();
        let next = null;
        try {
          next = parseTarget(new URL(res.headers.location, u).toString());
        } catch {
          next = null;
        }
        u = next;
        continue;
      }
      const type = String(res.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      if (status !== 200 || !TYPES.includes(type)) {
        res.resume?.();
        return { ok: false };
      }
      const info = parseHead(await readCapped(res));
      if (!info.title && !info.description) return { ok: false };
      return { ok: true, ...info, url: u.toString() };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

const hashOf = (url) => crypto.createHash("sha256").update(url).digest("hex");

export function registerLinkPreviewRoutes(app, { auth, fail, FeatureFlag, LinkPreview, fetchImpl = fetchPreview }) {
  const limiter = createLimiter({ name: "linkpreview", windowMs: 60_000, max: 20, key: (req) => req.user?.id || req.ip });
  app.get("/api/v1/link-preview", auth, async (req, res, next) => {
    try {
      // A missing flag is OFF for this feature (unlike most flags).
      const flag = await FeatureFlag.findOne({ where: { key: "linkpreview.enabled" } });
      if (!flag || !evaluateFlag(flag, req.user)) return fail(res, 403, "feature_disabled");
      const u = parseTarget(String(req.query.url || ""));
      if (!u) return fail(res, 400, "invalid_url");
      const url = u.toString();
      const urlHash = hashOf(url);
      const cached = await LinkPreview.findOne({ where: { urlHash } });
      const view = (r) => (r.ok ? { preview: { url: r.url, title: r.title, description: r.description, siteName: r.siteName, host: new URL(r.url).hostname } } : { preview: null });
      if (cached && cached.expiresAt > new Date()) return res.json(view(cached));
      // Only a request that would really fetch counts against the limit.
      // The limiter answers 429 itself and does not call next in that case.
      const passed = await new Promise((resolve) => {
        limiter(req, res, () => resolve(true));
        res.once("finish", () => resolve(false));
      });
      if (!passed) return;
      const r = await fetchImpl(url);
      const row = {
        urlHash,
        url: (r.ok ? r.url : url).slice(0, 500),
        ok: !!r.ok,
        title: r.title || "",
        description: r.description || "",
        siteName: r.siteName || "",
        expiresAt: new Date(Date.now() + (r.ok ? OK_TTL_MS : FAIL_TTL_MS)),
      };
      if (cached) await cached.update(row);
      else await LinkPreview.create(row).catch(() => {});
      res.json(view(row));
    } catch (e) {
      next(e);
    }
  });
}

export default { registerLinkPreviewRoutes, fetchPreview, isBlockedIp };
