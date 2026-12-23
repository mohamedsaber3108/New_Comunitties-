// The one source of navigation links. Header, mobile menu, sidebar, footer
// and the build-time landing shell (scripts/landing-shell.mjs) all read it.
// Plain data only: Node reads this file at build time, so it must not import
// React or browser code. Icons are named here and mapped in src/main.jsx.
// Every label has an Arabic and an English text.
const item = (to, ar, en, extra = {}) => ({ to, ar, en, ...extra });

// Guest header. At most 4 links plus the "More" menu = 5 top-level items.
export const GUEST_PRIMARY = [
  item("/communities", "المجتمعات", "Communities"),
  item("/explore", "اكتشف", "Explore"),
  item("/how-it-works", "كيف تعمل", "How it works"),
  item("/pricing", "الاشتراكات", "Pricing"),
];
export const GUEST_MORE = [
  item("/programs", "البرامج", "Programs"),
  item("/rooms", "الغرف", "Rooms"),
  item("/partners", "الشركاء", "Partners"),
  item("/resources", "الموارد", "Resources"),
  item("/help", "المساعدة", "Help"),
];
export const MORE_LABEL = { ar: "المزيد", en: "More" };
export const AUTH_LABELS = {
  signin: { ar: "تسجيل الدخول", en: "Sign in" },
  join: { ar: "انضم الآن", en: "Join now" },
};
export const MENU_LABEL = { ar: "القائمة", en: "Menu" };

// Member avatar menu. `staff` items show only to moderator, admin, super_admin.
export const MEMBER_MENU = [
  item("/me", "الملف الشخصي", "Profile"),
  item("/settings", "الإعدادات", "Settings"),
  item("/billing", "خطتي وفواتيري", "Plan & billing"),
  item("/admin", "الإدارة", "Admin", { staff: true }),
];
export const SIGN_OUT_LABEL = { ar: "تسجيل الخروج", en: "Sign out" };
export const SEARCH_LABEL = { ar: "بحث", en: "Search" };
export const NOTIFICATIONS_LABEL = { ar: "الإشعارات", en: "Notifications" };
export const STAFF_ROLES = ["moderator", "admin", "super_admin"];

// Sidebar (signed-in app), in five collapsible groups. `icon` is a key into the
// icon map in main.jsx. Every item has its own icon (server/nav-config.test.js
// checks it). The Admin group shows to staff only (`staff: true`).
export const SIDEBAR_GROUPS = [
  {
    id: "home",
    ar: "الرئيسية",
    en: "Home",
    items: [
      item("/home", "مساحتي", "My space", { icon: "dashboard" }),
      item("/feed", "المنشورات", "Feed", { icon: "message" }),
      item("/messages", "الرسائل", "Messages", { icon: "mail" }),
      item("/notifications", "الإشعارات", "Notifications", { icon: "bell" }),
    ],
  },
  {
    id: "discover",
    ar: "اكتشف",
    en: "Discover",
    items: [
      item("/communities", "المجتمعات", "Communities", { icon: "users" }),
      item("/events", "الفعاليات", "Events", { icon: "calendar" }),
      item("/rooms", "الغرف", "Rooms", { icon: "layers" }),
      item("/programs", "البرامج", "Programs", { icon: "target" }),
      item("/challenges", "التحديات", "Challenges", { icon: "trophy" }),
      item("/resources", "الموارد", "Resources", { icon: "book" }),
      item("/opportunities", "الفرص", "Opportunities", { icon: "briefcase" }),
      item("/perks", "المزايا", "Perks", { icon: "gift" }),
      item("/pricing", "الاشتراكات", "Pricing", { icon: "card" }),
    ],
  },
  {
    id: "people",
    ar: "الناس",
    en: "People",
    items: [
      item("/members", "الأعضاء", "Members", { icon: "user" }),
      item("/mentors", "المرشدون", "Mentors", { icon: "bulb" }),
      item("/mentorship", "إرشادي", "Mentorship", { icon: "cap" }),
      item("/organizations", "المؤسسات", "Organizations", { icon: "building" }),
    ],
  },
  {
    id: "me",
    ar: "حسابي",
    en: "Me",
    items: [
      item("/me", "ملفي", "My profile", { icon: "profile", me: true }),
      item("/me/activity", "نشاطي", "My activity", { icon: "chart" }),
      item("/saved", "المحفوظات", "Saved", { icon: "bookmark" }),
      item("/billing", "خطتي وفواتيري", "Plan & billing", { icon: "receipt" }),
      item("/settings", "الإعدادات", "Settings", { icon: "settings" }),
    ],
  },
  {
    id: "admin",
    ar: "الإدارة",
    en: "Admin",
    staff: true,
    items: [item("/admin", "الإدارة", "Admin", { icon: "shield", staff: true })],
  },
];
export const SIDEBAR_ITEMS = SIDEBAR_GROUPS.flatMap((g) => g.items);

// Mobile bottom bar (signed-in members only). `me` opens the member's own
// profile; `badge` names the unread counter shown on the item.
export const BOTTOM_NAV = [
  item("/home", "الرئيسية", "Home", { icon: "dashboard" }),
  item("/feed", "المنشورات", "Feed", { icon: "message" }),
  item("/communities", "المجتمعات", "Communities", { icon: "users" }),
  item("/messages", "الرسائل", "Messages", { icon: "mail", badge: "messages" }),
  item("/me", "أنا", "Me", { icon: "profile", me: true }),
];

// Footer columns (the title is the column heading; the last column is
// external and stays in main.jsx). Orphan pages /partners, /challenges,
// /mentors and /opportunities are linked here.
export const FOOTER_EXPLORE = [
  item("/communities", "المجتمعات", "Communities"),
  item("/explore", "اكتشف", "Explore"),
  item("/events", "الفعاليات", "Events"),
  item("/programs", "البرامج", "Programs"),
  item("/rooms", "الغرف المنسقة", "Curated rooms"),
  item("/challenges", "التحديات", "Challenges"),
  item("/mentors", "المرشدون", "Mentors"),
  item("/opportunities", "الفرص", "Opportunities"),
  item("/partners", "الشركاء", "Partners"),
  item("/pricing", "الاشتراكات والأسعار", "Pricing & plans"),
  item("/perks", "مزايا الأعضاء", "Member perks"),
  item("/members", "الأعضاء", "Members"),
  item("/organizations", "المؤسسات", "Organizations"),
  item("/resources", "الموارد", "Resources"),
];
export const FOOTER_PLATFORM = [
  item("/how-it-works", "كيف تعمل", "How it works"),
  item("/about", "عن المنصة", "About"),
  item("/guidelines", "قواعد المجتمع", "Guidelines"),
  item("/privacy", "الخصوصية", "Privacy"),
  item("/terms", "الشروط", "Terms"),
  item("/refund-policy", "الإلغاء والاسترداد", "Cancellation & refunds"),
  item("/accessibility", "إمكانية الوصول", "Accessibility"),
  item("/help", "المساعدة", "Help"),
  item("/faq", "الأسئلة الشائعة", "FAQ"),
  item("/contact", "تواصل معنا", "Contact"),
];
