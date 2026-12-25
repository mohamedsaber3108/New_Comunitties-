// Feature-flag evaluation and input checks (spec section 7, item 13).
//
// A flag that does not exist is ON (a fresh deployment is not locked out).
// A flag that exists is ON for a user when ALL of these hold:
//   1. enabled is true (the master switch);
//   2. roles is empty, or the user is signed in with one of the listed roles;
//   3. rolloutPercent is 100, or the user is signed in and the stable bucket
//      (sha256 of flag key + user id, 0-99) is below rolloutPercent.
// A guest never passes a role list or a percentage below 100. With the
// defaults (roles [], percent 100) the result is exactly the old `enabled`.
import crypto from "node:crypto";

export const FLAG_ROLES = ["member", "moderator", "admin", "super_admin"];
// One optional ".name" part is allowed for grouped keys such as referrals.enabled.
export const FLAG_KEY_RE = /^(?=.{2,64}$)[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/;
// Flags the code itself reads. They can be switched off or targeted, never deleted.
export const BUILTIN_FLAG_KEYS = ["rooms_applications", "saved_searches", "partnership_requests", "referrals.enabled", "push.enabled", "communities.member_create", "linkpreview.enabled", "plans.trial", "digest.weekly"];

// 0-99, the same for the same user and flag every time, independent per flag.
export function rolloutBucket(userId, key) {
  const h = crypto.createHash("sha256").update(`${key}:${userId}`).digest();
  return h.readUInt32BE(0) % 100;
}

export function parseRoles(raw) {
  let list = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      list = [];
    }
  }
  return Array.isArray(list) ? list.filter((r) => FLAG_ROLES.includes(r)) : [];
}

export function evaluateFlag(flag, user) {
  if (!flag) return true;
  if (!flag.enabled) return false;
  const roles = parseRoles(flag.roles);
  if (roles.length && !(user && roles.includes(user.role))) return false;
  const pct = Number.isInteger(flag.rolloutPercent) ? flag.rolloutPercent : 100;
  if (pct >= 100) return true;
  if (pct <= 0 || !user) return false;
  return rolloutBucket(user.id, flag.key) < pct;
}

// isFlagOn(key, user): async lookup + evaluation. Used by requireFlag and /platform-config.
export const makeIsFlagOn = (FeatureFlag) => async (key, user) =>
  evaluateFlag(await FeatureFlag.findOne({ where: { key } }), user);

// Shape a flag row for the admin API.
export function flagView(f) {
  return {
    id: f.id,
    key: f.key,
    enabled: !!f.enabled,
    description: f.description || "",
    descriptionAr: f.descriptionAr || "",
    descriptionEn: f.descriptionEn || f.description || "",
    roles: parseRoles(f.roles),
    rolloutPercent: Number.isInteger(f.rolloutPercent) ? f.rolloutPercent : 100,
    builtIn: BUILTIN_FLAG_KEYS.includes(f.key),
    updatedAt: f.updatedAt,
    createdAt: f.createdAt,
  };
}

// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const oneLine = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// Validates the optional fields of a create or update body. Returns
// { ok: true, values } with only the fields that were sent, or { ok: false, error }.
export function checkFlagBody(body) {
  const values = {};
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") return { ok: false, error: "invalid_flag" };
    values.enabled = body.enabled;
  }
  for (const f of ["descriptionAr", "descriptionEn"]) {
    if (body[f] === undefined) continue;
    if (typeof body[f] !== "string" || body[f].length > 240) return { ok: false, error: "invalid_description" };
    values[f] = oneLine(body[f], 240);
  }
  if (body.roles !== undefined) {
    if (!Array.isArray(body.roles) || body.roles.length > FLAG_ROLES.length || body.roles.some((r) => !FLAG_ROLES.includes(r)))
      return { ok: false, error: "invalid_roles" };
    values.roles = JSON.stringify(FLAG_ROLES.filter((r) => body.roles.includes(r)));
  }
  if (body.rolloutPercent !== undefined) {
    const n = body.rolloutPercent;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 100) return { ok: false, error: "invalid_percent" };
    values.rolloutPercent = n;
  }
  return { ok: true, values };
}
