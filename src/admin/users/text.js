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
  reason_required: ["اكتب سببًا من 10 أحرف على الأقل.", "Write a reason of at least 10 characters."],
  target_mfa_not_enabled: ["هذا المستخدم لم يفعّل التحقق بخطوتين، فلا شيء لإعادة تعيينه.", "This user has not turned on two-step sign-in, so there is nothing to reset."],
  already_banned: ["هذا الحساب محظور بالفعل.", "This account is already banned."],
  not_banned: ["هذا الحساب غير محظور.", "This account is not banned."],
  not_restorable: ["لا يمكن استعادة هذا الحساب. إما أنه غير محذوف أو أنه مُحي نهائيًا.", "This account cannot be restored. It is either not deleted or already erased for good."],
  not_deleted: ["احذف الحساب حذفًا مؤقتًا أولًا، ثم يمكن محوه نهائيًا.", "Delete the account first. Only a deleted account can be erased for good."],
  already_purged: ["هذا الحساب مُحي نهائيًا بالفعل.", "This account is already erased for good."],
  account_not_active: ["الحساب غير نشط، فلا يمكن الدخول بصفته.", "The account is not active, so you cannot sign in as this user."],
  impersonation_read_only: [
    "أنت تشاهد الموقع بصفة عضو في وضع القراءة فقط. لا يمكن حفظ أي تغيير. اضغط «خروج» للعودة إلى حسابك.",
    "You are viewing the site as a member in read-only mode, so nothing can be saved. Press Exit to return to your own account.",
  ],
  approval_not_found: ["لم نجد طلب الموافقة. اطلب موافقة جديدة.", "We could not find that approval request. Ask for a new approval."],
  approval_pending: ["ما زال الطلب ينتظر مديرًا عامًا ثانيًا ليوافق عليه.", "The request is still waiting for a second super admin to approve it."],
  approval_not_approved: ["لم تتم الموافقة على الطلب. اطلب موافقة جديدة.", "The request was not approved. Ask for a new approval."],
  approval_expired: ["انتهت صلاحية الموافقة (ساعة واحدة). اطلب موافقة جديدة.", "The approval expired (it lasts one hour). Ask for a new approval."],
  approval_mismatch: ["الموافقة مرتبطة بإجراء آخر. اطلب موافقة جديدة.", "That approval belongs to a different action. Ask for a new approval."],
  approval_used: ["استُخدمت هذه الموافقة من قبل. اطلب موافقة جديدة.", "That approval was already used. Ask for a new approval."],
  request_already_pending: ["يوجد طلب موافقة معلّق لهذا الإجراء. انتظر قرار المدير العام الثاني.", "An approval request for this action is already waiting for a second super admin."],
  request_review_pending: ["يوجد طلب سابق يحتاج مراجعة. افتح صفحة الموافقات.", "An earlier request still needs review. Open the approvals page."],
  confirm_count_mismatch: ["العدد الذي كتبته لا يطابق عدد المختارين. لم يتغير شيء.", "The number you typed does not match the number of selected users. Nothing was changed."],
  bulk_limit: ["الحد الأقصى 100 مستخدم في كل مرة لإضافة وسم.", "You can tag at most 100 users at a time."],
  paid_plan_requires_comp_approval: ["الخطط المدفوعة لا تُمنح بالجملة. اختر خطة مجانية.", "Paid plans cannot be given in bulk. Choose a free plan."],
  dry_run_required: ["شغّل الفحص التجريبي أولًا.", "Run the practice check first."],
  dry_run_invalid: ["انتهى الفحص التجريبي أو تغيّر الملف. افحص الملف مرة أخرى.", "The practice check expired or the file changed. Check the file again."],
  file_too_large: ["الملف أكبر من 1 ميغابايت.", "The file is larger than 1 MB."],
  csv_required: ["اختر ملف CSV أولًا.", "Choose a CSV file first."],
  malformed_csv: ["تعذّرت قراءة الملف. تأكد أن علامات الاقتباس مغلقة.", "The file could not be read. Check that every quote is closed."],
  empty_file: ["الملف فارغ.", "The file is empty."],
  invalid_header: ["صف العناوين غير صحيح. الأعمدة المسموحة: name, email, username, phone, persona, language, communities, plan. العمودان name و email مطلوبان.", "The header row is not valid. Allowed columns: name, email, username, phone, persona, language, communities, plan. name and email are required."],
  too_many_rows: ["عدد الصفوف أكبر من الحد المسموح.", "There are more rows than the limit allows."],
  invalid_ids: ["الاختيار غير صالح أو أكبر من 1000 مستخدم.", "The selection is not valid or is larger than 1000 users."],
  unknown_users: ["بعض المختارين لم يعودوا موجودين. حدّث الصفحة.", "Some selected users no longer exist. Reload the page."],
  step_up_unavailable: ["التأكيد بالرمز غير متاح الآن.", "Code confirmation is not available right now."],
};

// Row problems in the CSV practice check.
const ROW_ERR = {
  invalid_name: ["الاسم غير صالح", "Invalid name"],
  invalid_email: ["بريد غير صالح", "Invalid email"],
  email_taken: ["البريد مستخدم", "Email already used"],
  duplicate_email_in_file: ["البريد مكرر في الملف", "Email repeated in the file"],
  invalid_username: ["اسم مستخدم غير صالح", "Invalid username"],
  username_taken: ["اسم المستخدم محجوز", "Username taken"],
  duplicate_username_in_file: ["اسم المستخدم مكرر في الملف", "Username repeated in the file"],
  invalid_phone: ["هاتف غير صالح", "Invalid phone"],
  invalid_persona: ["مسار غير صالح", "Invalid persona"],
  invalid_language: ["لغة غير صالحة", "Invalid language"],
  unknown_community: ["مجتمع غير معروف", "Unknown community"],
  unknown_plan: ["خطة غير معروفة", "Unknown plan"],
  paid_plan_not_allowed: ["الخطة مدفوعة", "Plan is not free"],
  email_or_username_taken: ["البريد أو اسم المستخدم مستخدم", "Email or username taken"],
};
export const rowErrLabel = (code, L) => (Object.hasOwn(ROW_ERR, code) ? L(ROW_ERR[code][0], ROW_ERR[code][1]) : code);

// Two-person approvals live on the billing approvals page.
// Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII, so a typed count typed on an
// Arabic keyboard or copied from an Arabic page is read the same as 123.
export function toAsciiDigits(s) {
  return String(s ?? "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
}
// The count to send as confirmCount: a Number when the text is all digits, else the text.
export function typedCount(s) {
  const t = toAsciiDigits(s).trim();
  return /^\d+$/.test(t) ? Number(t) : t;
}

export const APPROVALS_PATH = "/admin/billing/approvals";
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
