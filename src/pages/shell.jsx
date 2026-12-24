import { PageSlot } from "./PageSlot.jsx";
import { Mail, LayoutDashboard, MessageCircle, Users, Layers, Target, CreditCard, BookOpen, CalendarDays, UserRound, Lightbulb, Gift, Building2, FileText, Bookmark, Bell, ChartNoAxesCombined, ReceiptText, Settings, Trophy, BriefcaseBusiness, GraduationCap, CircleUser, Shield, X, ChevronDown, ArrowUpLeft, LogOut, Menu, Search, Globe2, Moon, Sun } from "lucide-react";
import { Link, useNavigate, useLocation, NavLink } from "react-router-dom";
import React, { useState, useEffect } from "react";
import { useRiseKey } from "../motion/useAfterFirstPaint.js";
import { STAFF_ROLES, SIDEBAR_GROUPS, BOTTOM_NAV } from "../nav/navConfig.js";
import { matchRoute, ancestorsOf } from "../nav/routes.js";
import { AvatarMenu } from "../nav/NavMenus.jsx";
import { useApp, useText, PREVIEW_MODE, usePageFade, endSession, Brand, AvatarImage, signOut, AnnouncementBanner, AutoTour } from "../core.jsx";
import { useData } from "./common.jsx";

// Persistent prompt for members who haven't confirmed their email yet. Server
// enforces the restriction; this just tells them why actions are refused.
function VerifyEmailBanner() {
  const { user } = useApp();
  const [, L] = useText();
  if (PREVIEW_MODE || !user || user.emailVerified !== false) return null;
  return (
    <div className="announcement-banner" role="status">
      <Mail size={16} />
      <span>
        {L(
          "وثّق بريدك الإلكتروني لتفعيل النشر والانضمام والتسجيل.",
          "Verify your email to post, join and register.",
        )}{" "}
        <Link to="/settings">{L("إعادة إرسال الرابط", "Resend the link")}</Link>
      </span>
    </div>
  );
}
const SIDE_ICONS = {
  dashboard: LayoutDashboard,
  message: MessageCircle,
  users: Users,
  layers: Layers,
  target: Target,
  card: CreditCard,
  book: BookOpen,
  calendar: CalendarDays,
  user: UserRound,
  bulb: Lightbulb,
  gift: Gift,
  building: Building2,
  mail: Mail,
  file: FileText,
  bookmark: Bookmark,
  bell: Bell,
  chart: ChartNoAxesCombined,
  receipt: ReceiptText,
  settings: Settings,
  trophy: Trophy,
  briefcase: BriefcaseBusiness,
  cap: GraduationCap,
  profile: CircleUser,
  shield: Shield,
};
const SIDE_GROUPS_KEY = "usam-side-groups";
// Which sidebar groups the member collapsed ({ id: true }), kept in this browser.
function readClosedGroups() {
  try {
    const v = JSON.parse(localStorage.getItem(SIDE_GROUPS_KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
export function AppShell({ children }) {
  const { user, lang, setLang, theme, setTheme, liveTick } = useApp();
  const [t, L] = useText();
  const [drawer, setDrawer] = useState(false);
  const fadeRef = usePageFade();
  const navigate = useNavigate(),
    location = useLocation();
  useEffect(() => setDrawer(false), [location.pathname]);
  // Unread badges, refreshed on live events and on navigation.
  const [navTick, setNavTick] = useState(0);
  useEffect(() => setNavTick((x) => x + 1), [location.pathname]);
  const unread = useData("/me/unread", liveTick + navTick, !PREVIEW_MODE && !!user).data;
  const badge = { "/messages": unread?.messages, "/notifications": unread?.notifications };
  // Bell and badge animations replay only when a count goes up.
  const riseMessages = useRiseKey(badge["/messages"]);
  const riseNotes = useRiseKey(badge["/notifications"]);
  const rise = { "/messages": riseMessages, "/notifications": riseNotes };
  // Links come from src/nav/navConfig.js (one source for every menu).
  const staff = STAFF_ROLES.includes(user?.role);
  // Top bar crumb from the route table (src/nav/routes.js): USAM / parent / page.
  const hit = matchRoute(location.pathname);
  const crumbTrail = [
    ...ancestorsOf(location.pathname, true).filter((a) => a.to !== "/home").map((a) => a[lang]),
    hit ? hit.route[lang] : "",
  ].filter(Boolean);
  const myProfile = user?.username ? `/members/${encodeURIComponent(user.username)}` : "/me";
  const [closed, setClosed] = useState(readClosedGroups);
  const toggleGroup = (id) =>
    setClosed((c) => {
      const next = { ...c, [id]: !c[id] };
      try {
        localStorage.setItem(SIDE_GROUPS_KEY, JSON.stringify(next));
      } catch {
        // Storage is blocked: the choice lasts until the page closes.
      }
      return next;
    });
  const logout = () => endSession("/auth/logout");
  const side = (
    <>
      <div className="sidebar-logo">
        <Brand />
        <button
          onClick={() => setDrawer(false)}
          className="icon-btn sidebar-close"
          aria-label={L("أغلق القائمة", "Close menu")}
        >
          <X size={20} />
        </button>
      </div>
      {SIDEBAR_GROUPS.filter((g) => !g.staff || staff).map((g, gi) => {
        const open = !closed[g.id];
        return (
          <div className="side-group" key={g.id} data-group={g.id}>
            <button
              type="button"
              className={`side-group-label side-group-toggle${gi ? " second" : ""}`}
              aria-expanded={open}
              aria-controls={`side-group-${g.id}`}
              onClick={() => toggleGroup(g.id)}
            >
              <span>{g[lang]}</span>
              <ChevronDown size={14} className="side-group-chevron" aria-hidden="true" />
            </button>
            <nav id={`side-group-${g.id}`} aria-label={g[lang]} hidden={!open}>
              {g.items.map((i) => {
                const Icon = SIDE_ICONS[i.icon];
                const to = i.me ? myProfile : i.to;
                return (
                  <NavLink
                    key={i.to}
                    to={to}
                    end={i.to === "/admin" ? false : undefined}
                    className={({ isActive }) => `side-link ${isActive && !(i.to === "/members" && location.pathname.startsWith(myProfile)) ? "active" : ""}`}
                  >
                    <Icon size={19} strokeWidth={1.8} />
                    {i[lang]}
                    {badge[i.to] > 0 && (
                      <span key={rise[i.to] || 0} className={`unread-badge side-badge${rise[i.to] ? " usam-bounce" : ""}`} data-testid={`badge-${i.to.slice(1)}`}>
                        {badge[i.to] > 99 ? "99+" : badge[i.to]}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </nav>
          </div>
        );
      })}
      <div className="sidebar-bottom">
        <div className="sidebar-callout">
          <span>✳</span>
          <strong>{L("مساحات تصنع فرقًا.", "Find your next move.")}</strong>
          <p>
            {L(
              "تعرف على مجتمع آخر يوسع دائرتك.",
              "Explore another community and widen your circle.",
            )}
          </p>
          <Link to="/communities">
            {t.communities}
            <ArrowUpLeft size={15} />
          </Link>
        </div>
        <button className="side-link logout" onClick={logout}>
          <LogOut size={18} />
          {L("تسجيل الخروج", "Sign out")}
        </button>
      </div>
    </>
  );
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        {L("انتقل إلى المحتوى", "Skip to content")}
      </a>
      <aside className={`sidebar ${drawer ? "open" : ""}`} aria-label={L("القائمة الجانبية", "Side menu")}>{side}</aside>
      {drawer && (
        <div className="drawer-scrim" onClick={() => setDrawer(false)} />
      )}
      <div className="app-body">
        <header className="app-topbar">
          <button
            className="icon-btn mobile-menu"
            onClick={() => setDrawer(true)}
            aria-label={L("افتح القائمة", "Open menu")}
          >
            <Menu size={21} />
          </button>
          <div className="topbar-crumb" data-testid="topbar-crumb">
            USAM
            {crumbTrail.map((c) => (
              <React.Fragment key={c}>
                {" "}
                <span>/</span> {c}
              </React.Fragment>
            ))}
          </div>
          <div className="topbar-actions">
            <Link to="/search" className="topbar-search" aria-label={`${t.search} ⌘ K`}>
              <Search size={18} />
              <span>{t.search}</span>
              <kbd aria-hidden="true">⌘ K</kbd>
            </Link>
            <button
              className="icon-btn"
              aria-label={L("تغيير اللغة", "Change language")}
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
            >
              <Globe2 size={18} />
            </button>
            <button
              className="icon-btn"
              aria-label={L("تغيير المظهر", "Toggle theme")}
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            >
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <Link
              to="/notifications"
              className="icon-btn"
              aria-label={t.notifications}
            >
              {/* Shakes when the unread count goes up (remounted by key). */}
              <span className={rise["/notifications"] ? "usam-bell" : ""} key={rise["/notifications"]}>
                <Bell size={19} />
              </span>
            </Link>
            <AvatarMenu
              lang={lang}
              user={user}
              label={L("قائمة الحساب", "Account menu")}
              avatar={<AvatarImage person={user} className="topbar-avatar-img" />}
              onSignOut={signOut}
            />
          </div>
        </header>
        <AnnouncementBanner />
        <VerifyEmailBanner />
        <main id="main" className="app-main" tabIndex="-1" ref={fadeRef}>
          <PageSlot>{children}</PageSlot>
        </main>
        <AutoTour />
      </div>
      <nav
        className="bottom-nav"
        aria-label={L("التنقل السريع", "Quick navigation")}
        data-testid="bottom-nav"
      >
        {BOTTOM_NAV.map((i) => {
          const Icon = SIDE_ICONS[i.icon];
          const count = i.badge ? unread?.[i.badge] : 0;
          return (
            <NavLink
              key={i.to}
              to={i.me ? myProfile : i.to}
              className={({ isActive }) =>
                isActive || (i.me && /^\/(me|settings|billing)(\/|$)/.test(location.pathname)) ? "active" : ""
              }
              aria-label={count > 0 ? `${i[lang]}, ${L("غير مقروءة", "unread")} ${count}` : undefined}
            >
              <span className="bottom-nav-icon">
                <Icon size={20} />
                {count > 0 && (
                  <span className="unread-badge bottom-badge" data-testid={`bottom-badge-${i.badge}`}>
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </span>
              <span>{i[lang]}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
