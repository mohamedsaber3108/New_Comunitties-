// Small helpers for the billing admin pages: the API call, number and date
// formatting per language, and the words for server error codes.
const API = "/api/v1/admin";

export async function billingApi(path, options = {}) {
  const { headers, ...rest } = options;
  const r = await fetch(API + path, {
    credentials: "same-origin",
    ...rest,
    headers: { "Content-Type": "application/json", ...headers },
  });
  const json = await r.json().catch(() => ({}));
  if (r.status === 401 && json.error === "session_ended") window.dispatchEvent(new Event("usam:session-ended"));
  if (!r.ok) throw Object.assign(new Error(json.error || "request_failed"), { body: json, status: r.status });
  return json;
}

export const post = (path, body) => billingApi(path, { method: "POST", body: JSON.stringify(body || {}) });

export const query = (obj) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== "" && v !== undefined && v !== null) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

const locale = (lang) => (lang === "ar" ? "ar-EG" : "en-US");
export const fmtNum = (n, lang) => new Intl.NumberFormat(locale(lang)).format(Number(n) || 0);
export const fmtEgp = (n, lang) =>
  new Intl.NumberFormat(locale(lang), { style: "currency", currency: "EGP", maximumFractionDigits: 0 }).format(Number(n) || 0);
export const fmtDate = (d, lang) =>
  d ? new Intl.DateTimeFormat(locale(lang), { dateStyle: "medium" }).format(new Date(d)) : "—";

// Plain words for the error codes these routes return.
export function errorText(L, code) {
  const map = {
    reason_required: L("اكتب سببًا من 10 أحرف على الأقل.", "Write a reason of at least 10 characters."),
    invalid_days: L("عدد الأيام يجب أن يكون بين 1 و366.", "Days must be between 1 and 366."),
    invalid_months: L("عدد الأشهر يجب أن يكون بين 1 و36.", "Months must be between 1 and 36."),
    invalid_user: L("اختر عضوًا.", "Choose a member."),
    invalid_plan: L("بيانات الخطة غير صحيحة. الاسم حرفان على الأقل.", "The plan is not valid. Names need at least 2 characters."),
    invalid_plan_code: L("رمز الخطة: 2 إلى 32 حرفًا إنجليزيًا صغيرًا أو أرقامًا أو - أو _.", "Plan code: 2 to 32 characters, a-z, 0-9, - or _."),
    plan_exists: L("رمز الخطة مستخدم بالفعل.", "That plan code is already used."),
    plan_already_archived: L("الخطة مؤرشفة بالفعل.", "The plan is already archived."),
    plan_not_archived: L("الخطة ليست مؤرشفة.", "The plan is not archived."),
    subscription_not_extendable: L("لا يمكن تمديد هذا الاشتراك.", "This subscription cannot be extended."),
    subscription_not_cancelable: L("لا يمكن إلغاء هذا الاشتراك.", "This subscription cannot be canceled."),
    request_already_pending: L("يوجد طلب موافقة معلق لهذا العضو.", "An approval request is already pending for this member."),
    request_review_pending: L("يوجد طلب قيد المراجعة لهذا العضو.", "A request is already under review for this member."),
    user_not_found: L("العضو غير موجود.", "Member not found."),
    export_too_large: L("النتائج كبيرة جدًا للتصدير. ضيّق الفلاتر.", "Too many rows to export. Narrow the filters."),
    range_too_long: L("المدة أطول من سنتين.", "The range is longer than two years."),
    invalid_date: L("تاريخ غير صحيح.", "Invalid date."),
    forbidden: L("ليس لديك صلاحية.", "You do not have permission."),
    rate_limited: L("طلبات كثيرة. انتظر قليلًا.", "Too many requests. Wait a little."),
  };
  return map[code] || L("تعذر إتمام الطلب. حاول مرة أخرى.", "The request failed. Try again.");
}
