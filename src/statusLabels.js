// Status words members read. Raw database words never reach the page.
const LABELS = {
  pending: ["قيد المراجعة", "Under review"],
  submitted: ["بانتظار المراجعة", "Waiting for review"],
  reviewing: ["قيد المراجعة", "Under review"],
  reviewed: ["تمت المراجعة", "Reviewed"],
  accepted: ["مقبول", "Accepted"],
  approved: ["مقبول", "Approved"],
  declined: ["مرفوض", "Declined"],
  rejected: ["غير مقبول", "Not accepted"],
  cancelled: ["ملغي", "Cancelled"],
  completed: ["مكتمل", "Completed"],
  active: ["عضو", "Member"],
  left: ["غادرت", "Left"],
  removed: ["تمت الإزالة", "Removed"],
  published: ["منشور", "Published"],
  draft: ["مسودة", "Draft"],
  suspended: ["موقوف", "Suspended"],
  archived: ["مؤرشف", "Archived"],
  contacted: ["تم التواصل", "Contacted"],
  waitlisted: ["قائمة انتظار", "Waitlist"],
};
export const STATUS_KEYS = Object.keys(LABELS);
export const statusLabel = (status, L) => (LABELS[status] ? L(...LABELS[status]) : L("قيد المتابعة", "In progress"));
