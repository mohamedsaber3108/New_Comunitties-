/* eslint-disable react/prop-types */
// Shared pieces of the broadcast admin pages: bridge dependencies, error words,
// the status chip and date format. Shared components (Loadable, useData, toasts,
// Dialog) come from the admin bridge, not copies.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useKit } from "../communities/kit.jsx";
import "./broadcasts.css";

export { ConfirmDialog, BackLink, Pager } from "../communities/kit.jsx";

export function useBc() {
  const kit = useKit();
  const { L, setToast } = kit;
  const fail = (e) => setToast({ kind: "error", text: errorText(L, e?.message) });
  return { ...kit, fail };
}

export function errorText(L, code) {
  const map = {
    invalid_segment: L("الفلاتر غير صالحة.", "The filters are not valid."),
    invalid_name: L("الاسم من حرفين على الأقل.", "Give a name of at least 2 characters."),
    invalid_body: L("النص مطلوب بنص عادي فقط، ويقبل {{name}} فقط كعنصر نائب.", "A body is required. Plain text only; {{name}} is the only placeholder."),
    invalid_subject: L("العنوان نص عادي فقط، ويقبل {{name}} فقط كعنصر نائب.", "The subject must be plain text; {{name}} is the only placeholder."),
    invalid_channel: L("القناة غير صالحة.", "Invalid channel."),
    invalid_schedule: L("اختر وقتًا بعد دقيقة من الآن وخلال سنة.", "Pick a time at least a minute from now and within a year."),
    unknown_template: L("القالب غير موجود.", "That template was not found."),
    email_channel_disabled: L("قناة البريد معطلة. اطلب من المالك تفعيل إرسال البريد.", "The email channel is off. Ask the owner to enable email sending."),
    typed_count_required: L("اكتب عدد المستلمين كما هو معروض للتأكيد.", "Type the recipient count exactly as shown to confirm."),
    schedule_time_required: L("اختر وقت الإرسال.", "Pick the time to send."),
    no_recipients: L("لا يوجد مستلمون في هذه الشريحة.", "No members match this segment."),
    confirm_count_mismatch: L("تغير عدد المستلمين. راجع الرقم وأكّد من جديد.", "The recipient count changed. Check the number and confirm again."),
    daily_cap_exceeded: L("تجاوز الحد اليومي للإرسال.", "This goes over the daily sending limit."),
    reason_required: L("اكتب سببًا من 10 أحرف على الأقل.", "Write a reason of at least 10 characters."),
    request_already_pending: L("يوجد طلب موافقة معلق لهذه الرسالة.", "An approval request is already pending for this broadcast."),
    approval_pending: L("بانتظار موافقة مدير آخر.", "Waiting for a second admin to approve."),
    approval_mismatch: L("تغير المحتوى بعد الموافقة. اطلب موافقة جديدة.", "The content changed after approval. Request a new approval."),
    approval_expired: L("انتهت صلاحية الموافقة. اطلب موافقة جديدة.", "The approval expired. Request a new one."),
    approval_used: L("استُخدمت هذه الموافقة من قبل.", "This approval was already used."),
    approval_not_approved: L("رُفض الطلب.", "The request was not approved."),
    invalid_state: L("حالة الرسالة لا تسمح بهذا الإجراء.", "Its state does not allow this."),
    state_changed: L("تغيرت حالة الرسالة.", "Its state changed."),
    not_found: L("غير موجود.", "Not found."),
    forbidden: L("ليس لديك صلاحية.", "You do not have permission."),
    rate_limited: L("طلبات كثيرة. انتظر قليلًا.", "Too many requests. Wait a little."),
  };
  return map[code] || L("تعذر إتمام الطلب. حاول مرة أخرى.", "The request failed. Try again.");
}

const STATUS = {
  draft: ["مسودة", "Draft"],
  scheduled: ["مجدولة", "Scheduled"],
  sending: ["قيد الإرسال", "Sending"],
  sent: ["أُرسلت", "Sent"],
  canceled: ["ملغاة", "Canceled"],
};
export const statusName = (L, s) => (STATUS[s] ? L(...STATUS[s]) : s);
export const channelName = (L, c) => (c === "email" ? L("البريد", "Email") : L("داخل التطبيق", "In-app"));
export function StatusChip({ status }) {
  const { L } = useBc();
  return <span className={`comm-badge bc-status bc-status-${status}`}>{statusName(L, status)}</span>;
}

// One number policy for the admin pages (same as Users): Latin digits in both
// languages, so a figure can be typed, copied and compared as shown.
export const fmtWhen = (d, lang) => (d ? new Date(d).toLocaleString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB") : "—");
export const fmtNum = (n) => new Intl.NumberFormat("en-US").format(Number(n) || 0);
export const BASE = "/admin/growth/broadcasts";

// Typed numbers: Arabic-Indic (٠-٩) and Persian (۰-۹) digits become ASCII, and
// spaces and thousands separators are dropped, before comparing or Number().
export function normDigits(v) {
  return String(v ?? "")
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\s,\u066c\u060c\u200e\u200f]/g, "");
}

const ACTIONS = {
  broadcast_create: ["أُنشئت المسودة", "Draft created"],
  broadcast_update: ["عُدّلت المسودة", "Draft edited"],
  broadcast_delete: ["حُذفت المسودة", "Draft deleted"],
  broadcast_test_send: ["أُرسل اختبار لمنشئها", "Test sent to its creator"],
  broadcast_schedule: ["جُدولت", "Scheduled"],
  broadcast_send: ["بدأ الإرسال", "Sent now"],
  broadcast_cancel: ["أُلغيت", "Canceled"],
  broadcast_started: ["بدأ الإرسال المجدول", "Scheduled send started"],
  broadcast_recipients_materialized: ["حُدد المستلمون", "Recipients selected"],
  broadcast_batch: ["أُرسلت دفعة", "Batch delivered"],
  broadcast_completed: ["اكتمل الإرسال", "Completed"],
  broadcast_recovered: ["استُؤنف بعد انقطاع", "Resumed after an interruption"],
  broadcast_refused: ["أُوقفت قبل الإرسال", "Stopped before sending"],
  request_send_broadcast: ["طُلبت الموافقة", "Approval requested"],
  approve_request: ["تمت الموافقة", "Approved"],
  reject_request: ["رُفض الطلب", "Request rejected"],
};
export const actionName = (L, a) => (ACTIONS[a] ? L(...ACTIONS[a]) : a);
