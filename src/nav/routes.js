// The route table: every client route and its parent. Back buttons, the
// breadcrumbs on detail pages and the top bar crumb all read it, so a page's
// place in the app is written once. Plain data and functions (no React), so
// server/route-paths.test.js can check it against src/routePaths.js.
//
// parent: a path pattern of this table, HOME (the member's /home, or "/" for a
// visitor) or null (a root page: no Back button).
// detail: the page shows breadcrumbs (it is one item of a list).
import { ADMIN_PATHS } from "../admin/access.js";

export const HOME = "HOME";
const r = (path, parent, ar, en, extra = {}) => ({ path, parent, ar, en, ...extra });

export const HOME_LABEL = {
  member: { ar: "مساحتي", en: "My space" },
  guest: { ar: "الرئيسية", en: "Home" },
};

const BASE = [
  r("/", null, "الرئيسية", "Home"),
  r("/home", null, "مساحتي", "My space"),
  // Pages under the member's home or the public home.
  r("/feed", HOME, "المنشورات", "Feed"),
  r("/posts/:id", "/feed", "المنشور", "Post", { detail: true }),
  r("/saved", HOME, "المحفوظات", "Saved"),
  r("/communities", HOME, "المجتمعات", "Communities"),
  r("/communities/:slug", "/communities", "المجتمع", "Community", { detail: true }),
  r("/explore", HOME, "اكتشف", "Explore"),
  r("/events", HOME, "الفعاليات", "Events"),
  r("/events/:id", "/events", "الفعالية", "Event", { detail: true }),
  r("/events/:id/ticket", "/me/activity", "التذكرة", "Ticket"),
  r("/challenges", HOME, "التحديات", "Challenges"),
  r("/challenges/:id", "/challenges", "التحدي", "Challenge", { detail: true }),
  r("/members", HOME, "الأعضاء", "Members"),
  r("/members/:username", "/members", "العضو", "Member", { detail: true }),
  r("/mentors", HOME, "المرشدون", "Mentors"),
  r("/mentors/:id", "/mentors", "المرشد", "Mentor", { detail: true }),
  r("/mentorship", HOME, "إرشادي", "Mentorship"),
  r("/organizations", HOME, "المؤسسات", "Organizations"),
  r("/organizations/:slug", "/organizations", "المؤسسة", "Organization", { detail: true }),
  r("/organization/new", "/organizations", "مؤسسة جديدة", "New organization"),
  r("/opportunities", HOME, "الفرص", "Opportunities"),
  r("/jobs", "/opportunities", "الفرص", "Opportunities"),
  r("/perks", HOME, "المزايا", "Perks"),
  r("/offers", "/perks", "المزايا", "Perks"),
  r("/offers/:id", "/perks", "العرض", "Offer", { detail: true }),
  r("/programs", HOME, "البرامج", "Programs"),
  r("/programs/:slug", "/programs", "البرنامج", "Program", { detail: true }),
  r("/rooms", HOME, "الغرف", "Rooms"),
  r("/rooms/:slug", "/rooms", "الغرفة", "Room", { detail: true }),
  r("/partners", HOME, "الشركاء", "Partners"),
  r("/partners/:slug", "/partners", "الشريك", "Partner", { detail: true }),
  r("/resources", HOME, "الموارد", "Resources"),
  r("/resources/:slug", "/resources", "الدليل", "Guide", { detail: true }),
  r("/pricing", HOME, "الاشتراكات", "Pricing"),
  r("/checkout/:planCode", "/pricing", "الدفع", "Checkout"),
  r("/pay/return", "/billing", "نتيجة الدفع", "Payment result"),
  r("/pay/:attemptId", "/billing", "الدفع", "Payment"),
  r("/billing", HOME, "خطتي وفواتيري", "Plan & billing"),
  r("/messages", HOME, "الرسائل", "Messages"),
  r("/messages/:id", "/messages", "المحادثة", "Conversation"),
  r("/invite", HOME, "ادعُ أصدقاءك", "Invite friends"),
  r("/join", "/", "الانضمام بدعوة", "Join with an invite"),
  r("/notifications", HOME, "الإشعارات", "Notifications"),
  r("/search", HOME, "بحث", "Search"),
  r("/tags/:tag", "/search", "وسم", "Tag"),
  r("/settings", HOME, "الإعدادات", "Settings"),
  r("/settings/:section", HOME, "الإعدادات", "Settings"),
  r("/welcome", HOME, "ابدأ هنا", "Welcome"),
  r("/status", HOME, "حالة الخدمة", "Status"),
  r("/500", HOME, "خطأ في الخادم", "Server error"),
  r("/me", HOME, "ملفي", "My profile"),
  r("/me/activity", HOME, "نشاطي", "My activity"),
  // Old addresses: they redirect to /me/activity, the parent is the same.
  r("/activity", HOME, "نشاطي", "My activity"),
  r("/participation", HOME, "نشاطي", "My activity"),
  r("/my-events", HOME, "نشاطي", "My activity"),
  r("/my-submissions", HOME, "نشاطي", "My activity"),
  r("/dashboard", HOME, "مساحتي", "My space"),
  // Information and help.
  r("/help", HOME, "المساعدة", "Help"),
  r("/faq", HOME, "الأسئلة الشائعة", "FAQ"),
  r("/contact", HOME, "تواصل معنا", "Contact"),
  r("/about", HOME, "عن المنصة", "About"),
  r("/how-it-works", HOME, "كيف تعمل", "How it works"),
  r("/guidelines", HOME, "قواعد المجتمع", "Guidelines"),
  r("/privacy", HOME, "الخصوصية", "Privacy"),
  r("/terms", HOME, "الشروط", "Terms"),
  r("/refund-policy", HOME, "الإلغاء والاسترداد", "Cancellation & refunds"),
  r("/accessibility", HOME, "إمكانية الوصول", "Accessibility"),
  r("/403", HOME, "غير مصرّح", "No access"),
  // Sign-in pages leave to the public home.
  r("/login", "/", "تسجيل الدخول", "Sign in"),
  r("/signup", "/", "إنشاء حساب", "Join"),
  r("/forgot-password", "/login", "استعادة الحساب", "Recover account"),
  r("/reset-password", "/login", "كلمة مرور جديدة", "New password"),
  r("/verify-email", HOME, "توثيق البريد", "Verify email"),
  // Admin: every section is a child of /admin.
  r("/admin", HOME, "الإدارة", "Admin"),
  r("/admin/content-preview/:type", "/admin", "معاينة المحتوى", "Content preview"),
];

const have = new Set(BASE.map((x) => x.path));
const adminRoutes = ADMIN_PATHS.filter((p) => !have.has(p)).map((p) => {
  const parts = p.split("/");
  parts.pop();
  const up = parts.join("/");
  return r(p, have.has(up) || ADMIN_PATHS.includes(up) ? up : "/admin", "الإدارة", "Admin", { admin: true });
});

export const ROUTES = [...BASE, ...adminRoutes];

const compile = (path) => new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:([A-Za-z]+)/g, "(?<$1>[^/]+)")}/?$`);
// Static paths first so /pay/return wins over /pay/:attemptId.
const ORDERED = [...ROUTES].sort((a, b) => (a.path.includes(":") ? 1 : 0) - (b.path.includes(":") ? 1 : 0)).map((x) => ({ ...x, re: compile(x.path) }));
const BY_PATH = new Map(ROUTES.map((x) => [x.path, x]));

// The table entry for a pathname plus its params, or null (unknown page).
export function matchRoute(pathname) {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  for (const x of ORDERED) {
    const m = x.re.exec(clean);
    if (m) return { route: x, params: { ...(m.groups || {}) }, pathname: clean };
  }
  // Any deeper /admin address (for example /admin/users/42) hangs under its parent section.
  if (clean.startsWith("/admin/")) {
    const parts = clean.split("/");
    parts.pop();
    return { route: { path: clean, parent: parts.join("/") || "/admin", ar: "الإدارة", en: "Admin", admin: true }, params: {}, pathname: clean };
  }
  return null;
}

const fill = (pattern, params) => pattern.replace(/:([A-Za-z]+)/g, (_, k) => encodeURIComponent(params[k] ?? ""));

// Resolves a parent pattern to {to, ar, en}, or null for a root page.
function resolveParent(parent, params, signedIn) {
  if (!parent) return null;
  if (parent === HOME) {
    const to = signedIn ? "/home" : "/";
    return { to, ...HOME_LABEL[signedIn ? "member" : "guest"] };
  }
  // A parent that is itself dynamic keeps the params of the page (none today).
  const known = BY_PATH.get(parent) || matchRoute(parent)?.route;
  return { to: fill(parent, params), ar: known?.ar || "", en: known?.en || "" };
}

// The parent page of a pathname: {to, ar, en} or null.
export function parentOf(pathname, signedIn) {
  const hit = matchRoute(pathname);
  if (!hit) return resolveParent(HOME, {}, signedIn);
  return resolveParent(hit.route.parent, hit.params, signedIn);
}

// Ancestors of a pathname, root first, as [{to, ar, en}]. The page itself is not included.
export function ancestorsOf(pathname, signedIn) {
  const out = [];
  let at = pathname;
  const seen = new Set();
  for (let i = 0; i < 8 && at && !seen.has(at); i++) {
    seen.add(at);
    const up = parentOf(at, signedIn);
    if (!up) break;
    out.unshift(up);
    at = up.to;
  }
  // Skip a repeated home link (for example /home as parent of the member's own home).
  return out.filter((x, i) => out.findIndex((y) => y.to === x.to) === i);
}

export const labelOf = (pathname) => matchRoute(pathname)?.route || null;
