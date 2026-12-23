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
    email_channel_disabled: L("قناة البريد معطلة حتى يُختار مزود البريد.", "The email channel is off until an email provider is chosen."),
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

export const fmtWhen = (d, lang) => (d ? new Date(d).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB") : "—");
export const fmtNum = (n, lang) => new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-US").format(Number(n) || 0);
export const BASE = "/admin/growth/broadcasts";
