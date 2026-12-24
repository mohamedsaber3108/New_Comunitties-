// SEO: GET /sitemap.xml, listing the public pages only (never /admin, /api or
// signed-in areas). robots.txt is a static file in /public.

import { Op } from "sequelize";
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

export function buildSitemap(base, slugs = [], extraPaths = []) {
  const paths = [...PUBLIC_PATHS, ...slugs.map((s) => `/resources/${s}`), ...extraPaths];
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

// ---- detail pages: sitemap entries, per-page title/description/OG and a real 404 --------------------------
// Only published programs, rooms and partners, approved organizations, published mentors and published
// offers are listed. `deps` holds the models (server/index.js passes them); without them nothing is added.
const ENTITY_RE = /^\/(programs|rooms|partners|organizations|mentors|offers)\/([^/]+)\/?$/;
const CMS_MODEL = { programs: "CmsProgram", rooms: "CmsRoom", partners: "CmsPartner" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function entityPaths(deps) {
  const out = [];
  const add = async (prefix, model, where, key) => {
    if (!model) return;
    try {
      const rows = await model.findAll({ where, attributes: [key], limit: 5000 });
      for (const r of rows) {
        const v = r[key];
        if (v && /^[A-Za-z0-9-]+$/.test(v)) out.push(`/${prefix}/${v}`);
      }
    } catch {
      // table missing (not migrated yet): leave these out
    }
  };
  await add("programs", deps?.CmsProgram, { published: true }, "slug");
  await add("rooms", deps?.CmsRoom, { published: true }, "slug");
  await add("partners", deps?.CmsPartner, { published: true }, "slug");
  await add("organizations", deps?.Organization, { status: "approved", slug: { [Op.ne]: null } }, "slug");
  await add("mentors", deps?.Mentor, { published: true }, "id");
  await add("offers", deps?.Offer, { status: "published" }, "id");
  return out;
}

// { title, description, image } for a detail address, null when the address is not a detail page,
// and { missing: true } when it is one but the item is not public (the page is sent with 404).
export async function entityMeta(pathname, deps) {
  const m = ENTITY_RE.exec(pathname);
  if (!m || !deps) return null;
  const [, kind, key] = m;
  try {
    if (CMS_MODEL[kind]) {
      const row = SLUG.test(key) ? await deps[CMS_MODEL[kind]]?.findOne({ where: { slug: key, published: true } }) : null;
      if (!row) return { missing: true };
      const asset = row.imageAssetId ? await deps.MediaAsset.findByPk(row.imageAssetId, { attributes: ["url"] }) : null;
      return { title: row.titleAr || row.titleEn, description: row.summaryAr || row.summaryEn, image: asset?.url || "" };
    }
    if (kind === "organizations") {
      const where = UUID.test(key) ? { id: key } : SLUG.test(key) ? { slug: key } : null;
      const row = where ? await deps.Organization.findOne({ where: { ...where, status: "approved" } }) : null;
      return row ? { title: row.name, description: String(row.description || row.sector || "").slice(0, 300) } : { missing: true };
    }
    if (kind === "mentors") {
      const row = UUID.test(key) ? await deps.Mentor.findOne({ where: { id: key, published: true }, include: [{ model: deps.User, attributes: ["name"] }] }) : null;
      return row ? { title: row.User?.name || row.expertise, description: row.expertise || "" } : { missing: true };
    }
    const row = UUID.test(key) ? await deps.Offer.findOne({ where: { id: key, status: "published" } }) : null;
    return row ? { title: row.title, description: String(row.description || "").slice(0, 300) } : { missing: true };
  } catch {
    return null; // database trouble: send the page as before (200)
  }
}

export function applyEntitySeo(html, meta, { siteName = "USAM Communities", url = "", base = "" } = {}) {
  if (!meta?.title) return html;
  const full = `${meta.title} · ${siteName}`;
  const desc = meta.description || "";
  let out = html;
  const swap = (re, text) => {
    out = out.replace(re, () => text);
  };
  swap(/<title>[^<]*<\/title>/, `<title>${esc(full)}</title>`);
  swap(/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${escAttr(full)}"/>`);
  if (desc) {
    swap(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${escAttr(desc)}"/>`);
    swap(/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${escAttr(desc)}"/>`);
  }
  if (url) {
    swap(/<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${escAttr(url)}"/>`);
    swap(/<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${escAttr(url)}"/>`);
  }
  if (meta.image) {
    const abs = /^https?:\/\//.test(meta.image) ? meta.image : base + meta.image;
    swap(/<meta property="og:image" content="[^"]*"\s*\/?>/, `<meta property="og:image" content="${escAttr(abs)}"/>`);
    swap(/<meta name="twitter:image" content="[^"]*"\s*\/?>/, `<meta name="twitter:image" content="${escAttr(abs)}"/>`);
  }
  return out;
}

let htmlCache = { file: "", mtime: 0, html: "" };
// Sends the app shell. When no title, description or name is saved it is the
// file itself (as before); otherwise the same file with those tags replaced.
export async function sendIndexHtml(res, file, req = res.req, entity = null) {
  try {
    const { getPublicSettings } = await import("./site-settings.js");
    const pub = await getPublicSettings();
    const custom = firstOf(pub.siteName) || firstOf(pub.seo.title) || firstOf(pub.seo.description);
    if (custom || entity?.title) {
      const fs = await import("node:fs/promises");
      const stat = await fs.stat(file);
      if (htmlCache.file !== file || htmlCache.mtime !== stat.mtimeMs) htmlCache = { file, mtime: stat.mtimeMs, html: await fs.readFile(file, "utf8") };
      let html = custom ? applySeo(htmlCache.html, pub) : htmlCache.html;
      if (entity?.title) {
        const base = baseUrl(req);
        html = applyEntitySeo(html, entity, { siteName: firstOf(pub.siteName) || "USAM Communities", url: base + req.path, base });
      }
      return sendHtmlBody(req, res, html);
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

export function registerSeoRoutes(app, deps = null) {
  app.get("/sitemap.xml", async (req, res) => {
    const xml = buildSitemap(baseUrl(req), await loadGuideSlugs(), await entityPaths(deps));
    res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(xml);
  });
}
