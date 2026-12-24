// Read-only role and permission catalogue (COM-ADM-01, plan A-01).
//
// This mirrors the route guards in server/index.js and the table in
// documentation/04-Backend/RBAC.md. It grants nothing: guards stay in code.
// Each permission lists `probes` (GET routes behind its guard) that
// server/admin.test.js checks for every role, or says in `checkedBy` which
// other test covers it. A permission with neither fails that test, so the
// catalogue cannot drift from what the server enforces.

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
    checkedBy: "member routes: server/api.test.js, server/permissions.test.js",
  },
  {
    key: "reports_queue",
    minRole: "moderator",
    en: "Work the reports queue; delete any post or comment",
    ar: "مراجعة البلاغات وحذف أي منشور أو تعليق",
    probes: [["GET", "/admin/reports"]],
    checkedBy: "deleting others’ posts: server/admin.test.js (moderator test)",
  },
  {
    key: "moderate_members",
    minRole: "moderator",
    en: "Mute or ban a member from a community, lift it, decide appeals",
    ar: "كتم عضو أو حظره من مجتمع، ورفع ذلك، والبت في الاعتراضات",
    noteEn: "Only on lower roles; an appeal goes to someone other than the one who acted",
    noteAr: "على الأدوار الأدنى فقط؛ ويبت في الاعتراض شخص غير من اتخذ الإجراء",
    probes: [["GET", "/admin/moderation"], ["GET", "/admin/appeals"]],
    checkedBy: "rank and appeal rules: server/moderation.test.js",
  },
  {
    key: "manage_content",
    minRole: "admin",
    en: "Create events, offers, challenges, groups, rooms; review organizations, mentors, submissions, contact",
    ar: "إنشاء الفعاليات والعروض والتحديات والمجموعات والغرف، ومراجعة المؤسسات والمرشدين والمشاركات والتواصل",
    probes: [["GET", "/admin/events"], ["GET", "/admin/organizations"], ["GET", "/admin/contact"]],
  },
  {
    key: "manage_users",
    minRole: "admin",
    en: "Suspend and reinstate members; plans, promo codes, CMS, feature flags",
    ar: "إيقاف الأعضاء وإعادتهم، والخطط وأكواد الخصم والمحتوى ومفاتيح الميزات",
    noteEn: "Only a super admin may act on an admin or super admin",
    noteAr: "المدير العام وحده يتصرف في حساب مدير أو مدير عام",
    probes: [["GET", "/admin/users"], ["GET", "/admin/plans"], ["GET", "/admin/coupons"], ["GET", "/admin/feature-flags"], ["GET", "/admin/cms"]],
  },
  {
    key: "analytics_audit",
    minRole: "admin",
    en: "Analytics, community health, audit log, background jobs, this role catalogue",
    ar: "التحليلات وصحة المجتمع وسجل التدقيق والمهام الخلفية وهذا الدليل",
    probes: [["GET", "/admin/audit"], ["GET", "/admin/analytics?days=30"], ["GET", "/admin/health"], ["GET", "/admin/outbox"], ["GET", "/admin/roles"]],
  },
  {
    key: "refunds",
    minRole: "admin",
    en: "Request a refund; approve another admin\u2019s refund request",
    ar: "طلب استرداد، والموافقة على طلب مدير آخر",
    noteEn: "Two-person rule: never your own request",
    noteAr: "قاعدة الشخصين: لا توافق على طلبك",
    probes: [["GET", "/admin/approvals"]],
    checkedBy: "two-person rule: server/payments.test.js",
  },
  {
    key: "manual_activation_request",
    minRole: "admin",
    en: "Request a manual subscription activation",
    ar: "طلب تفعيل اشتراك يدويًا",
    noteEn: "A super admin approves it",
    noteAr: "يوافق عليه مدير عام",
    probes: [["GET", "/admin/subscriptions"]],
  },
  {
    key: "manual_activation_approve",
    minRole: "super_admin",
    en: "Approve a manual activation (not your own)",
    ar: "الموافقة على تفعيل يدوي (ليس طلبك)",
    checkedBy: "super_admin_required on approve: server/payments.test.js",
  },
  {
    key: "exports",
    minRole: "super_admin",
    en: "Export members or the audit log as CSV",
    ar: "تصدير الأعضاء أو سجل التدقيق كملف CSV",
    noteEn: "Asks for the two-step code again and a reason; each export is in the audit log. No emails in the file",
    noteAr: "يطلب رمز التحقق بخطوتين مرة أخرى وسببًا، وكل تصدير يُسجَّل في سجل التدقيق. لا بريد إلكتروني في الملف",
    checkedBy: "super admin only, step-up, reason, audit: server/exports.test.js",
  },
  {
    key: "site_settings",
    minRole: "super_admin",
    en: "Change the site name, logo, colour, SEO text, social links, legal pages and announcement banner",
    ar: "تغيير اسم الموقع والشعار واللون ونصوص محركات البحث وروابط التواصل والصفحات القانونية وشريط الإعلان",
    noteEn: "Every change is in the audit log with before and after",
    noteAr: "كل تغيير يُسجَّل في سجل التدقيق قبل وبعد",
    checkedBy: "super admin only, audit, validation: server/site-settings.test.js",
  },
  {
    key: "grant_roles",
    minRole: "super_admin",
    en: "Grant admin or super admin; change an admin\u2019s role",
    ar: "منح دور مدير أو مدير عام، وتغيير دور مدير",
    checkedBy: "set_role as admin vs super admin: server/admin.test.js (COM-ADM-01 grant test)",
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
    en: "Every staff permission refusal is written to the audit log: access_denied, access_denied_mfa, super_admin_required, self_approval_forbidden (one row per user and route a minute, at most 60 an hour).",
    ar: "كل رفض لصلاحية طاقم يُسجَّل في سجل التدقيق: access_denied و access_denied_mfa و super_admin_required و self_approval_forbidden (صف واحد لكل مستخدم ومسار في الدقيقة، و60 صفًا في الساعة كحد أقصى).",
  },
  {
    en: "The app can add audit log rows but never change or delete them (database trigger). The database owner role could still drop the trigger.",
    ar: "التطبيق يضيف صفوف سجل التدقيق ولا يعدّلها ولا يحذفها (قاعدة في قاعدة البيانات). مالك قاعدة البيانات وحده يستطيع إزالة القاعدة.",
  },
];
