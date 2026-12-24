// Helpers for the admin ops pages: error words, date and size formats, and
// file downloads that go through fetch (so a step-up body can be posted).
import { errorText as billingErrorText } from "../billing/api.js";

export { billingApi as opsApi, post, query, fmtNum } from "../billing/api.js";

const locale = (lang) => (lang === "ar" ? "ar-EG" : "en-US");
export const fmtDateTime = (d, lang) =>
  d ? new Intl.DateTimeFormat(locale(lang), { dateStyle: "medium", timeStyle: "short" }).format(new Date(d)) : "—";

export function fmtSize(bytes, lang) {
  const n = Number(bytes) || 0;
  const f = (v) => new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 1 }).format(v);
  if (n >= 1024 ** 3) return `${f(n / 1024 ** 3)} GB`;
  if (n >= 1024 ** 2) return `${f(n / 1024 ** 2)} MB`;
  if (n >= 1024) return `${f(n / 1024)} KB`;
  return `${f(n)} B`;
}

// "Every 15 min", "Every 24 h".
export function everyText(L, lang, ms) {
  const n = (v) => new Intl.NumberFormat(locale(lang)).format(v);
  const m = Math.round(ms / 60000);
  if (m < 60) return L(`كل ${n(m)} دقيقة`, `Every ${n(m)} min`);
  const h = Math.round(m / 60);
  return L(`كل ${n(h)} ساعة`, `Every ${n(h)} h`);
}

// Explicit table roles, applied by spreading. The mobile card layout (display: block)
// makes browsers drop the native table semantics; these roles put them back.
export const ARIA = { table: { role: "table" }, rowgroup: { role: "rowgroup" }, row: { role: "row" }, head: { role: "columnheader" }, cell: { role: "cell" } };

export function opsError(L, code) {
  const map = {
    invalid_credentials: L("كلمة المرور غير صحيحة.", "The password is not correct."),
    invalid_mfa_code: L("رمز التحقق غير صحيح.", "The verification code is not correct."),
    mfa_required: L(
      "هذا الإجراء يتطلب تفعيل التحقق بخطوتين في حسابك. كلمة المرور وحدها لا تكفي لتنزيل نسخة من قاعدة البيانات أو طلب استعادتها. فعّله من إعدادات الحساب ثم أعد المحاولة.",
      "This action needs two-step verification turned on for your account. A password alone is not enough to download a database backup or request a restore. Turn it on in your account settings, then try again.",
    ),
    mfa_not_enabled: L("فعّل التحقق بخطوتين في حسابك أولًا.", "Turn on two-step verification on your account first."),
    super_admin_required: L("هذا الإجراء للمدير العام فقط.", "Only a super admin can do this."),
    backup_running: L("نسخة احتياطية قيد التنفيذ الآن. انتظر انتهاءها.", "A backup is already running. Wait for it to finish."),
    job_running: L("هذه المهمة قيد التشغيل الآن.", "This job is running now."),
    job_not_allowed: L("لا يمكن تشغيل هذه المهمة يدويًا.", "This job cannot be run by hand."),
    job_failed: L("فشلت المهمة. راجع سجل الأخطاء.", "The job failed. Check the error log."),
    not_found: L("النسخة غير موجودة.", "That backup was not found."),
    request_already_pending: L("يوجد طلب استعادة معلق لهذه النسخة.", "A restore request is already pending for this backup."),
    reason_required: L("اكتب سببًا من 10 أحرف على الأقل.", "Write a reason of at least 10 characters."),
    invalid_date_range: L("اختر تاريخ بداية ونهاية صحيحين.", "Pick a valid start and end date."),
    range_too_long_90: L("المدة أطول من 90 يومًا.", "The range is longer than 90 days."),
    export_too_large: L("عدد الصفوف كبير. قلّل المدة.", "Too many rows. Choose a shorter range."),
    too_many_requests: L("طلبات كثيرة. انتظر قليلًا.", "Too many requests. Wait a little."),
    invalid_period: L("الفترة غير صحيحة.", "Invalid period."),
  };
  return map[code] || billingErrorText(L, code);
}

// POSTs `payload` and saves the reply as a file. Throws Error(code) on a JSON error.
export async function downloadPost(path, payload, fallbackName) {
  const r = await fetch(`/api/v1/admin${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
  });
  if (!r.ok) {
    const json = await r.json().catch(() => ({}));
    if (r.status === 401 && json.error === "session_ended") window.dispatchEvent(new Event("usam:session-ended"));
    throw Object.assign(new Error(json.error || "request_failed"), { status: r.status });
  }
  const blob = await r.blob();
  const m = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = m ? m[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
