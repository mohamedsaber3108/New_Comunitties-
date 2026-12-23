// Action definitions for the user detail page.
//
// EXTENSION POINT: the detail page renders every entry of USER_ACTIONS that
// passes its `visible` test, so a new action is one more object here, with no
// change to the page. The destructive actions (reset MFA, ban, delete, restore,
// purge, impersonate) call server/routes/admin-user-actions.js; see "Sensitive
// actions" at the end of the list for the extra fields they use.
//
// Shape:
//   key        unique id, also used as the test id (data-testid="user-action-<key>")
//   ar, en     button label
//   doneAr/En  success sentence
//   visible    (profile, viewer) => boolean
//   confirm    optional { ar, en } question; a dialog is shown first
//   reason     true to ask for a reason (optional text) in the dialog
//   run        (api, profile, extra) => Promise; extra = { reason }

const post = (suffix) => (api, p) => api(`/admin/users/${p.id}/${suffix}`, { method: "POST", body: "{}" });
const isStaffTarget = (p) => p.role === "admin" || p.role === "super_admin";
// The server refuses these for admins; hide the button instead of showing a dead end.
const canTouch = (p, viewer) => p.id !== viewer.id && !p.isDeleted && (!isStaffTarget(p) || viewer.role === "super_admin");

// The sensitive routes treat every non-member as staff (moderator too).
const isStaffAny = (p) => p.role !== "member";
const canTouchAny = (p, viewer) => p.id !== viewer.id && !p.isDeleted && (!isStaffAny(p) || viewer.role === "super_admin");
// Body for the sensitive routes: reason, step-up (password + code) and the approval id.
const post2 = (api, p, suffix, x = {}) =>
  api(`/admin/users/${p.id}/${suffix}`, {
    method: "POST",
    body: JSON.stringify({
      reason: x.reason || "",
      ...(x.password ? { password: x.password, code: x.code || "" } : {}),
      ...(x.approvalId ? { approvalId: x.approvalId } : {}),
    }),
  });
// True when a server answer is "request created, waiting for a second super admin".
export const isPendingApproval = (r) => !!r && r.ok !== true && typeof r.id === "string" && r.status === "pending";
export const needsApproval = (def, profile) => (typeof def.approval === "function" ? def.approval(profile) : !!def.approval);

export const USER_ACTIONS = [
  {
    key: "verify-email",
    ar: "توثيق البريد",
    en: "Mark email verified",
    doneAr: "تم توثيق البريد.",
    doneEn: "Email marked as verified.",
    visible: (p, v) => canTouch(p, v) && !p.emailVerified,
    run: post("verify-email"),
  },
  {
    key: "resend-verification",
    ar: "إعادة إرسال رابط التوثيق",
    en: "Resend verification",
    doneAr: "أُرسل رابط التوثيق.",
    doneEn: "Verification email queued.",
    visible: (p, v) => canTouch(p, v) && !p.emailVerified,
    run: post("resend-verification"),
  },
  {
    key: "send-reset-link",
    ar: "إرسال رابط إعادة كلمة المرور",
    en: "Send password reset link",
    doneAr: "أُرسل رابط إعادة كلمة المرور.",
    doneEn: "Password reset link queued.",
    visible: (p, v) => canTouch(p, v) && p.authProvider === "password",
    confirm: { ar: "سيصل رابط إعادة كلمة المرور إلى بريد المستخدم. متابعة؟", en: "A password reset link will be emailed to this user. Continue?" },
    run: post("send-reset-link"),
  },
  {
    key: "unlock",
    ar: "فتح القفل",
    en: "Unlock account",
    doneAr: "فُتح القفل.",
    doneEn: "Account unlocked.",
    // Unlock is allowed on your own account (server `self: true`).
    visible: (p, v) => !p.isDeleted && (!isStaffTarget(p) || v.role === "super_admin" || p.id === v.id) && (p.failedLoginCount > 0 || !!p.lockedUntil),
    run: post("unlock"),
  },
  {
    key: "force-logout",
    ar: "إنهاء كل الجلسات",
    en: "Force logout",
    doneAr: "أُنهيت كل جلسات المستخدم.",
    doneEn: "All sessions ended.",
    visible: canTouch,
    confirm: { ar: "سيُسجَّل خروج المستخدم من كل أجهزته. متابعة؟", en: "This user will be signed out on every device. Continue?" },
    run: post("force-logout"),
  },
  {
    key: "suspend",
    ar: "إيقاف الحساب",
    en: "Suspend",
    doneAr: "أُوقف الحساب.",
    doneEn: "Account suspended.",
    visible: (p, v) => canTouch(p, v) && p.status === "active",
    confirm: { ar: "سيُسجَّل خروج المستخدم ولن يستطيع الدخول. متابعة؟", en: "The user will be signed out and cannot sign in. Continue?" },
    reason: true,
    // The existing action API in server/account.js.
    run: (api, p, extra) => api(`/admin/users/${p.id}`, { method: "PATCH", body: JSON.stringify({ action: "suspend", reason: extra?.reason || "" }) }),
  },
  {
    key: "reinstate",
    ar: "إعادة التفعيل",
    en: "Reinstate",
    doneAr: "أُعيد تفعيل الحساب.",
    doneEn: "Account reinstated.",
    visible: (p, v) => canTouch(p, v) && p.status === "suspended",
    run: (api, p) => api(`/admin/users/${p.id}`, { method: "PATCH", body: JSON.stringify({ action: "reinstate" }) }),
  },
  // ---- Sensitive actions (server/routes/admin-user-actions.js) -------------
  // Extra fields on an entry:
  //   reason: "required"  the dialog asks for a reason of at least 10 characters
  //   stepUp: true        the dialog asks for the password and the two-step code
  //   approval: true      a second super admin must approve; the first call answers
  //                       "pending" and the requester repeats it with approvalId
  //   danger: true        red confirm button
  //   explain             { ar, en } plain words on what happens
  //   after: "impersonate" the page leaves the admin area when it succeeds
  {
    key: "reset-mfa",
    ar: "إعادة تعيين التحقق بخطوتين",
    en: "Reset two-step sign-in",
    doneAr: "أُعيد تعيين التحقق بخطوتين وأُنهيت جلسات المستخدم.",
    doneEn: "Two-step sign-in was reset and the user's sessions were ended.",
    visible: (p, v) => v.role === "super_admin" && p.id !== v.id && !p.isDeleted && !!p.mfaEnabled,
    confirm: {
      ar: "سيفقد المستخدم التحقق بخطوتين وتُنهى كل جلساته، ويحتاج لإعداده من جديد. استخدمه فقط إذا فقد المستخدم هاتفه ورموز الاسترجاع.",
      en: "The user loses two-step sign-in and every session ends, so they must set it up again. Use this only when they lost their phone and recovery codes.",
    },
    reason: "required",
    stepUp: true,
    danger: true,
    run: (api, p, x) => post2(api, p, "reset-mfa", x),
  },
  {
    key: "ban",
    ar: "حظر الحساب",
    en: "Ban",
    doneAr: "حُظر الحساب وأُنهيت جلساته.",
    doneEn: "Account banned and its sessions ended.",
    visible: (p, v) => canTouchAny(p, v) && !p.bannedAt,
    confirm: {
      ar: "سيُسجَّل خروج المستخدم فورًا ولن يستطيع الدخول حتى تفك الحظر. يمكن التراجع عن الحظر.",
      en: "The user is signed out at once and cannot sign in until you lift the ban. A ban can be undone.",
    },
    reason: "required",
    stepUp: true,
    danger: true,
    run: (api, p, x) => post2(api, p, "ban", x),
  },
  {
    key: "unban",
    ar: "فك الحظر",
    en: "Lift ban",
    doneAr: "فُك الحظر وعاد الحساب نشطًا.",
    doneEn: "Ban lifted. The account is active again.",
    visible: (p, v) => canTouchAny(p, v) && !!p.bannedAt,
    confirm: { ar: "سيستطيع المستخدم الدخول مرة أخرى.", en: "The user will be able to sign in again." },
    reason: "required",
    run: (api, p, x) => post2(api, p, "unban", x),
  },
  {
    key: "soft-delete",
    ar: "حذف الحساب",
    en: "Delete account",
    doneAr: "حُذف الحساب. يمكن استعادته بموافقة مدير عام ثانٍ.",
    doneEn: "Account deleted. It can be restored with a second super admin's approval.",
    visible: (p, v) => canTouchAny(p, v),
    confirm: {
      ar: "يُخفى الحساب وتُنهى جلساته. البيانات تبقى محفوظة ويمكن استعادة الحساب لاحقًا، لكن الاستعادة تحتاج موافقة مدير عام ثانٍ.",
      en: "The account is hidden and its sessions end. The data is kept and the account can be restored later, but a restore needs a second super admin's approval.",
    },
    reason: "required",
    stepUp: true,
    danger: true,
    run: (api, p, x) => post2(api, p, "soft-delete", x),
  },
  {
    key: "restore",
    ar: "استعادة الحساب",
    en: "Restore account",
    doneAr: "استُعيد الحساب.",
    doneEn: "Account restored.",
    visible: (p, v) => p.isDeleted && !p.purgedAt && p.id !== v.id && (!isStaffAny(p) || v.role === "super_admin"),
    confirm: {
      ar: "تحتاج الاستعادة موافقة مدير عام ثانٍ. سيُرسل الطلب ثم تعود هنا لإكمال الاستعادة بعد الموافقة.",
      en: "A restore needs a second super admin's approval. The request is sent now, then you come back here to finish after it is approved.",
    },
    reason: "required",
    stepUp: true,
    approval: true,
    run: (api, p, x) => post2(api, p, "restore", x),
  },
  {
    key: "purge",
    ar: "المحو النهائي",
    en: "Erase for good",
    doneAr: "مُحيت بيانات الحساب نهائيًا.",
    doneEn: "The account data was erased for good.",
    visible: (p, v) => v.role === "super_admin" && p.isDeleted && !p.purgedAt && p.id !== v.id,
    confirm: {
      ar: "يُمسح الاسم والبريد والهاتف والنبذة نهائيًا ولا يمكن التراجع. يحتاج موافقة مدير عام ثانٍ.",
      en: "The name, email, phone and bio are wiped and this cannot be undone. A second super admin must approve it.",
    },
    reason: "required",
    stepUp: true,
    approval: true,
    danger: true,
    run: (api, p, x) => post2(api, p, "purge", x),
  },
  {
    key: "impersonate",
    ar: "الدخول بصفة المستخدم (قراءة فقط)",
    en: "View as this user (read-only)",
    doneAr: "بدأت جلسة المعاينة.",
    doneEn: "Viewing session started.",
    visible: (p, v) => p.id !== v.id && !p.isDeleted && p.status === "active" && (!isStaffAny(p) || v.role === "super_admin"),
    confirm: {
      ar: "ستشاهد الموقع كما يراه هذا المستخدم لمدة 15 دقيقة كحد أقصى، للقراءة فقط: لا يمكنك حفظ أي تغيير. كل طلب يُسجَّل باسمك. حسابات الطاقم تحتاج موافقة مدير عام ثانٍ.",
      en: "You see the site as this user sees it for up to 15 minutes, read-only: nothing can be saved. Every request is logged under your name. Staff accounts need a second super admin's approval.",
    },
    reason: "required",
    stepUp: true,
    // Only staff targets need the approval; the page asks for it on the first answer.
    approval: (p) => isStaffAny(p),
    after: "impersonate",
    run: (api, p, x) => post2(api, p, "impersonate", x),
  },
];
