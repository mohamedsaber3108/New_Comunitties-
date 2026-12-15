// SEO: GET /sitemap.xml, listing the public pages only (never /admin, /api or
// signed-in areas). robots.txt is a static file in /public.

import { config } from "./config.js";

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
  // /events is left out while EVENTS_ENABLED is off on the live site.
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

export function registerSeoRoutes(app) {
  app.get("/sitemap.xml", async (req, res) => {
    const xml = buildSitemap(baseUrl(req), await loadGuideSlugs());
    res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(xml);
  });
}
