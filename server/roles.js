// Read-only role and permission catalogue (COM-ADM-01, plan A-01).
//
// This mirrors the route guards in server/index.js and the table in
// documentation/04-Backend/RBAC.md. It grants nothing: guards stay in code.
// Each permission with a `probe` route is checked against the real guards in
// server/admin.test.js, so the catalogue cannot drift from what the server
// enforces without a failing test.

export const ROLE_RANK = { member: 0, moderator: 1, admin: 2, super_admin: 3 };

export const ROLES = [
  { key: "member", nameEn: "Member", nameAr: "عضو" },
  { key: "moderator", nameEn: "Moderator", nameAr: "مشرف" },
  { key: "admin", nameEn: "Admin", nameAr: "مدير" },
  { key: "super_admin", nameEn: "Super admin", nameAr: "مدير عام" },
];

export const PERMISSIONS = [
  {
    key: "post_and_report",
    minRole: "member",
    en: "Join a community, post, comment, react, save, report",
    ar: "الانضمام إلى مجتمع، النشر، التعليق، التفاعل، الحفظ، الإبلاغ",
    noteEn: "Verified email when required",
    noteAr: "مع بريد موثّق عند الطلب",
  },
  {
    key: "reports_queue",
    minRole: "moderator",
    en: "Work the reports queue; delete any post or comment",
    ar: "مراجعة البلاغات وحذف أي منشور أو تعليق",
    probe: ["GET", "/admin/reports"],
  },
  {
    key: "manage_content",
    minRole: "admin",
    en: "Create events, offers, challenges, groups, rooms; review organizations, mentors, submissions, contact",
    ar: "إنشاء الفعاليات والعروض والتحديات والمجموعات والغرف، ومراجعة المؤسسات والمرشدين والمشاركات والتواصل",
    probe: ["GET", "/admin/events"],
  },
  {
    key: "manage_users",
    minRole: "admin",
    en: "Suspend and reinstate members; plans, promo codes, CMS, feature flags",
    ar: "إيقاف الأعضاء وإعادتهم، والخطط وأكواد الخصم والمحتوى ومفاتيح الميزات",
    noteEn: "Only a super admin may act on an admin or super admin",
    noteAr: "المدير العام وحده يتصرف في حساب مدير أو مدير عام",
    probe: ["GET", "/admin/users"],
  },
  {
    key: "analytics_audit",
    minRole: "admin",
    en: "Analytics, audit log, background jobs, this role catalogue",
    ar: "التحليلات وسجل التدقيق والمهام الخلفية وهذا الدليل",
    probe: ["GET", "/admin/audit"],
  },
  {
    key: "refunds",
    minRole: "admin",
    en: "Request a refund; approve another admin\u2019s refund request",
    ar: "طلب استرداد، والموافقة على طلب مدير آخر",
    noteEn: "Two-person rule: never your own request",
    noteAr: "قاعدة الشخصين: لا توافق على طلبك",
  },
  {
    key: "manual_activation_request",
    minRole: "admin",
    en: "Request a manual subscription activation",
    ar: "طلب تفعيل اشتراك يدويًا",
    noteEn: "A super admin approves it",
    noteAr: "يوافق عليه مدير عام",
  },
  {
    key: "manual_activation_approve",
    minRole: "super_admin",
    en: "Approve a manual activation (not your own)",
    ar: "الموافقة على تفعيل يدوي (ليس طلبك)",
  },
  {
    key: "grant_roles",
    minRole: "super_admin",
    en: "Grant admin or super admin; change an admin\u2019s role",
    ar: "منح دور مدير أو مدير عام، وتغيير دور مدير",
  },
];

export const RULES = [
  {
    en: "Nobody changes their own account.",
    ar: "لا أحد يغيّر حسابه بنفسه.",
  },
  {
    en: "A role change or a suspension ends every session of that user.",
    ar: "تغيير الدور أو الإيقاف ينهي كل جلسات المستخدم.",
  },
  {
    en: "Staff sessions end after 30 minutes idle or 8 hours.",
    ar: "تنتهي جلسات الطاقم بعد 30 دقيقة خمول أو 8 ساعات.",
  },
  {
    en: "With REQUIRE_ADMIN_MFA=true, staff without two-factor are refused on staff routes.",
    ar: "مع REQUIRE_ADMIN_MFA=true يُرفض الطاقم بلا تحقق بخطوتين في صفحات الطاقم.",
  },
  {
    en: "Every refused staff route is written to the audit log as access_denied.",
    ar: "كل رفض لصفحة طاقم يُسجَّل في سجل التدقيق باسم access_denied.",
  },
  {
    en: "Audit log rows can be added but never changed or deleted (database trigger).",
    ar: "صفوف سجل التدقيق تُضاف فقط ولا تُعدَّل ولا تُحذف (قاعدة في قاعدة البيانات).",
  },
];
