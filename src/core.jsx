import { PageSlot } from "./pages/PageSlot.jsx";
import React, { createContext, useContext, useState, useEffect } from "react";
import previewApi from "./preview-api.js";
import { Rocket, PenLine, BriefcaseBusiness, GraduationCap, Globe2, Moon, Sun, Search, Bell, ArrowUpLeft, X, Menu, ExternalLink, Users, MessageCircle, Target, CalendarDays, Lightbulb, BookOpen, Info } from "lucide-react";
import { makePathwayStats } from "./landing/pathwayStats.js";
import { ToastProvider, useToast, Dialog } from "./ui.jsx";
import { isErrorCode, errorText } from "./errorText.js";
import { pickText, bannerFor } from "./siteSettings.js";
import { Link, useLocation, Navigate } from "react-router-dom";
import { GuestNav, AvatarMenu, GuestActions, MobileNav } from "./nav/NavMenus.jsx";
import { FOOTER_EXPLORE, FOOTER_PLATFORM } from "./nav/navConfig.js";
import { ICON } from "./styles/icons.js";
import { useAfterFirstPaint } from "./motion/useAfterFirstPaint.js";
import { useScrollReveal, useTierAttribute, Marquee, Magnetic, useTiltGroup } from "./motion/index.js";
import { LANDING_REVEAL, LandingStats } from "./landing/LandingStats.jsx";
import { useLenis } from "./landing/useLenis.js";
import { HeroScene } from "./landing/HeroScene.jsx";
import { HERO_COPY } from "./landing/heroCopy.js";
import { programs, rooms, partners } from "./hub-content.js";
import { SocialProof } from "./landing/Testimonials.jsx";
import { LottieStage } from "./motion/LottieStage.jsx";
import { APP_REVEAL, APP_TILT } from "./motion/appMotion.js";
import { useDocumentMeta, metaFor } from "./seo/useDocumentMeta.js";
import { AppShell } from "./pages/lazyPages.jsx";
import { noteFailedRequest } from "./requestId.js";
import { useUpdateToast } from "./pwa/UpdateNotice.jsx";

// Landing Acts 2 and 3 (with GSAP) load in their own chunk.
const PathwaysScroll = React.lazy(() => import("./landing/PathwaysScroll.jsx"));
export const PREVIEW_MODE = import.meta.env.VITE_SITE_PREVIEW === "true";
export const API = "/api/v1";
export async function api(url, options = {}) {
  if (PREVIEW_MODE) return previewApi(url, options);
  // `headers` must be merged AFTER spreading `options`. Spreading options last
  // replaced the whole headers object, so any call passing its own headers
  // (e.g. the checkout's Idempotency-Key) silently lost Content-Type and the
  // server received an unparsed body. This broke every paid checkout.
  const { headers, ...rest } = options;
  const r = await fetch(API + url, {
    credentials: "same-origin",
    ...rest,
    headers: { "Content-Type": "application/json", ...headers },
  });
  const json = await r.json().catch(() => ({}));
  if (r.status >= 500) noteFailedRequest(r.headers.get("X-Request-Id"));
  // The server ended this session (staff idle or time limit, role change,
  // suspension, expiry): tell the app so it can sign the tab out and say so.
  if (r.status === 401 && json.error === "session_ended") window.dispatchEvent(new Event("usam:session-ended"));
  // A mute or community ban (COM-ADM-06): tell the app, which shows the
  // reason, the end date and where to appeal (COM-ADM-07).
  if (r.status === 403 && (json.error === "muted" || json.error === "banned_from_community"))
    window.dispatchEvent(new CustomEvent("usam:restricted", { detail: json }));
  // A write while an admin views the site as a member: the red banner explains it.
  if (r.status === 403 && json.error === "impersonation_read_only")
    window.dispatchEvent(new Event("usam:impersonation-readonly"));
  if (!r.ok) throw Object.assign(new Error(json.error || "request_failed"), { body: json });
  return json;
}
export // The words for a 429 (rate limit) answer from any route, in both languages.
const tooManyText = (L) =>
  L("طلبات كثيرة في وقت قصير. انتظر قليلًا ثم حاول مرة أخرى.", "Too many requests in a short time. Wait a little, then try again.");
const AppContext = createContext(null);
export function useApp() {
  return useContext(AppContext);
}
export // Ends the session on the server, then always leaves for /login, even when
// the request fails (for example the session already ended).
async function endSession(path = "/auth/logout") {
  try {
    await api(path, { method: "POST" });
  } catch {
    // Nothing to undo: the page reload below clears the signed-in state.
  } finally {
    window.location.assign("/login");
  }
}
export const personaData = [
  {
    slug: "launchpad",
    num: "01",
    name: "LaunchPad",
    ar: "روّاد الأعمال والمستثمرون",
    en: "Founders & investors",
    descAr:
      "من الفكرة إلى الشراكة. اعرض مشروعك، تعرّف على الخبرات المناسبة، وشارك في الحوارات التي تحرّك عملك.",
    descEn:
      "From an idea to the right partnership. Share your venture and connect with people who move it forward.",
    icon: Rocket,
    color: "terracotta",
    tagsAr: ["شركات ناشئة", "إرشاد", "استثمار"],
    tagLinks: ["/organizations", "/mentors", "/opportunities"], // same order as the tags
    tagsEn: ["Startups", "Mentorship", "Investment"],
  },
  {
    slug: "freelancespace",
    num: "02",
    name: "FreelanceSpace",
    ar: "المستقلون والعملاء",
    en: "Freelancers & clients",
    descAr:
      "مساحة تظهر فيها خبرتك بوضوح، وتتحول فيها العلاقات المهنية إلى تعاون حقيقي.",
    descEn:
      "A space to show your expertise clearly and turn professional connections into real collaboration.",
    icon: PenLine,
    color: "blue",
    tagsAr: ["ملفات أعمال", "تعاون", "خبرات"],
    tagLinks: ["/resources/portfolio-proof", "/opportunities", "/members"],
    tagsEn: ["Portfolios", "Collaboration", "Expertise"],
  },
  {
    slug: "hrconnect",
    num: "03",
    name: "HR Connect",
    ar: "أصحاب العمل والتوظيف",
    en: "Employers & recruiters",
    descAr:
      "تواصل مع المواهب بإذنها، وابنِ حضور مؤسستك، واكتشف مسارات التوظيف والتدريب.",
    descEn:
      "Connect with talent by consent, build your organization presence, and discover hiring pathways.",
    icon: BriefcaseBusiness,
    color: "violet",
    tagsAr: ["مواهب", "شركات", "تدريب"],
    tagLinks: ["/members", "/organizations", "/opportunities"],
    tagsEn: ["Talent", "Organizations", "Internships"],
  },
  {
    slug: "studentzone",
    num: "04",
    name: "StudentZone",
    ar: "الطلاب والمواهب الصاعدة",
    en: "Students & early talent",
    descAr:
      "ابدأ من فضولك. شارك في مجموعات التعلم والتحديات، وابنِ شبكة تدعم خطوتك القادمة.",
    descEn:
      "Start with curiosity. Join learning circles and challenges and build a network for your next move.",
    icon: GraduationCap,
    color: "green",
    tagsAr: ["مجتمعات جامعية", "تعلم", "تحديات"],
    tagLinks: ["/communities", "/resources/learning-sprint", "/challenges"],
    tagsEn: ["Campus", "Learning", "Challenges"],
  },
];
// Landing live numbers (cards and stats band share one cache).
const loadPathwayStats = makePathwayStats(api);
const LANDING_SLUGS = personaData.map((p) => p.slug);
export const labels = {
  ar: {
    home: "الرئيسية",
    communities: "المجتمعات",
    explore: "اكتشف",
    feed: "المنشورات",
    events: "الفعاليات",
    offers: "المزايا",
    members: "الأعضاء",
    organizations: "المؤسسات",
    mentors: "المرشدون",
    jobs: "الفرص",
    saved: "المحفوظات",
    notifications: "الإشعارات",
    settings: "الإعدادات",
    admin: "الإدارة",
    login: "تسجيل الدخول",
    signup: "انضم الآن",
    dashboard: "مساحتي",
    search: "بحث",
    viewAll: "عرض الكل",
    learnMore: "اكتشف أكثر",
    join: "انضم للمجتمع",
    leave: "مغادرة المجتمع",
    write: "اكتب منشورًا",
    publish: "نشر",
    cancel: "إلغاء",
    loading: "جارٍ التحميل…",
    retry: "إعادة المحاولة",
    empty: "لا يوجد محتوى منشور بعد",
    error: "تعذّر تحميل البيانات. تأكد من تشغيل الخادم وحاول مرة أخرى.",
    profile: "الملف الشخصي",
  },
  en: {
    home: "Home",
    communities: "Communities",
    explore: "Explore",
    feed: "Feed",
    events: "Events",
    offers: "Perks",
    members: "Members",
    organizations: "Organizations",
    mentors: "Mentors",
    jobs: "Opportunities",
    saved: "Saved",
    notifications: "Notifications",
    settings: "Settings",
    admin: "Admin",
    login: "Sign in",
    signup: "Join now",
    dashboard: "My space",
    search: "Search",
    viewAll: "View all",
    learnMore: "Explore more",
    join: "Join community",
    leave: "Leave community",
    write: "Write a post",
    publish: "Publish",
    cancel: "Cancel",
    loading: "Loading…",
    retry: "Try again",
    empty: "Nothing published here yet",
    error:
      "Could not load data. Check that the server is running and try again.",
    profile: "Profile",
  },
};
export function useText() {
  const { lang } = useApp();
  return [labels[lang], (ar, en) => (lang === "ar" ? ar : en)];
}
export // The toast list lives in ToastProvider (src/ui.jsx); AppState below reaches it
// with useToast, so the provider has to sit above it.
function AppProvider({ children }) {
  const [lang, setLang] = useState(localStorage.getItem("usam-lang") || "ar");
  return (
    <ToastProvider lang={lang}>
      <AppState lang={lang} setLang={setLang}>
        {children}
      </AppState>
    </ToastProvider>
  );
}
// eslint-disable-next-line react/prop-types -- internal component
function AppState({ lang, setLang, children }) {
  const { show, dismiss } = useToast();
  const shownIds = React.useRef([]);
  const [theme, setTheme] = useState(
    localStorage.getItem("usam-theme") ||
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
  );
  const [user, setUser] = useState(null);
  // From GET /me while an admin views the site as this member (read-only).
  const [impersonation, setImpersonation] = useState(null);
  const [ready, setReady] = useState(false);
  // The /welcome wizard state from GET /me: { status, step, pathway, pending }.
  // pending = send the member to /welcome and hold the first-run tour back.
  const [onboarding, setOnboarding] = useState(null);
  // setToast: a string (plain notice) or { text, kind } with kind "success" or
  // "error" (celebrate() is the success one, FE-09). Errors stay until closed.
  const setToast = React.useCallback((v) => {
    // Callers pass e.message on failure; for a mute or ban the restriction
    // notice (below) already explains it, so the bare code is not shown.
    if (v === "muted" || v === "banned_from_community") return;
    // Old callers clear with setToast(""): close what setToast showed, add nothing.
    if (v === "" || v == null) {
      shownIds.current.forEach(dismiss);
      shownIds.current = [];
      return;
    }
    // Many callers pass e.message straight through; a rate limit then shows
    // plain words in the reader's language instead of the bare code.
    if (v === "too_many_requests") v = { kind: "error", text: tooManyText((ar, en) => (lang === "ar" ? ar : en)) };
    // Any other bare server code becomes a plain sentence (src/errorText.js).
    // The toast kind stays what it was, so nothing else changes.
    else if (isErrorCode(v)) v = errorText(v, lang);
    const id = show(v);
    if (id) shownIds.current = [...shownIds.current.slice(-9), id];
  }, [lang, show, dismiss]);
  useEffect(() => {
    // A mute or ban notice stays until closed: it carries a reason and a link a
    // keyboard or screen-reader user must be able to reach.
    const onRestricted = (e) =>
      show({ kind: "error", sticky: true, className: "toast-restricted", node: <RestrictionNotice notice={e.detail} lang={lang} /> });
    window.addEventListener("usam:restricted", onRestricted);
    return () => window.removeEventListener("usam:restricted", onRestricted);
  }, [lang, show]);
  useUpdateToast(show, lang);
  const celebrate = React.useCallback((text) => setToast({ text, kind: "success" }), [setToast]);
  // Admin-managed platform configuration (feature flags + published CMS text).
  // Failure is non-fatal: with no config everything defaults to enabled/empty.
  const [platform, setPlatform] = useState({ flags: {}, content: {} });
  useEffect(() => {
    if (PREVIEW_MODE) return;
    api(`/platform-config?locale=${lang}`)
      .then((x) => setPlatform({ flags: x.flags || {}, content: x.content || {}, eventsEnabled: x.eventsEnabled === true }))
      .catch(() => {});
    // Flags can target roles and percentages, so the answer depends on who is signed in.
  }, [lang, user?.id]);
  // Public site settings (name, logo, accent, SEO, social, legal, banner).
  // Null until they load or when the request fails: every reader falls back to
  // today's built-in text. The admin settings page asks for a reload after a save.
  const [site, setSite] = useState(null);
  useEffect(() => {
    if (PREVIEW_MODE) return undefined;
    const load = () =>
      api("/site-settings")
        .then((x) => setSite(x))
        .catch(() => {});
    load();
    window.addEventListener("usam:site-settings", load);
    return () => window.removeEventListener("usam:site-settings", load);
  }, []);
  useEffect(() => {
    if (site?.accent) document.documentElement.dataset.accent = site.accent;
    else delete document.documentElement.dataset.accent;
  }, [site]);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    localStorage.setItem("usam-lang", lang);
  }, [lang]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("usam-theme", theme);
  }, [theme]);
  useEffect(() => {
    api("/me")
      .then((x) => {
        setUser(x.user);
        setOnboarding(x.onboarding || null);
        setImpersonation(x.impersonation?.active ? x.impersonation : null);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);
  // When the server ends a signed-in session mid-use, sign this tab out and
  // show a plain message instead of failing silently (UX judge, PR #5).
  const userRef = React.useRef(null);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    const onEnded = () => {
      if (!userRef.current) return;
      setUser(null);
      // Pinned: the member has to act (sign in again), so it stays until closed.
      setToast({
        pinned: true,
        text:
          lang === "ar"
            ? "انتهت جلستك. سجّل الدخول مرة أخرى للمتابعة."
            : "Your session ended. Sign in again to continue.",
      });
    };
    window.addEventListener("usam:session-ended", onEnded);
    return () => window.removeEventListener("usam:session-ended", onEnded);
  }, [lang, setToast]);
  // Realtime: one Server-Sent Events stream per signed-in tab. Events carry
  // ids only; screens re-fetch through the normal API. `liveTick` bumps on
  // every event so badges refresh; `onLive` lets a screen react to a kind.
  const [liveTick, setLiveTick] = useState(0);
  const [liveListeners] = useState(() => new Set());
  useEffect(() => {
    if (PREVIEW_MODE || !user || typeof EventSource === "undefined") return;
    const es = new EventSource(API + "/stream");
    const relay = (kind) => (e) => {
      let data = null;
      try {
        data = JSON.parse(e.data);
      } catch {}
      if (kind !== "typing") setLiveTick((x) => x + 1); // typing is ephemeral: no badge refresh
      for (const fn of liveListeners) fn(kind, data);
    };
    for (const kind of ["notification", "message", "read", "typing", "request"])
      es.addEventListener(kind, relay(kind));
    // "ready" arrives on every (re)connect; the 2nd and later ones are reconnects.
    let opened = 0;
    es.addEventListener("ready", () => {
      const reconnect = opened++ > 0;
      if (reconnect) setLiveTick((x) => x + 1);
      for (const fn of liveListeners) fn("ready", { reconnect });
    });
    return () => es.close();
  }, [user?.id]);
  const onLive = (fn) => {
    liveListeners.add(fn);
    return () => liveListeners.delete(fn);
  };
  return (
    <AppContext.Provider
      value={{
        liveTick,
        onLive,
        lang,
        setLang,
        theme,
        setTheme,
        user,
        setUser,
        onboarding,
        setOnboarding,
        impersonation,
        ready,
        setToast,
        celebrate,
        platform,
        site,
        // A flag that was never created counts as ON (matches the server).
        flag: (key) => platform.flags[key] !== false,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
// COM-ADM-07: shown when the server refuses a write because the member is
// muted or banned from a community. It says what, until when and why, and
// links to Settings to appeal. It is the body of an error toast (role=alert).
/* eslint-disable react/prop-types -- internal component, props documented above */
function RestrictionNotice({ notice, lang }) {
  const ar = lang === "ar";
  const what =
    notice.error === "banned_from_community"
      ? ar ? "أنت محظور من هذا المجتمع" : "You are banned from this community"
      : ar ? "حسابك مكتوم مؤقتًا" : "Your account is muted";
  const until = notice.until
    ? `${ar ? "حتى" : "until"} ${new Date(notice.until).toLocaleString(ar ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" })}`
    : ar ? "بدون تاريخ انتهاء" : "with no end date";
  return (
    <div>
      <strong>
        {what} <bdi>{until}</bdi>.
      </strong>
      {notice.reason && (
        <p>
          {ar ? "السبب" : "Reason"}: <bdi dir="auto">{notice.reason}</bdi>
        </p>
      )}
      <a href="/settings?tab=moderation">{ar ? "اعرض التفاصيل أو اعترض" : "See details or appeal"}</a>
    </div>
  );
}
/* eslint-enable react/prop-types */
// The official USAM logo (UI-01, order 017): the owner's PNG, converted
// pixel for pixel to WebP (quality 92, 10x smaller, same size) in public/brand/;
// the PNG originals stay beside them. Never traced or redrawn. The image
// has a white background; CSS blends it into light and dark surfaces
// (multiply on light, invert + screen on dark), so the file stays untouched.
// variant="nav" is the navigation file (1000x559), "full" the main one (900x491).
// Small copies (resized, not edited) serve the small slots, so a phone
// loads 5 KB (WebP), not 209 KB (full PNG), for the header logo.
const LOGO_FILES = {
  full: ["/brand/usam-logo.webp", 900, 491, "/brand/usam-logo-320.webp 320w, /brand/usam-logo.webp 900w", "108px"],
  nav: ["/brand/usam-navigation-logo.webp", 1000, 559, "/brand/usam-navigation-logo-240.webp 240w, /brand/usam-navigation-logo.webp 1000w", "76px"],
};
// eslint-disable-next-line react/prop-types -- internal component
function UsamLogo({ variant = "nav", className = "", decorative = false }) {
  const [src, w, h, srcSet, sizes] = LOGO_FILES[variant === "full" ? "full" : "nav"];
  return (
    <img
      className={`usam-logo ${className}`}
      src={src}
      srcSet={srcSet}
      sizes={sizes}
      width={w}
      height={h}
      alt={decorative ? "" : "USAM"}
      decoding="async"
    />
  );
}
export function Brand({ compact = false }) {
  // A saved site name and logo (admin Settings) replace the built-in ones.
  const { site, lang } = useApp();
  const name = pickText(site?.siteName, lang);
  return (
    <Link to="/" className="brand" aria-label={name || "USAM Communities"}>
      {site?.logoUrl ? <img className="usam-logo brand-logo brand-logo-custom" src={site.logoUrl} alt="" decoding="async" /> : <UsamLogo className="brand-logo" />}
      {!compact && (
        <span className="brand-type">
          <span className={name ? "brand-name-custom" : undefined}>{name || "COMMUNITIES"}</span>
        </span>
      )}
    </Link>
  );
}
export function signOut() {
  return endSession("/auth/logout");
}
function Header() {
  const { lang, setLang, theme, setTheme, user } = useApp();
  const [t, L] = useText();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const signInState = { from: location.pathname + location.search };
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          if (PREVIEW_MODE) {
            e.preventDefault();
            document.getElementById("main")?.focus();
          }
        }}
      >
        {L("انتقل إلى المحتوى", "Skip to content")}
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <Brand />
          <GuestNav lang={lang} label={L("التنقل الرئيسي", "Main navigation")} />
          <div className="header-actions">
            <button
              className="icon-btn small"
              aria-label={`${L("تغيير اللغة", "Change language")} ${lang === "ar" ? "EN" : "ع"}`}
              onClick={() => setLang(lang === "ar" ? "en" : "ar")}
            >
              <Globe2 size={18} />
              <span>{lang === "ar" ? "EN" : "ع"}</span>
            </button>
            <button
              className="icon-btn small theme-button"
              aria-label={L("تغيير المظهر", "Toggle theme")}
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            >
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            {user ? (
              <>
                <Link to="/search" className="icon-btn header-member-extra" aria-label={t.search}>
                  <Search size={18} />
                </Link>
                <Link to="/notifications" className="icon-btn header-member-extra" aria-label={t.notifications}>
                  <Bell size={19} />
                </Link>
                <AvatarMenu
                  lang={lang}
                  user={user}
                  label={L("قائمة الحساب", "Account menu")}
                  avatar={<AvatarImage person={user} className="topbar-avatar-img" />}
                  onSignOut={signOut}
                />
              </>
            ) : (
              <GuestActions lang={lang} signInState={signInState} arrow={<ArrowUpLeft size={16} />} />
            )}
            <button
              className="icon-btn mobile-menu"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              aria-label={L("القائمة", "Menu")}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {open && (
        <MobileNav
          lang={lang}
          user={user}
          signInState={signInState}
          onSignOut={signOut}
          label={L("القائمة", "Menu")}
        />
      )}
    </>
  );
}
const SOCIAL_NAMES = { linkedin: "LinkedIn", x: "X", facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok" };
function Footer() {
  const { lang, site } = useApp();
  const [t, L] = useText();
  return (
    <footer className="footer">
      <div className="footer-top">
        <div>
          <Brand />
          <p>
            {L(
              "علاقات مهنية تصنع حركة حقيقية.",
              "Professional connections that lead somewhere real.",
            )}
          </p>
        </div>
        <div>
          <h4 aria-level="2">{t.explore}</h4>
          {FOOTER_EXPLORE.map((i) => (
            <Link key={i.to} to={i.to}>
              {i[lang]}
            </Link>
          ))}
        </div>
        <div>
          <h4 aria-level="2">{L("المنصة", "Platform")}</h4>
          {FOOTER_PLATFORM.map((i) => (
            <Link key={i.to} to={i.to}>
              {i[lang]}
            </Link>
          ))}
        </div>
        <div>
          <h4 aria-level="2">{L("منظومة USAM", "USAM ecosystem")}</h4>
          <a href="https://usamif.com" target="_blank" rel="noreferrer">
            USAM <ExternalLink size={13} />
          </a>
          <a href="https://edu.usamif.com" target="_blank" rel="noreferrer">
            Education <ExternalLink size={13} />
          </a>
          <a href="https://jobs.usamif.com" target="_blank" rel="noreferrer">
            Career & Jobs <ExternalLink size={13} />
          </a>
        </div>
      </div>
      <div className="footer-bottom">
        <span>
          © {new Date().getFullYear()} {pickText(site?.siteName, lang) || "USAM Communities"}
        </span>
        {Object.keys(site?.social || {}).length > 0 && (
          <nav className="footer-social" aria-label={L("روابط التواصل", "Social links")}>
            {Object.entries(site.social).map(([net, url]) => (
              <a key={net} href={url} target="_blank" rel="noopener noreferrer">
                {SOCIAL_NAMES[net] || net}
                <span className="sr-only"> {L("(يفتح في تبويب جديد)", "(opens in a new tab)")}</span>
              </a>
            ))}
          </nav>
        )}
        <span>
          {L(
            "صُممت لتربط الطموح بالناس والفرص.",
            "Built to connect ambition with people and opportunity.",
          )}
        </span>
      </div>
    </footer>
  );
}
export function SectionHead({ eyebrow, title, body, action, href }) {
  return (
    <div className="section-head">
      <div>
        <span className="eyebrow">
          <span className="eyebrow-line" />
          {eyebrow}
        </span>
        <h2>{title}</h2>
        {body && <p>{body}</p>}
      </div>
      {action && (
        <Link className="text-link" to={href}>
          {action}
          <ArrowUpLeft size={ICON.xs} />
        </Link>
      )}
    </div>
  );
}
export function Home() {
  const { user, lang } = useApp();
  const [t, L] = useText();
  const landingPathways = React.useMemo(
    () =>
      personaData.map((p) => ({
        slug: p.slug,
        num: p.num,
        name: p.name,
        icon: p.icon,
        color: p.color,
        audience: L(p.ar, p.en),
        desc: L(p.descAr, p.descEn),
        cta: user ? L("استكشف ←", "Explore →") : L("انضم ←", "Join →"),
      })),
    // L only changes with lang.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, user],
  );
  const landingRef = React.useRef(null);
  const below = useAfterFirstPaint();
  useScrollReveal(landingRef, LANDING_REVEAL, { key: below ? "below" : "hero" });
  // A deep link such as /#communities targets a section that renders one
  // frame late, so scroll to it once it exists.
  useEffect(() => {
    if (!below || !window.location.hash) return;
    document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
  }, [below]);
  useLenis();
  return (
    <div className="landing" ref={landingRef}>
      <HeroScene
        L={L}
        eyebrow={L(HERO_COPY.eyebrow.ar, HERO_COPY.eyebrow.en)}
        lines={HERO_COPY.lines.map((l) => ({ text: L(l.ar, l.en), em: l.em }))}
        body={L(HERO_COPY.body.ar, HERO_COPY.body.en)}
        foot={L(HERO_COPY.foot.ar, HERO_COPY.foot.en)}
        logo={<UsamLogo className="visual-logo on-dark" decorative />}
        pathways={personaData.map((p, n) => ({
          slug: p.slug,
          name: p.name,
          icon: p.icon,
          color: p.color,
          tagline: L(HERO_COPY.pathways[n].tagline.ar, HERO_COPY.pathways[n].tagline.en),
        }))}
        primary={{
          to: user ? "/home" : "/signup",
          label: user ? t.dashboard : t.signup,
          icon: <ArrowUpLeft size={ICON.sm} />,
        }}
        secondary={user ? null : { to: "/login", label: L(HERO_COPY.signin.ar, HERO_COPY.signin.en) }}
        tertiary={{ to: "/communities", label: L(HERO_COPY.explore.ar, HERO_COPY.explore.en) }}
      />
      {/* Everything below the hero renders one frame after the hero paints,
          so the first paint (and LCP) waits only for the hero. */}
      {below ? (
        <>
      <React.Suspense fallback={<div className="pathways" style={{ minHeight: 640 }} aria-hidden="true" />}>
        <PathwaysScroll
          L={L}
          title={L("مساحة واحدة، أربعة مسارات.", "One space, four pathways.")}
          body={L(
            "كل مسار مجتمع حي له أعضاؤه ومنشوراته. مرّر لترى ما يقدمه كل واحد.",
            "Each pathway is a live community with its own members and posts. Scroll to see what each one offers.",
          )}
          pathways={landingPathways}
          loadStats={loadPathwayStats}
        />
      </React.Suspense>
      <Marquee
        className="ticker"
        speed="fast"
        label={L("المسارات", "USAM pathways")}
        items={HERO_COPY.ticker.map((w) => (
          <>
            {L(w.ar, w.en)}
            <span aria-hidden="true">✳</span>
          </>
        ))}
      />
      <section className="section philosophy">
        <div className="wrap philosophy-grid">
          <div className="philosophy-copy">
            <span className="eyebrow">
              <span className="eyebrow-line" />
              {L("لماذا المجتمعات؟", "WHY COMMUNITIES")}
            </span>
            <h2>
              {L(
                "العلاقة الصح ممكن تغيّر كل حاجة.",
                "The right connection changes everything.",
              )}
            </h2>
            <p>
              {L(
                "مجتمع USAM يجمع النقاشات المهنية والفعاليات والخبرات والفرص في مكان واضح. اختَر المجال الذي يخصك، وشارك بما تعرفه، واكتشف ما يمكن أن تبنيه مع الآخرين.",
                "USAM Communities brings professional conversations, events, expertise and opportunities together. Choose your space, contribute what you know, and discover what you can build with others.",
              )}
            </p>
            <Link className="button button-dark" to="/how-it-works">
              {L("كيف تعمل المنصة", "How the platform works")}
              <ArrowUpLeft size={ICON.xs} />
            </Link>
          </div>
          <div className="steps">
            <div className="step">
              <b>01</b>
              <span>
                <Users size={ICON.md} />
                <strong>{L("هويتك واحدة", "One identity")}</strong>
                <small>
                  {L(
                    "ملف مهني يعبر عنك عبر المجتمعات الأربع.",
                    "A professional profile across all four communities.",
                  )}
                </small>
              </span>
            </div>
            <div className="step">
              <b>02</b>
              <span>
                <MessageCircle size={ICON.md} />
                <strong>
                  {L("المحادثة لها هدف", "Conversations with purpose")}
                </strong>
                <small>
                  {L(
                    "منشورات وتجارب وأسئلة بين أشخاص لهم نفس الاهتمام.",
                    "Posts, experiences and questions among people with shared interests.",
                  )}
                </small>
              </span>
            </div>
            <div className="step">
              <b>03</b>
              <span>
                <Target size={ICON.md} />
                <strong>
                  {L("الخطوة التالية أوضح", "A clearer next step")}
                </strong>
                <small>
                  {L(
                    "فعاليات وإرشاد وفرص ترتبط بما تبحث عنه.",
                    "Events, mentorship and opportunities relevant to you.",
                  )}
                </small>
              </span>
            </div>
          </div>
        </div>
      </section>
      <LandingStats
        L={L}
        lang={lang}
        slugs={LANDING_SLUGS}
        programsCount={programs.length}
        roomsCount={rooms.length}
        partners={partners}
        loadStats={loadPathwayStats}
      />
      {/* Testimonials + partner logos: shown only once real ones exist (src/landing/socialProof.js). */}
      <SocialProof L={L} />
      <section className="section wrap">
        <SectionHead
          eyebrow={L("داخل المنصة", "INSIDE THE HUB")}
          title={L("كل شيء يتحرك معك.", "Everything moves with you.")}
          body={L(
            "مسارات عملية تبدأ بالمشاركة وتكبر بالتعاون.",
            "Practical pathways that start with participation and grow into collaboration.",
          )}
        />
        <div className="feature-grid">
          <Link to="/feed" className="feature feature-tall">
            <span className="feature-no">{L(HERO_COPY.features.community.ar, HERO_COPY.features.community.en)}</span>
            <div className="feature-symbol">
              <MessageCircle size={ICON.xl} />
            </div>
            <div>
              <h3>
                {L("نقاشات تستحق وقتك.", "Conversations worth your time.")}
              </h3>
              <p>
                {L(
                  "شارك خبرتك، اسأل، وتابع ما يجري داخل مجتمعك المهني.",
                  "Share your expertise, ask questions and follow your community.",
                )}
              </p>
              <span className="text-link">
                {t.feed}
                <ArrowUpLeft size={ICON.xs} />
              </span>
            </div>
          </Link>
          <Link to="/events" className="feature feature-orange">
            <span className="feature-no">{L(HERO_COPY.features.gather.ar, HERO_COPY.features.gather.en)}</span>
            <CalendarDays size={ICON.lg} />
            <h3>{L("تقابلوا في الحقيقة.", "Meet beyond the screen.")}</h3>
            <p>
              {L(
                "فعاليات وحوارات عملية يجمعها المجتمع.",
                "Events and practical conversations powered by the community.",
              )}
            </p>
            <span className="text-link">
              {t.events}
              <ArrowUpLeft size={ICON.xs} />
            </span>
          </Link>
          <Link to="/mentors" className="feature feature-green">
            <span className="feature-no">{L(HERO_COPY.features.grow.ar, HERO_COPY.features.grow.en)}</span>
            <Lightbulb size={ICON.lg} />
            <h3>{L("خبرة تختصر الطريق.", "Guidance that goes further.")}</h3>
            <p>
              {L(
                "اعثر على مرشدين يفتحون لك زاوية جديدة.",
                "Find mentors who can offer a new perspective.",
              )}
            </p>
            <span className="text-link">
              {t.mentors}
              <ArrowUpLeft size={ICON.xs} />
            </span>
          </Link>
        </div>
      </section>
      <section className="section integration">
        <div className="wrap integration-inner">
          <div>
            <span className="eyebrow">
              <span className="eyebrow-line" />
              {L("منظومة متصلة", "A CONNECTED ECOSYSTEM")}
            </span>
            <h2>
              {L("هنا تبدأ العلاقة.", "Connections start here.")}
              <br />
              <em>
                {L(
                  "والرحلة تكمل مع USAM.",
                  "Your journey continues with USAM.",
                )}
              </em>
            </h2>
            <p>
              {L(
                "التعليم، التطور المهني، العمل الحر، والوظائف لكل منها منصتها المتخصصة. المجتمعات تساعدك تكتشف الأشخاص والخطوة المناسبة. الانتقال بين المنتجات يتم بروابط واضحة؛ ربط الحسابات الموحد ما زال قيد التكامل.",
                "Education, career growth, freelancing and jobs each have their own product. Communities helps you discover people and the next step. Product links are available; unified account integration is still in progress.",
              )}
            </p>
          </div>
          <div className="integration-map">
            <a href="https://edu.usamif.com" target="_blank" rel="noreferrer">
              <BookOpen size={ICON.md} />
              USAM Education
              <ExternalLink size={ICON.xs} />
            </a>
            <a href="https://jobs.usamif.com" target="_blank" rel="noreferrer">
              <BriefcaseBusiness size={ICON.md} />
              USAM Career & Jobs
              <ExternalLink size={ICON.xs} />
            </a>
            <a
              href="https://freelancing-platform.usamif.com"
              target="_blank"
              rel="noreferrer"
            >
              <PenLine size={ICON.md} />
              USAM Freelancing
              <ExternalLink size={ICON.xs} />
            </a>
            <div>
              <span className="integration-dot" />
              <strong>USAM Communities</strong>
              <small>{L("أنت هنا", "YOU ARE HERE")}</small>
            </div>
          </div>
        </div>
      </section>
      <section className="section wrap cta-section">
        <div className="cta-card">
          <span className="eyebrow">
            <span className="eyebrow-line" />
            {L("خطوتك تبدأ هنا", "YOUR NEXT MOVE STARTS HERE")}
          </span>
          <h2>
            {L("المكان المناسب يغيّر", "The right space changes")}
            <br />
            {L("شكل الفرصة.", "what’s possible.")}
          </h2>
          <p>
            {L(
              "اختَر مجتمعك، وابدأ بمحادثة تستحق أن تُبنى عليها خطوة.",
              "Choose your community and start a conversation worth building on.",
            )}
          </p>
          <Magnetic>
            <Link className="button button-light" to={user ? "/home" : "/signup"}>
              {user ? t.dashboard : t.signup}
              <ArrowUpLeft size={ICON.md} />
            </Link>
          </Magnetic>
          <span className="cta-decor" aria-hidden="true">✳</span>
        </div>
      </section>
        </>
      ) : (
        <div className="landing-below-placeholder" aria-hidden="true" />
      )}
    </div>
  );
}
export function Protected({ children }) {
  const { user, ready, onboarding } = useApp(),
    location = useLocation();
  const [t] = useText();
  if (!ready) return <div className="auth-loading">{t.loading}</div>;
  // New members open /welcome once. Only the home page is redirected, so a
  // link the member followed (an event, a post) still opens as asked.
  if (user && onboarding?.pending && location.pathname === "/home") return <Navigate to="/welcome" replace />;
  if (!user)
    return (
      <Navigate
        to="/login"
        state={{ from: location.pathname + location.search, protectedPage: true }}
        replace
      />
    );
  return <AppShell>{children}</AppShell>;
}
export // Shared avatar renderer: photo when present, initial otherwise.
function AvatarImage({ person, className = "profile-avatar" }) {
  return (
    <span className={className}>
      {person?.avatarUrl ? (
        <img src={person.avatarUrl} alt="" loading="lazy" />
      ) : (
        person?.name?.charAt(0)
      )}
    </span>
  );
}
// FE-10 first-run tour: 3 steps, shown once per signed-in member. The seen
// flag lives in this browser only (localStorage), so no server change.
const tourKey = (id) => `usam-tour-seen-${id}`;
function tourSeen(id) {
  try {
    return localStorage.getItem(tourKey(id)) === "1";
  } catch {
    return true; // storage blocked: never nag on every page
  }
}
function markTourSeen(id) {
  try {
    localStorage.setItem(tourKey(id), "1");
  } catch {
    /* storage blocked: nothing to remember */
  }
}
function FirstRunTour({ userId, onClose }) {
  const [, L] = useText();
  const [step, setStep] = useState(0);
  const nextRef = React.useRef(null);
  const close = React.useCallback(() => {
    markTourSeen(userId);
    onClose();
  }, [userId, onClose]);
  const steps = [
    {
      title: L("انضم إلى مجتمع", "Join a community"),
      body: L(
        "افتح المجتمعات واختر مجتمعًا يناسبك ثم اضغط انضمام.",
        "Open Communities, pick one that fits you and choose Join.",
      ),
      to: "/communities",
      link: L("افتح المجتمعات", "Open Communities"),
    },
    {
      title: L("اكتب منشورًا", "Write a post"),
      body: L(
        "شارك فكرة أو سؤالًا مع الآخرين من صفحة المنشورات.",
        "Share an idea or a question with others in the feed.",
      ),
      to: "/feed",
      link: L("افتح المنشورات", "Open the feed"),
    },
    {
      title: L("سجّل في فعالية", "Find an event"),
      body: L(
        "تصفح الفعاليات وسجّل في ما يهمك. تجدها لاحقًا في فعالياتي.",
        "Browse events and register for what you like. Find them later in My events.",
      ),
      to: "/events",
      link: L("افتح الفعاليات", "Open Events"),
    },
  ];
  const s = steps[step];
  const last = step === steps.length - 1;
  return (
    <Dialog className="tour-overlay" aria-labelledby="tour-title" aria-describedby="tour-body" initialFocusRef={nextRef} onClose={close}>
      <div className="tour-card" data-testid="tour">
        <p className="tour-count" role="status">
          {L(`الخطوة ${step + 1} من ${steps.length}`, `Step ${step + 1} of ${steps.length}`)}
        </p>
        <h2 id="tour-title">{s.title}</h2>
        <p id="tour-body">{s.body}</p>
        <Link to={s.to} className="text-link" onClick={close}>
          {s.link}
        </Link>
        <div className="tour-actions">
          <button type="button" className="button button-outline" onClick={close}>
            {L("تخطي", "Skip")}
          </button>
          {step > 0 && (
            <button type="button" className="button button-outline" onClick={() => setStep(step - 1)}>
              {L("السابق", "Back")}
            </button>
          )}
          <button type="button" className="button button-accent" ref={nextRef} onClick={() => (last ? close() : setStep(step + 1))}>
            {last ? L("تم", "Done") : L("التالي", "Next")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
export // Mounted in the signed-in layout. Never on admin pages.
// This is the only place the tour mounts. Help's "Show the tour again" asks for it with an event.
const TOUR_EVENT = "usam-show-tour";
export // manualOnly (public pages, e.g. Help): it opens only when asked, never by itself.
// eslint-disable-next-line react/prop-types -- internal component
function AutoTour({ manualOnly = false }) {
  const { user, onboarding } = useApp();
  const { pathname } = useLocation();
  const [closedFor, setClosedFor] = useState(null);
  const [again, setAgain] = useState(false);
  useEffect(() => {
    const open = () => setAgain(true);
    window.addEventListener(TOUR_EVENT, open);
    return () => window.removeEventListener(TOUR_EVENT, open);
  }, []);
  const onClose = React.useCallback(() => {
    setClosedFor(user?.id);
    setAgain(false);
  }, [user?.id]);
  if (!user || pathname.startsWith("/admin")) return null;
  // The welcome wizard comes first: no tour on /welcome, and none while the
  // wizard is still open. It shows once the wizard is finished or skipped.
  if (pathname.startsWith("/welcome") || onboarding?.pending) return null;
  if (!again && (manualOnly || closedFor === user.id || tourSeen(user.id))) return null;
  return <FirstRunTour userId={user.id} onClose={onClose} />;
}
export function NotFound() {
  const [t, L] = useText();
  return (
    <div className="not-found">
      <LottieStage name="empty" loop size={140} className="not-found-orbit" />
      <span className="not-found-code">
        {[..."404"].map((d, i) => (
          <b key={i} style={{ "--i": i }}>
            {d}
          </b>
        ))}
      </span>
      <h1>{L("الصفحة مش هنا.", "This page isn’t here.")}</h1>
      <p>
        {L(
          "ارجع للرئيسية واستكشف المساحات المتاحة.",
          "Go back and explore the available spaces.",
        )}
      </p>
      <Link to="/" className="button button-accent">
        {t.home}
        <ArrowUpLeft size={17} />
      </Link>
    </div>
  );
}
export function Forbidden() {
  const [t, L] = useText();
  return (
    <div className="not-found">
      <LottieStage name="empty" loop size={140} className="not-found-orbit" />
      <span className="not-found-code">
        {[..."403"].map((d, i) => (
          <b key={i} style={{ "--i": i }}>
            {d}
          </b>
        ))}
      </span>
      <h1>{L("لا تملك صلاحية الوصول لهذه الصفحة.", "You don't have access to this page.")}</h1>
      <p>
        {L(
          "قد تحتاج صلاحية أعلى أو حسابًا موثقًا. تواصل مع فريق الإدارة إذا كنت تتوقع وصولًا.",
          "You may need a higher role or a verified account. Contact an admin if you expect access.",
        )}
      </p>
      <Link to="/home" className="button button-accent">
        {t.dashboard}
        <ArrowUpLeft size={17} />
      </Link>
    </div>
  );
}
export // Site-wide notice managed in Admin → CMS (key: site_announcement, published).
// Rendered as plain text (never HTML), so CMS content can't inject markup.
function AnnouncementBanner() {
  const { platform, site, lang, user } = useApp();
  // The banner saved in admin Settings (already limited to its dates by the
  // server) wins; the CMS notice is the fallback, as before.
  const banner = bannerFor(site, platform.content?.site_announcement, lang);
  // Round 8: a saved banner can be dismissed. A signed-in member's choice is
  // stored on the server, a guest's in this browser. A changed notice has a new key.
  const [dismissedKey, setDismissedKey] = React.useState(() => {
    try {
      return localStorage.getItem("usam.banner.dismissed");
    } catch {
      return null;
    }
  });
  const key = banner?.key || null;
  React.useEffect(() => {
    if (!user || !key) return undefined;
    let live = true;
    api("/me/prefs")
      .then((x) => live && x?.bannerDismissedKey !== undefined && setDismissedKey(x.bannerDismissedKey))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user, key]);
  if (!banner || (key && dismissedKey === key)) return null;
  const dismiss = () => {
    setDismissedKey(key);
    if (user) api("/me/prefs", { method: "PUT", body: JSON.stringify({ bannerDismissedKey: key }) }).catch(() => {});
    else
      try {
        localStorage.setItem("usam.banner.dismissed", key);
      } catch {
        // storage blocked: the notice comes back on reload
      }
  };
  const body = <span>{banner.text}</span>;
  return (
    <div className={`announcement-banner announcement-${banner.level}`} role="status">
      <Info size={16} />
      {!banner.link ? (
        body
      ) : banner.link.startsWith("/") ? (
        <Link to={banner.link}>{body}</Link>
      ) : (
        <a href={banner.link} target="_blank" rel="noopener noreferrer">
          {body}
          <span className="sr-only"> {lang === "ar" ? "(يفتح في تبويب جديد)" : "(opens in a new tab)"}</span>
        </a>
      )}
      {key && (
        <button type="button" className="announcement-dismiss" onClick={dismiss} aria-label={lang === "ar" ? "إخفاء الإشعار" : "Dismiss notice"} data-testid="banner-dismiss">
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
// FE-05 (COM-FE-02): a short fade on every page change. It restarts a CSS
// animation on <main> and does not remount the page, so no state is lost.
// Admin pages use the shorter admin fade. Off under reduced motion (CSS).
// Motion PR 1: after the first client-side page change, the fade also rises
// 8px (.page-rise). The first page load only fades.
const firstPagePath = typeof window === "undefined" ? "" : window.location.pathname;
// True when the static landing shell painted this page (public/boot.js).
const BOOTED_HOME = typeof document !== "undefined" && document.documentElement.classList.contains("boot-home");
export function usePageFade() {
  const ref = React.useRef(null);
  const { pathname } = useLocation();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove("page-fade", "page-fade-admin", "page-rise");
    void el.offsetWidth; // restart the animation
    // Route change (not the first load): move focus to <main> so a screen
    // reader announces the new page and keyboard users start at its top. A
    // page that already moved focus inside itself (an error heading) keeps it,
    // and so does an open dialog (the first-run tour opens with the new page).
    if (pathname !== firstPagePath) {
      const active = document.activeElement;
      const keep = active && active !== document.body && (el.contains(active) || active.closest('[aria-modal="true"]'));
      if (!keep || active === el) el.focus({ preventScroll: true });
    }
    // The landing shell already painted the page: no fade over it.
    if (pathname === firstPagePath && BOOTED_HOME) return;
    el.classList.add(pathname.startsWith("/admin") ? "page-fade-admin" : "page-fade");
    if (pathname !== firstPagePath) el.classList.add("page-rise");
  }, [pathname]);
  // Motion PR 6a: every page gets life. Cards and list rows fade up as they
  // load or scroll in (faster in admin), and public card grids tilt on hover.
  const admin = pathname.startsWith("/admin");
  useScrollReveal(ref, APP_REVEAL, { live: true, key: pathname });
  useTiltGroup(ref, admin ? "" : APP_TILT);
  return ref;
}
export function PublicLayout({ children }) {
  const fadeRef = usePageFade();
  return (
    <>
      <AnnouncementBanner />
      <Header />
      <main id="main" tabIndex="-1" ref={fadeRef}>
        <PageSlot>{children}</PageSlot>
      </main>
      <Footer />
      <AutoTour manualOnly />
    </>
  );
}
// True when the server left the readable session hint (server/session-hint.js).
// Only a hint for the first paint; GET /me decides who is signed in.
export function hasSessionHint() {
  return typeof document !== "undefined" && /(?:^|;\s*)usam_s=1(?:;|$)/.test(document.cookie);
}
// The member shell without its content, drawn while GET /me is pending for a
// browser that has a session. Same boxes as AppShell, so nothing moves when the
// real shell replaces it (no layout flash, CLS stays near 0).
function ShellSkeleton() {
  return (
    <div className="app-shell shell-skeleton" aria-busy="true" data-testid="shell-skeleton">
      <aside className="sidebar" aria-hidden="true" />
      <div className="app-body">
        <header className="app-topbar" aria-hidden="true" />
        <main id="main" className="app-main" tabIndex="-1">
          <div className="page-pending" />
        </main>
      </div>
    </div>
  );
}
export // bare: a page that brings its own public layout (hero, sections); a signed-in
// member sees it inside the app shell, a visitor sees it unchanged.
// While GET /me is pending, a browser with a session shows the neutral member
// shell skeleton and the page itself is not mounted yet: it mounts once, in the
// right layout, so it fetches once and is never re-created.
function RouteFrame({ children, protectedRoute = false, bare = false }) {
  const { user, ready } = useApp();
  if (protectedRoute) return <Protected>{children}</Protected>;
  if (!ready && hasSessionHint()) return <ShellSkeleton />;
  return user ? (
    <AppShell>{children}</AppShell>
  ) : (
    <PublicLayout>
      {bare ? children : <div className="public-app-page wrap">{children}</div>}
    </PublicLayout>
  );
}
// Marks <html data-motion-tier> for the whole app (CSS follows the same tier as JS).
export function TierMark() {
  useTierAttribute();
  return null;
}
export function RouteMeta() {
  const { pathname } = useLocation(),
    { lang, site } = useApp();
  useDocumentMeta({ ...metaFor(pathname, lang), pathname, site, lang });
  return null;
}
export // Old address -> /me/activity, keeping the query string (?tab=preferences).
function ToMeActivity({ tab }) {
  const { search } = useLocation();
  const q = new URLSearchParams(search);
  if (tab && !q.get("tab")) q.set("tab", tab);
  const qs = q.toString();
  return <Navigate to={`/me/activity${qs ? `?${qs}` : ""}`} replace />;
}
