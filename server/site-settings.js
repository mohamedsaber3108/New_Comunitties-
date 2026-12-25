// Site settings (spec section 7, item 11; migration 0023): validation, storage,
// the public projection and a short cache. Pure helpers are exported for tests.
//
// Values live in the SiteSettings table, one row per key, as JSON text. Nothing
// is stored until a super admin saves, and every reader falls back to today's
// hard-coded values when a key is unset (null).
import crypto from "node:crypto";
import { Op } from "sequelize";
import { CmsPartner, CmsProgram, CmsRoom, Community, MediaAsset, SiteSetting, User } from "./db.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// eslint-disable-next-line no-control-regex -- detecting control characters is the point
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

// Accent colours the site may use. Colours live in src/style.css as
// html[data-accent="<key>"]; the server only stores the key. "teal" is today's colour.
export const ACCENTS = ["teal", "ocean", "indigo", "plum", "rust"];
export const BANNER_LEVELS = ["info", "warning", "success"];
// Social networks and the hosts each may point to (https only).
export const SOCIAL_HOSTS = {
  socialLinkedin: ["linkedin.com", "www.linkedin.com"],
  socialX: ["x.com", "www.x.com", "twitter.com", "www.twitter.com"],
  socialFacebook: ["facebook.com", "www.facebook.com", "fb.com", "www.fb.com"],
  socialInstagram: ["instagram.com", "www.instagram.com"],
  socialYoutube: ["youtube.com", "www.youtube.com", "youtu.be"],
  socialTiktok: ["tiktok.com", "www.tiktok.com"],
};
export const LEGAL_MAX = 20000;

// [key, kind, options]. The order is the order shown in the admin API.
const text = (max) => ({ kind: "text", max });
export const SCHEMA = {
  siteNameAr: text(60),
  siteNameEn: text(60),
  logoAssetId: { kind: "asset" },
  accent: { kind: "accent" },
  seoTitleAr: text(70),
  seoTitleEn: text(70),
  seoDescriptionAr: text(200),
  seoDescriptionEn: text(200),
  ...Object.fromEntries(Object.keys(SOCIAL_HOSTS).map((k) => [k, { kind: "social" }])),
  legalTermsAr: { kind: "legal" },
  legalTermsEn: { kind: "legal" },
  legalPrivacyAr: { kind: "legal" },
  legalPrivacyEn: { kind: "legal" },
  bannerTextAr: text(300),
  bannerTextEn: text(300),
  bannerLink: { kind: "link" },
  bannerLevel: { kind: "level" },
  bannerActive: { kind: "bool" },
  bannerStart: { kind: "date" },
  bannerEnd: { kind: "date" },
  // Round 8: length of the free trial in days (flag plans.trial). Unset = TRIAL_DAYS_DEFAULT.
  trialDays: { kind: "int", min: 1, max: 60 },
  entitlementsMode: { kind: "mode" }, // plan limits: see server/entitlements.js
};
export const TRIAL_DAYS_DEFAULT = 7;
export const ENTITLEMENT_MODES = ["off", "shadow", "enforce"];
export const SETTING_KEYS = Object.keys(SCHEMA);

const bad = (error) => ({ ok: false, error });
const good = (value) => ({ ok: true, value });
const empty = (v) => v === null || v === "" || v === undefined;

// "https://www.linkedin.com/company/x" -> normalized string, or null when it is not allowed.
export function safeHttpsUrl(v, hosts) {
  if (typeof v !== "string" || v.length > 300 || CONTROL.test(v) || /\s/.test(v)) return null;
  let u;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (hosts && !hosts.includes(u.hostname.toLowerCase())) return null;
  return u.toString();
}

// Validates one value. `deps.assetExists(id)` is async. Returns { ok, value } or { ok:false, error }.
export async function checkValue(key, raw, deps = {}) {
  const spec = Object.hasOwn(SCHEMA, key) ? SCHEMA[key] : null;
  if (!spec) return bad("unknown_setting");
  if (spec.kind === "bool") return typeof raw === "boolean" ? good(raw) : bad("invalid_value");
  if (spec.kind === "int") {
    if (empty(raw)) return good(null);
    const n = typeof raw === "string" && /^\d{1,3}$/.test(raw.trim()) ? Number(raw) : raw;
    return Number.isInteger(n) && n >= spec.min && n <= spec.max ? good(n) : bad("invalid_value");
  }
  if (empty(raw)) return good(null);
  if (typeof raw !== "string") return bad("invalid_value");
  const s = raw.trim();
  if (!s) return good(null);
  switch (spec.kind) {
    case "text": {
      if (CONTROL.test(s) || /[\r\n\t]/.test(s) || s.length > spec.max) return bad("invalid_value");
      if (/<\/?[a-z!?]/i.test(s)) return bad("html_not_allowed");
      return good(s);
    }
    case "legal": {
      const t = s.replace(/\r\n?/g, "\n");
      if (t.length > LEGAL_MAX || CONTROL.test(t.replace(/[\n\t]/g, ""))) return bad("invalid_value");
      if (/<\/?[a-z!?]/i.test(t)) return bad("html_not_allowed");
      return good(t);
    }
    case "accent":
      return ACCENTS.includes(s) ? good(s) : bad("invalid_accent");
    case "mode":
      return ENTITLEMENT_MODES.includes(s) ? good(s) : bad("invalid_value");
    case "level":
      return BANNER_LEVELS.includes(s) ? good(s) : bad("invalid_level");
    case "asset":
      if (!UUID_RE.test(s)) return bad("invalid_logo");
      return (await deps.assetExists?.(s)) ? good(s) : bad("invalid_logo");
    case "social": {
      const url = safeHttpsUrl(s, SOCIAL_HOSTS[key]);
      return url ? good(url) : bad("invalid_url");
    }
    case "link": {
      // https only, or a path on this site ("/pricing"); never "//host" or "javascript:".
      if (s.startsWith("/") && !s.startsWith("//") && !s.includes("\\") && s.length <= 200 && !CONTROL.test(s) && !/\s/.test(s)) return good(s);
      const url = safeHttpsUrl(s);
      return url ? good(url) : bad("invalid_url");
    }
    case "date": {
      const d = new Date(s);
      return Number.isNaN(d.getTime()) || s.length > 40 ? bad("invalid_date") : good(d.toISOString());
    }
    default:
      return bad("invalid_value");
  }
}

// Validates a PATCH body against the current values. Returns
// { ok:true, changes:{key:newValue}, next } or { ok:false, error, field }.
export async function validatePatch(body, current, deps = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "invalid_body" };
  const keys = Object.keys(body);
  if (keys.length > SETTING_KEYS.length) return { ok: false, error: "invalid_body" };
  const changes = {};
  for (const key of keys) {
    const r = await checkValue(key, body[key], deps);
    if (!r.ok) return { ok: false, error: r.error, field: key };
    const before = Object.hasOwn(current, key) ? current[key] : null;
    if (JSON.stringify(r.value) !== JSON.stringify(before ?? null)) changes[key] = r.value;
  }
  const next = { ...current, ...changes };
  if (next.bannerStart && next.bannerEnd && new Date(next.bannerEnd) <= new Date(next.bannerStart))
    return { ok: false, error: "invalid_window", field: "bannerEnd" };
  if (next.bannerActive === true && !next.bannerTextAr && !next.bannerTextEn)
    return { ok: false, error: "banner_text_required", field: "bannerTextAr" };
  return { ok: true, changes, next };
}

// ---- storage ---------------------------------------------------------------
export async function loadSettings(transaction) {
  const out = Object.fromEntries(SETTING_KEYS.map((k) => [k, null]));
  const rows = await SiteSetting.findAll({ transaction });
  for (const row of rows) {
    if (!Object.hasOwn(SCHEMA, row.key)) continue;
    try {
      out[row.key] = JSON.parse(row.value);
    } catch {
      out[row.key] = null;
    }
  }
  return out;
}

// The logo must be a png, jpeg or webp upload that is not attached to a post
// (so not private content), made by an admin or by the admin saving it.
export const LOGO_MIME = ["image/png", "image/jpeg", "image/webp"];
export const assetExists = async (id, actorId = null) => {
  const a = await MediaAsset.findByPk(id, { attributes: ["id", "mimeType", "PostId", "UserId"] });
  if (!a || !LOGO_MIME.includes(a.mimeType) || a.PostId) return false;
  if (actorId && a.UserId === actorId) return true;
  const owner = a.UserId ? await User.findByPk(a.UserId, { attributes: ["role"] }) : null;
  return ["admin", "super_admin"].includes(owner?.role);
};

// ---- public projection -----------------------------------------------------
// The banner counts only when switched on and inside its dates. An inactive or
// future banner is never sent. Admin-only data (who changed what, asset ids,
// raw dates, switches) is never part of this object.
export function bannerLive(v, now = new Date()) {
  if (v.bannerActive !== true || (!v.bannerTextAr && !v.bannerTextEn)) return false;
  if (v.bannerStart && now < new Date(v.bannerStart)) return false;
  if (v.bannerEnd && now >= new Date(v.bannerEnd)) return false;
  return true;
}

export const bannerKey = (v) =>
  crypto.createHash("sha256").update(JSON.stringify([v.bannerTextAr || "", v.bannerTextEn || "", v.bannerLink || "", v.bannerLevel || ""])).digest("hex").slice(0, 16);

export function publicView(v, logoUrl = null, now = new Date()) {
  const pair = (a, b) => ({ ar: v[a] || null, en: v[b] || null });
  return {
    siteName: pair("siteNameAr", "siteNameEn"),
    logoUrl: v.logoAssetId ? logoUrl : null,
    accent: ACCENTS.includes(v.accent) ? v.accent : null,
    seo: { title: pair("seoTitleAr", "seoTitleEn"), description: pair("seoDescriptionAr", "seoDescriptionEn") },
    social: Object.fromEntries(Object.keys(SOCIAL_HOSTS).filter((k) => v[k]).map((k) => [k.slice(6).toLowerCase(), v[k]])),
    legal: { terms: pair("legalTermsAr", "legalTermsEn"), privacy: pair("legalPrivacyAr", "legalPrivacyEn") },
    banner: bannerLive(v, now)
      ? {
          text: pair("bannerTextAr", "bannerTextEn"),
          link: v.bannerLink || null,
          level: BANNER_LEVELS.includes(v.bannerLevel) ? v.bannerLevel : "info",
          // Changes whenever the text or link changes, so a new notice shows again after a dismissal.
          key: bannerKey(v),
        }
      : null,
  };
}

// ---- short cache -----------------------------------------------------------
// Raw values are cached for CACHE_MS and dropped on every save in this process.
// The banner window is applied on each read, so a start or end date is exact.
const CACHE_MS = 30_000;
let cache = null;
export const invalidateSettingsCache = () => {
  cache = null;
};

async function cached(transaction) {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const values = await loadSettings(transaction);
    let logoUrl = null;
    if (values.logoAssetId) logoUrl = (await MediaAsset.findByPk(values.logoAssetId, { attributes: ["url"], transaction }))?.url || null;
    cache = { at: Date.now(), values, logoUrl };
  }
  return cache;
}
// Every saved value, for the server's own use (never sent to a browser). Inside a
// transaction pass it: asking the pool for a second connection there can deadlock.
export const getSettingValues = async (transaction) => (await cached(transaction)).values;

export async function getPublicSettings(now = new Date()) {
  const { values, logoUrl } = await cached();
  return publicView(values, logoUrl, now);
}

// Asset ids the clean-up job must not delete although no post uses them: the
// saved site logo and every community cover image.
export async function protectedAssetIds() {
  const ids = new Set();
  const row = await SiteSetting.findOne({ where: { key: "logoAssetId" } });
  if (row) {
    try {
      const id = JSON.parse(row.value);
      if (typeof id === "string") ids.add(id);
    } catch {
      // unreadable value: nothing to protect
    }
  }
  const covers = await Community.findAll({ where: { coverAssetId: { [Op.ne]: null } }, attributes: ["coverAssetId"] });
  for (const c of covers) ids.add(c.coverAssetId);
  // Images of programs, rooms and partners (CMS entities, migration 0028).
  for (const Model of [CmsProgram, CmsRoom, CmsPartner]) {
    const rows = await Model.findAll({ where: { imageAssetId: { [Op.ne]: null } }, attributes: ["imageAssetId"] });
    for (const r of rows) ids.add(r.imageAssetId);
  }
  return [...ids];
}
