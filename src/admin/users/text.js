// Shared words and helpers for the admin Users pages (AR + EN).
import { errorText } from "../../errorText.js";

export const ROLES = ["member", "moderator", "admin", "super_admin"];
export const STAFF_ROLES = ["moderator", "admin", "super_admin"];
export const PERSONAS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];
export const STATUSES = ["active", "suspended"];

const ROLE_TEXT = {
  member: ["عضو", "Member"],
  moderator: ["مشرف محتوى", "Moderator"],
  admin: ["مدير", "Admin"],
  super_admin: ["مدير عام", "Super admin"],
};
const PERSONA_TEXT = {
  launchpad: ["منصة الانطلاق", "Launchpad"],
  freelancespace: ["مساحة المستقلين", "Freelance space"],
  hrconnect: ["الموارد البشرية", "HR connect"],
  studentzone: ["منطقة الطلاب", "Student zone"],
};
const STATUS_TEXT = {
  active: ["نشط", "Active"],
  suspended: ["موقوف", "Suspended"],
  deleted: ["محذوف", "Deleted"],
};
const pick = (table, key, L) => (table[key] ? L(table[key][0], table[key][1]) : key || "");
export const roleLabel = (k, L) => pick(ROLE_TEXT, k, L);
export const personaLabel = (k, L) => pick(PERSONA_TEXT, k, L);
export const statusLabel = (k, L) => pick(STATUS_TEXT, k, L);

// Server codes this area can return, as plain sentences. Anything else goes
// through the site-wide errorText().
const ERR = {
  last_super_admin: [
    "هذا آخر مدير عام نشط. لا يمكن تغيير دوره أو إيقافه. عيّن مديرًا عامًا آخر أولًا.",
    "This is the last active super admin. Their role cannot be changed and they cannot be suspended. Make another super admin first.",
  ],
  super_admin_required: ["هذا الإجراء للمدير العام فقط.", "Only a super admin can do this."],
  email_taken: ["هذا البريد مستخدم لحساب آخر.", "Another account already uses this email."],
  username_taken: ["اسم المستخدم هذا محجوز.", "That username is taken."],
  cannot_modify_self: ["لا يمكنك تنفيذ هذا الإجراء على حسابك.", "You cannot do this to your own account."],
  already_verified: ["البريد موثّق بالفعل.", "The email is already verified."],
  not_password_account: [
    "هذا الحساب يدخل عبر مزوّد خارجي ولا يملك كلمة مرور.",
    "This account signs in with an outside provider and has no password.",
  ],
  account_deleted: ["هذا الحساب محذوف.", "This account was deleted."],
  nothing_to_update: ["لا توجد تغييرات للحفظ.", "There is nothing to save."],
  unknown_field: ["حقل غير مسموح به.", "That field is not allowed."],
  invalid_name: ["الاسم قصير أو طويل جدًا (من 2 إلى 100 حرف).", "The name must be 2 to 100 characters."],
  invalid_email: ["البريد الإلكتروني غير صحيح.", "The email address is not valid."],
  invalid_username: ["اسم المستخدم: 3 إلى 30 حرفًا إنجليزيًا صغيرًا أو أرقامًا أو _.", "Username: 3 to 30 lowercase letters, digits or _."],
  invalid_phone: ["رقم الهاتف غير صحيح.", "The phone number is not valid."],
  unknown_community: ["مجتمع غير موجود.", "That community does not exist."],
  unknown_plan: ["خطة غير موجودة.", "That plan does not exist."],
  unknown_tag: ["وسم غير موجود.", "That tag does not exist."],
};
export function errMsg(code, L, lang) {
  const c = typeof code === "string" ? code : "request_failed";
  if (Object.hasOwn(ERR, c)) return L(ERR[c][0], ERR[c][1]);
  return errorText(c, lang);
}

export const fmtDate = (v, lang, withTime = true) => {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  const loc = lang === "ar" ? "ar-EG" : "en-GB";
  return withTime ? d.toLocaleString(loc, { dateStyle: "medium", timeStyle: "short" }) : d.toLocaleDateString(loc, { dateStyle: "medium" });
};

// Display-only masking for the list when the viewer is not a super admin.
export function maskEmail(e) {
  if (!e || !e.includes("@") || e.includes("***")) return e || "";
  const [local, domain] = e.split("@");
  const dot = domain.lastIndexOf(".");
  return `${local.slice(0, 1)}***@${domain.slice(0, 1)}***${dot > 0 ? domain.slice(dot) : ""}`;
}

// Saved filter presets (spec item 6) live in this browser only. No server
// endpoint exists for them yet.
const PRESET_KEY = "usam-admin-user-presets";
export function loadPresets() {
  try {
    const v = JSON.parse(window.localStorage.getItem(PRESET_KEY) || "[]");
    return Array.isArray(v) ? v.filter((p) => p && typeof p.name === "string" && p.filters && typeof p.filters === "object").slice(0, 30) : [];
  } catch {
    return [];
  }
}
export function savePresets(list) {
  try {
    window.localStorage.setItem(PRESET_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    /* storage full or blocked: the presets simply are not kept */
  }
}
