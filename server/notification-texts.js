// Notification sentences in both languages.
//
// A call site passes { t: "<template>", ...values } to notify(). The row keeps
// that object in Notification.data, so the reader gets the sentence in the
// language the site is in now, not the one it was written in. `text` keeps the
// English sentence: rows written before this file have only `text`.

const STATUS = {
  pending: ["قيد المراجعة", "pending"],
  approved: ["مقبول", "approved"],
  accepted: ["مقبول", "accepted"],
  declined: ["مرفوض", "declined"],
  rejected: ["مرفوض", "rejected"],
  published: ["منشور", "published"],
  suspended: ["موقوف", "suspended"],
  archived: ["مؤرشف", "archived"],
  cancelled: ["ملغى", "cancelled"],
  completed: ["مكتمل", "completed"],
  active: ["نشط", "active"],
  reviewing: ["قيد المراجعة", "in review"],
  contacted: ["تم التواصل", "contacted"],
  waitlisted: ["على قائمة الانتظار", "on the waiting list"],
};
const status = (s, i) => STATUS[s]?.[i] ?? String(s ?? "").replaceAll("_", " ");
const st = (s) => [status(s, 0), status(s, 1)];
const where = (d) => [d.communityAr ? ` في ${d.communityAr}` : "", d.communityEn ? ` (${d.communityEn})` : ""];
const RESTRICTION = { ban: ["الحظر", "ban"], mute: ["الكتم", "mute"] };
const kindOf = (k) => RESTRICTION[k] || ["الإجراء", String(k)];

// template -> (values) => [Arabic, English]
export const TEMPLATES = {
  trial_started: () => ["بدأت تجربتك المجانية في USAM Communities", "Your free trial has started"],
  plan_updated: () => ["تم تحديث خطتك في USAM Communities", "Your USAM Communities plan was updated"],
  plan_extended: () => ["تم تمديد خطتك في USAM Communities", "Your USAM Communities plan was extended"],
  plan_canceled: () => ["تم إلغاء خطتك في USAM Communities", "Your USAM Communities plan was canceled"],
  membership_active: () => ["اشتراكك في USAM Communities نشط الآن", "Your USAM Communities subscription is active"],
  membership_ended: () => ["انتهى اشتراكك في USAM Communities", "Your USAM Communities subscription has ended"],
  membership_ending: () => ["اشتراكك في USAM Communities ينتهي قريبًا", "Your USAM Communities subscription ends soon"],
  payment_review: (d) => [
    `الدفعة ${d.id} تحتاج مراجعة (${d.code}). راجع البنك وردّ المبلغ عند الحاجة.`,
    `Payment ${d.id} needs review (${d.code}). Check the bank and refund if needed.`,
  ],
  perk_received: (d) => [`وصلنا طلبك لميزة ${d.provider}`, `Your ${d.provider} perk application was received`],
  perk_status: (d) => {
    const [ar, en] = st(d.status);
    return [`طلب ميزة ${d.provider || ""}: ${ar}`.replace("  ", " "), `${d.provider || "Perk"} application: ${en}`];
  },
  comment: (d) => [`علّق ${d.name} على منشورك`, `${d.name} commented on your post`],
  reply: (d) => [`ردّ ${d.name} على تعليقك`, `${d.name} replied to your comment`],
  mention: (d) =>
    d.place === "comment"
      ? [`أشار إليك ${d.name} في تعليق`, `${d.name} mentioned you in a comment`]
      : [`أشار إليك ${d.name} في منشور`, `${d.name} mentioned you in a post`],
  follow: (d) => [`بدأ ${d.name} متابعتك`, `${d.name} followed your profile`],
  message: (d) => [`رسالة جديدة من ${d.name}`, `New message from ${d.name}`],
  referral: () => ["انضم عضو جديد عبر رابط دعوتك", "A new member joined with your invite link"],
  event_ticket: (d) => [`تم تأكيد تذكرتك لفعالية ${d.title}`, `Your ticket for ${d.title} is confirmed`],
  event_place: () => ["أصبح لك مكان متاح في فعاليتك", "A place is now available for your event"],
  event_cancelled: (d) => [`أُلغيت فعالية ${d.title}`, `${d.title} was cancelled`],
  mentor_request: (d) => [`طلب ${d.name} إرشادًا منك`, `${d.name} requested mentorship`],
  mentor_response: (d) => {
    const [ar, en] = st(d.status);
    return [`طلب الإرشاد الخاص بك: ${ar}`, `Your mentorship request was ${en}`];
  },
  mentor_published: () => ["ملفك كمرشد منشور الآن", "Your mentor profile is now published"],
  submission_reviewed: () => ["تمت مراجعة مشاركتك في التحدي", "Your challenge submission was reviewed"],
  org_added: (d) => [`تمت إضافتك إلى ${d.name}`, `You were added to ${d.name}`],
  org_removed: (d) => [`تمت إزالتك من ${d.name}`, `You were removed from ${d.name}`],
  org_status: (d) => {
    const [ar, en] = st(d.status);
    return [`مؤسسة ${d.name}: ${ar}`, `Organization ${d.name}: ${en}`];
  },
  group_status: (d) => {
    const [ar, en] = st(d.status);
    return [`طلب المجموعة الخاص بك: ${ar}`, `Your group request was ${en}`];
  },
  room_status: (d) => {
    const [ar, en] = st(d.status);
    return [`طلب الغرفة الخاص بك: ${ar}`, `Your room application was ${en}`];
  },
  partnership_status: (d) => {
    const [ar, en] = st(d.status);
    return [`حالة الشراكة: ${ar}`, `Partnership status: ${en}`];
  },
  passkey_added: () => ["أُضيف مفتاح مرور إلى حسابك", "A passkey was added to your account"],
  passkey_removed: () => ["أُزيل مفتاح مرور من حسابك", "A passkey was removed from your account"],
  restricted: (d) => {
    const [ar, en] = where(d);
    return [
      `${d.kind === "ban" ? "تم حظرك" : "تم كتمك"}${ar}${d.until ? ` حتى ${d.until}` : ""}. يمكنك الاعتراض من الإعدادات. السبب: ${d.reason}`,
      `${d.kind === "ban" ? "You were banned" : "You were muted"}${en}${d.until ? ` until ${d.until}` : ""}. You can appeal in Settings. Reason: ${d.reason}`,
    ];
  },
  restriction_lifted: (d) => [`رُفع عنك ${kindOf(d.kind)[0]}. ${d.note}`, `Your ${kindOf(d.kind)[1]} was lifted. ${d.note}`],
  appeal_accepted: (d) => [`قُبل اعتراضك. ${d.note}`, `Your appeal was accepted. ${d.note}`],
  appeal_refused: (d) => [
    `راجعنا اعتراضك، و${kindOf(d.kind)[0]} مستمر. ${d.note}`,
    `Your appeal was reviewed and the ${kindOf(d.kind)[1]} stays. ${d.note}`,
  ],
};

const MAX = 240;
const fit = (s) => (s.length > MAX ? Array.from(s.slice(0, MAX - 1)).slice(0, -1).join("") + "…" : s);

// A plain string (words a person wrote, such as a staff reply) is the same in
// both languages.
export function render(note) {
  if (note && typeof note === "object") {
    const make = TEMPLATES[note.t];
    if (!make) throw new Error(`unknown notification template: ${note.t}`);
    const [ar, en] = make(note);
    return { ar: fit(ar), en: fit(en), text: fit(en), data: JSON.stringify(note) };
  }
  const text = fit(String(note ?? ""));
  return { ar: text, en: text, text, data: null };
}

// The columns of a Notification row written without notify().
export const rowFields = (note) => {
  const { text, data } = render(note);
  return { text, data };
};

// Both sentences of a stored row. Rows without data (old ones) keep their text.
export function rowTexts(row) {
  try {
    if (row.data) {
      const { ar, en } = render(JSON.parse(row.data));
      return { textAr: ar, textEn: en };
    }
  } catch {
    // An unreadable row still shows the saved sentence.
  }
  return { textAr: row.text, textEn: row.text };
}
export const textIn = (row, language) => rowTexts(row)[language === "en" ? "textEn" : "textAr"];
