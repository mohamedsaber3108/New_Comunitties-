// CMS entities: programs, rooms and partners (spec section 7 item 10, migration 0028).
// Shared by the admin routes, the public routes, the sitemap and the seed.
// Text is plain: no angle brackets and no control characters, so a stored
// value is safe in the page text, in <meta> tags and in the sitemap. The page
// renders it as React text (escaped) as well.
import { programs as staticPrograms, rooms as staticRooms, partners as staticPartners } from "../src/hub-content.js";

export const CMS_TYPES = ["programs", "rooms", "partners"];
export const PERSONAS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// eslint-disable-next-line no-control-regex
const BAD_TEXT = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const INVISIBLE = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

// Per type: model name in deps, the extra text/date fields and the static fallback.
export const TYPE_INFO = {
  programs: { model: "CmsProgram", extra: { lengthAr: 80, lengthEn: 80 }, dates: ["startsAt", "endsAt"], statuses: ["open", "upcoming"], fallback: staticPrograms },
  rooms: { model: "CmsRoom", extra: { formatAr: 80, formatEn: 80 }, dates: ["startsAt"], fallback: staticRooms },
  partners: { model: "CmsPartner", extra: {}, dates: [], url: true, fallback: staticPartners },
};

const LIMITS = { titleAr: 120, titleEn: 120, summaryAr: 400, summaryEn: 400, descriptionAr: 4000, descriptionEn: 4000, imageAltAr: 200, imageAltEn: 200 };
const REQUIRED = ["titleAr", "titleEn", "summaryAr", "summaryEn"];

const plainText = (v) => (typeof v === "string" ? v.replace(INVISIBLE, "").trim() : "");

// Returns { out } with the validated fields, or { error, field }. `partial`
// keeps only the keys that were sent (PATCH). `images` is a function that tells
// whether a MediaAsset id exists (async).
export async function readEntity(type, body, { partial = false, current = null, assetExists } = {}) {
  const info = TYPE_INFO[type];
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "invalid_body" };
  const out = {};
  const has = (k) => Object.hasOwn(body, k);
  const text = (k, max, required) => {
    if (!has(k)) return required && !partial ? { error: "empty", field: k } : null;
    if (typeof body[k] !== "string") return { error: "invalid", field: k };
    const v = plainText(body[k]);
    if (!v.length && required) return { error: "empty", field: k };
    if (Array.from(v).length > max) return { error: "too_long", field: k };
    if (BAD_TEXT.test(v)) return { error: "forbidden_chars", field: k };
    out[k] = v;
    return null;
  };
  if (has("slug")) {
    const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
    if (slug.length < 2 || slug.length > 64 || !SLUG_RE.test(slug)) return { error: "invalid_slug", field: "slug" };
    if (current && slug !== current.slug) return { error: "slug_immutable", field: "slug" };
    out.slug = slug;
  } else if (!partial) return { error: "invalid_slug", field: "slug" };
  for (const k of Object.keys(LIMITS)) {
    const bad = text(k, LIMITS[k], REQUIRED.includes(k));
    if (bad) return bad;
  }
  for (const [k, max] of Object.entries(info.extra)) {
    const bad = text(k, max, false);
    if (bad) return bad;
  }
  if (has("persona")) {
    const v = body.persona === null || body.persona === "" ? null : body.persona;
    if (v !== null && !PERSONAS.includes(v)) return { error: "invalid", field: "persona" };
    out.persona = v;
  }
  if (info.statuses && has("status")) {
    if (!info.statuses.includes(body.status)) return { error: "invalid", field: "status" };
    out.status = body.status;
  }
  if (has("sortOrder")) {
    const n = Number(body.sortOrder);
    if (!Number.isInteger(n) || n < 0 || n > 9999) return { error: "invalid", field: "sortOrder" };
    out.sortOrder = n;
  }
  if (has("published")) {
    if (typeof body.published !== "boolean") return { error: "invalid", field: "published" };
    out.published = body.published;
  }
  for (const k of info.dates) {
    if (!has(k)) continue;
    if (body[k] === null || body[k] === "") out[k] = null;
    else {
      const d = new Date(body[k]);
      if (typeof body[k] !== "string" || Number.isNaN(d.getTime())) return { error: "invalid_date", field: k };
      out[k] = d;
    }
  }
  const startsAt = "startsAt" in out ? out.startsAt : current?.startsAt;
  const endsAt = "endsAt" in out ? out.endsAt : current?.endsAt;
  if (info.dates.includes("endsAt") && startsAt && endsAt && new Date(endsAt) < new Date(startsAt)) return { error: "invalid_date", field: "endsAt" };
  if (info.url && has("websiteUrl")) {
    const v = typeof body.websiteUrl === "string" ? body.websiteUrl.trim() : "";
    if (v) {
      let u;
      try {
        u = new URL(v);
      } catch {
        return { error: "invalid", field: "websiteUrl" };
      }
      if (!/^https?:$/.test(u.protocol) || v.length > 300 || BAD_TEXT.test(v)) return { error: "invalid", field: "websiteUrl" };
    }
    out.websiteUrl = v;
  }
  if (has("imageAssetId")) {
    if (body.imageAssetId === null || body.imageAssetId === "") out.imageAssetId = null;
    else {
      if (typeof body.imageAssetId !== "string" || !UUID_RE.test(body.imageAssetId) || !(await assetExists(body.imageAssetId))) return { error: "invalid_image", field: "imageAssetId" };
      out.imageAssetId = body.imageAssetId;
    }
  }
  // An image needs a description for screen readers, in both languages.
  const asset = "imageAssetId" in out ? out.imageAssetId : current?.imageAssetId;
  if (asset) {
    const ar = "imageAltAr" in out ? out.imageAltAr : current?.imageAltAr;
    const en = "imageAltEn" in out ? out.imageAltEn : current?.imageAltEn;
    if (!ar) return { error: "empty", field: "imageAltAr" };
    if (!en) return { error: "empty", field: "imageAltEn" };
  }
  return { out };
}

// Public and admin view of one row. `image` is { url, width, height } or null.
export function entityView(type, row, image = null) {
  const info = TYPE_INFO[type];
  const v = {
    id: row.id,
    slug: row.slug,
    titleAr: row.titleAr,
    titleEn: row.titleEn,
    summaryAr: row.summaryAr,
    summaryEn: row.summaryEn,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    persona: row.persona || null,
    imageAssetId: row.imageAssetId || null,
    imageAltAr: row.imageAltAr,
    imageAltEn: row.imageAltEn,
    image,
    sortOrder: row.sortOrder,
    published: !!row.published,
    publishedAt: row.publishedAt || null,
    updatedAt: row.updatedAt,
  };
  for (const k of Object.keys(info.extra)) v[k] = row[k];
  for (const k of info.dates) v[k] = row[k] || null;
  if (info.statuses) v.status = row.status;
  if (info.url) v.websiteUrl = row.websiteUrl;
  return v;
}

// The fields that go into the audit before/after (no timestamps).
export const auditSnapshot = (type, row) => {
  const { updatedAt, image, ...rest } = entityView(type, row);
  void updatedAt;
  void image;
  return rest;
};

export async function imagesFor(MediaAsset, rows) {
  const ids = [...new Set(rows.map((r) => r.imageAssetId).filter(Boolean))];
  if (!ids.length) return new Map();
  const assets = await MediaAsset.findAll({ where: { id: ids }, attributes: ["id", "url", "width", "height"] });
  return new Map(assets.map((a) => [a.id, { url: a.url, width: a.width || null, height: a.height || null }]));
}

// Seeds the static items as published rows. Idempotent: an existing slug is left
// untouched (admin edits survive a re-run). When a hub-content version is
// published (the old draft/publish editor), its text is what the site showed, so
// that text is seeded instead of the built-in text.
export async function seedCmsEntities(models, { hubData = null, transaction } = {}) {
  const added = { programs: 0, rooms: 0, partners: 0 };
  for (const type of CMS_TYPES) {
    const info = TYPE_INFO[type];
    const Model = models[info.model];
    const items = Array.isArray(hubData?.[type]) && hubData[type].length ? hubData[type] : info.fallback;
    for (const [i, item] of items.entries()) {
      const slug = String(item.id || "").toLowerCase();
      if (!SLUG_RE.test(slug)) continue;
      const defaults = {
        titleAr: item.titleAr,
        titleEn: item.titleEn,
        summaryAr: item.summaryAr || "",
        summaryEn: item.summaryEn || "",
        persona: item.persona || null,
        sortOrder: i,
        published: true,
        publishedAt: new Date(),
      };
      for (const k of Object.keys(info.extra)) defaults[k] = item[k] || "";
      if (info.statuses) defaults.status = info.statuses.includes(item.status) ? item.status : "open";
      const [, created] = await Model.findOrCreate({ where: { slug }, defaults, transaction });
      if (created) added[type] += 1;
    }
  }
  return added;
}
