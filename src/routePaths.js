import { ADMIN_PATHS } from "./admin/access.js";
// Every client route in src/main.jsx (<Route path=...>), as plain data. The
// server answers these with HTTP 200 and any other page URL with 404 (it
// still sends the app, which shows the "page not found" screen), so search
// engines do not index broken links. server/route-paths.test.js fails if
// this list and main.jsx drift apart.
export const ROUTE_PATHS = [
  "/",
  "/403",
  "/500",
  "/about",
  "/accessibility",
  "/activity",
  ...ADMIN_PATHS,
  "/admin/content-preview/:type",
  "/billing",
  "/challenges",
  "/challenges/:id",
  "/checkout/:planCode",
  "/communities",
  "/communities/:slug",
  "/contact",
  "/dashboard",
  "/events",
  "/events/:id",
  "/explore",
  "/faq",
  "/feed",
  "/forgot-password",
  "/guidelines",
  "/help",
  "/home",
  "/how-it-works",
  "/jobs",
  "/login",
  "/me",
  "/me/activity",
  "/members",
  "/members/:username",
  "/mentors",
  "/mentorship",
  "/messages",
  "/messages/:id",
  "/my-events",
  "/my-submissions",
  "/notifications",
  "/offers",
  "/opportunities",
  "/organization/new",
  "/organizations",
  "/participation",
  "/partners",
  "/pay/:attemptId",
  "/pay/return",
  "/perks",
  "/posts/:id",
  "/pricing",
  "/privacy",
  "/programs",
  "/refund-policy",
  "/reset-password",
  "/resources",
  "/resources/:slug",
  "/rooms",
  "/saved",
  "/search",
  "/settings",
  "/settings/:section",
  "/signup",
  "/status",
  "/terms",
  "/verify-email",
  "/welcome",
];

const MATCHERS = ROUTE_PATHS.map(
  (p) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z]+/g, "[^/]+")}/?$`),
);

// True when the path is one of the app's pages (a trailing slash is fine).
export function isAppRoute(pathname) {
  return MATCHERS.some((re) => re.test(pathname));
}
