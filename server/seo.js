// SEO: GET /sitemap.xml, listing the public pages only (never /admin, /api or
// signed-in areas). robots.txt is a static file in /public.

import { config } from "./config.js";
import { sendHtmlBody, sendPrecompressedFile } from "./static-compress.js";

export const PUBLIC_PATHS = [
  "/",
  "/communities",
  "/communities/launchpad",
  "/communities/freelancespace",
  "/communities/hrconnect",
  "/communities/studentzone",
  "/explore",
  "/programs",
  "/rooms",
  "/partners",
  "/pricing",
  "/resources",
  "/faq",
  "/help",
  "/contact",
  "/about",
  "/how-it-works",
  "/guidelines",
  "/privacy",
  "/terms",
  "/refund-policy",
  "/accessibility",
  "/events",
  "/status",
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

let guideSlugs = null;
async function loadGuideSlugs() {
  if (guideSlugs) return guideSlugs;
  try {
    const mod = await import("../src/resources-data.js");
    guideSlugs = (mod.guides || []).map((g) => g.slug).filter((s) => /^[a-z0-9-]+$/.test(s || ""));
  } catch {
    guideSlugs = [];
  }
  return guideSlugs;
}

function baseUrl(req) {
  const configured = config.appOrigin || "";
  // The default is a local address; use the request host unless a real origin is set.
  if (configured && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  return `${req.protocol}://${req.get("host")}`;
}

export function buildSitemap(base, slugs = []) {
  const paths = [...PUBLIC_PATHS, ...slugs.map((s) => `/resources/${s}`)];
  const urls = paths.map((p) => `  <url><loc>${esc(base + (p === "/" ? "/" : p))}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

const escAttr = (s) => esc(s).replace(/"/g, "&quot;");
// Arabic first (the page default language is Arabic), then English.
const firstOf = (p) => p?.ar || p?.en || "";

// Replaces the default title, description and site name in index.html with the
// saved site settings. A value that is not saved leaves today's text untouched,
// so with no settings the result is byte-for-byte the same HTML.
export function applySeo(html, pub) {
  if (!pub) return html;
  const name = firstOf(pub.siteName);
  const title = firstOf(pub.seo?.title) || name;
  const description = firstOf(pub.seo?.description);
  let out = html;
  const swap = (re, make) => {
    out = out.replace(re, (m) => make(m));
  };
  if (title) {
    swap(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);
    swap(/<meta property="og:title" content="[^"]*"\s*\/?>/, () => `<meta property="og:title" content="${escAttr(title)}"/>`);
  }
  if (description) {
    swap(/<meta name="description" content="[^"]*"\s*\/?>/, () => `<meta name="description" content="${escAttr(description)}"/>`);
    swap(/<meta property="og:description" content="[^"]*"\s*\/?>/, () => `<meta property="og:description" content="${escAttr(description)}"/>`);
  }
  if (name) swap(/<meta property="og:site_name" content="[^"]*"\s*\/?>/, () => `<meta property="og:site_name" content="${escAttr(name)}"/>`);
  return out;
}

let htmlCache = { file: "", mtime: 0, html: "" };
// Sends the app shell. When no title, description or name is saved it is the
// file itself (as before); otherwise the same file with those tags replaced.
export async function sendIndexHtml(res, file, req = res.req) {
  try {
    const { getPublicSettings } = await import("./site-settings.js");
    const pub = await getPublicSettings();
    if (firstOf(pub.siteName) || firstOf(pub.seo.title) || firstOf(pub.seo.description)) {
      const fs = await import("node:fs/promises");
      const stat = await fs.stat(file);
      if (htmlCache.file !== file || htmlCache.mtime !== stat.mtimeMs) htmlCache = { file, mtime: stat.mtimeMs, html: await fs.readFile(file, "utf8") };
      return sendHtmlBody(req, res, applySeo(htmlCache.html, pub));
    }
  } catch {
    // Settings unreadable or no built file: fall back to the plain file below.
  }
  try {
    if (await sendPrecompressedFile(req, res, file)) return;
  } catch {
    // fall through to the plain file
  }
  return res.sendFile(file, { dotfiles: "allow" }); // the build folder's own path is trusted
}

export function registerSeoRoutes(app) {
  app.get("/sitemap.xml", async (req, res) => {
    const xml = buildSitemap(baseUrl(req), await loadGuideSlugs());
    res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(xml);
  });
}
