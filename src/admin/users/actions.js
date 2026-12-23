// Action definitions for the user detail page.
//
// EXTENSION POINT: the detail page renders every entry of USER_ACTIONS that
// passes its `visible` test, so a new action is one more object here, with no
// change to the page. The destructive actions (reset MFA, ban, delete, restore,
// purge, impersonate) are owned by the server task that adds their routes (step-up,
// approval). That task adds its buttons to this list. Do not add them before
// those routes exist.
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
];
