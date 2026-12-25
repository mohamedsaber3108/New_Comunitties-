import { useLocation, useNavigate, Link, useSearchParams } from "react-router-dom";
import React, { useState, useEffect } from "react";
import { PageHeader } from "../components/PageHeader.jsx";
import { SignInLink } from "../auth/AuthParts.jsx";
import { ArrowUpLeft, Shield, Pin, X, Heart, MessageCircle, Bookmark, Share2, Flag, MoreHorizontal, Link2, CalendarDays, Gift, Users, Building2, Lightbulb, Search, MapPin, Check, Copy, Layers, Target, Handshake, BadgeCheck } from "lucide-react";
import { Empty as StateEmpty, Loading, ErrorState, useStagger } from "../ui.jsx";
import { CountUp, Burst } from "../motion/index.js";
import { MentionText } from "../MentionSuggest.jsx";
import { RichBody } from "../RichText.jsx";
import { BottomSheet, useIsMobile } from "../BottomSheet.jsx";
import { PollCard } from "../PollCard.jsx";
import { programs, rooms, partners } from "../hub-content.js";
import { useApp, useText, api, PREVIEW_MODE, personaData, AvatarImage } from "../core.jsx";
import { ask } from "../ask.jsx";
import { dateTime, day, eventTime } from "../dates.js";

export // FE-01b: a page tab kept in the address (?tab=), so browser Back and
// Forward move between tabs. Only a key in `allowed` is used; anything else
// falls back. Clicking the open tab adds no history entry.
function useTabParam(allowed, fallback) {
  const location = useLocation(),
    navigate = useNavigate();
  const asked = new URLSearchParams(location.search).get("tab");
  const tab = allowed.includes(asked) ? asked : fallback;
  const setTab = React.useCallback(
    (key) => {
      if (key !== tab) navigate({ search: `?tab=${encodeURIComponent(key)}` });
    },
    [navigate, tab],
  );
  return [tab, setTab];
}
export // FE-01b: send a signed-out visitor to sign in inside the app (no page
// reload), and bring them back to this page afterwards (Login reads
// location.state.from).
function useAskSignIn() {
  const location = useLocation(),
    navigate = useNavigate();
  return React.useCallback(
    () => navigate("/login", { state: { from: location.pathname + location.search } }),
    [navigate, location.pathname, location.search],
  );
}
export function PageHero({ eyebrow, title, body, icon, ...nav }) {
  const { lang, user } = useApp();
  return <PageHeader variant="hero" lang={lang} signedIn={!!user} eyebrow={eyebrow} title={title} description={body} icon={icon} {...nav} />;
}
export // The shared Empty (src/ui.jsx) takes the action as a node; screens here pass
// action text plus href, so this turns that pair into a router link.
// eslint-disable-next-line react/prop-types -- internal component
function Empty({ action, href, ...rest }) {
  const link =
    typeof action !== "string" ? action : action && href === "/login" ? (
      <SignInLink className="button button-outline">
        {action}
        <ArrowUpLeft size={16} />
      </SignInLink>
    ) : action && href ? (
      <Link className="button button-outline" to={href}>
        {action}
        <ArrowUpLeft size={16} />
      </Link>
    ) : null;
  return <StateEmpty {...rest} action={link} />;
}
export // The states of a loaded screen (COM-ADM-02): loading, no permission, error,
// and stale (a refresh failed but the last good data is still shown, with
// its time). A failure never renders as zeros: the error replaces the data,
// or the old data stays under a warning. Empty lists stay with each screen.
// Pass a useData result with stateOf(x) to get stale data and a real retry.
function stateOf(x) {
  return { loading: x.loading, error: x.error, stale: x.stale, updatedAt: x.updatedAt, onRetry: x.reload };
}
export // eslint-disable-next-line react/prop-types -- internal component, props documented above
function Loadable({ loading, error, onRetry, stale, updatedAt, children }) {
  const [t, L] = useText();
  const { lang } = useApp();
  const retry = onRetry || (() => window.location.reload());
  if (loading) return <Loading label={t.loading} />;
  if (error === "forbidden" || error === "super_admin_required")
    return (
      <Empty
        icon={Shield}
        title={L("ليس لديك صلاحية لهذا القسم", "You do not have access to this section")}
        body={L("اطلب الصلاحية من مدير عام.", "Ask a super admin for access.")}
      />
    );
  if (error === "mfa_setup_required")
    return (
      <Empty
        icon={Shield}
        title={L("فعّل التحقق بخطوتين أولًا", "Turn on two-factor sign-in first")}
        body={L("صفحات الطاقم تحتاج التحقق بخطوتين.", "Staff pages need two-factor sign-in.")}
        action={L("افتح الإعدادات", "Open Settings")}
        href="/settings"
      />
    );
  // A permission refusal wins over old data: never keep showing it.
  if (error && stale)
    return (
      <>
        <ErrorState
          stale
          title={`${L("تعذّر التحديث. هذه بيانات من", "Could not refresh. Showing data from")} ${
            updatedAt ? new Date(updatedAt).toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-GB") : ""
          }`}
          retryLabel={t.retry}
          onRetry={retry}
        />
        {children}
      </>
    );
  if (error) return <ErrorState title={t.error} retryLabel={t.retry} onRetry={retry} />;
  return children;
}
export // Extra pages for a keyset-paged list (T-21). The first page comes from
// useData; "Load more" appends the next page. A new refresh starts over.
function useMorePages(base, first, refresh) {
  const key = `${base}|${refresh}`;
  const [more, setMore] = useState({ key: null, items: [], cursor: null });
  const [busy, setBusy] = useState(false);
  // The error belongs to one list version, so a refresh clears it.
  const [failed, setFailed] = useState({ key: null, msg: "" });
  const error = failed.key === key ? failed.msg : "";
  const setError = (msg) => setFailed({ key, msg });
  const statusRef = React.useRef(null);
  const fresh = more.key === key;
  const extra = fresh ? more.items : [];
  const cursor = fresh ? more.cursor : first?.nextCursor || null;
  async function loadMore() {
    if (!cursor || busy) return;
    setBusy(true);
    setError("");
    try {
      const sep = base.includes("?") ? "&" : "?";
      const r = await api(`${base}${sep}cursor=${encodeURIComponent(cursor)}`);
      setMore({ key, items: [...extra, ...(r.items || [])], cursor: r.nextCursor || null });
      // The button goes away on the last page: keep keyboard focus nearby.
      if (!r.nextCursor) setTimeout(() => statusRef.current?.focus(), 0);
    } catch (e) {
      setError(e.message || "request_failed");
    } finally {
      setBusy(false);
    }
  }
  return { items: [...(first?.items || []), ...extra], hasMore: !!cursor, loadMore, busy, error, statusRef };
}
export // A "Load more" button that keeps keyboard focus and announces the count.
function loadMoreRow(list, L, live = true) {
  return (
    <div className="pagination-row">
      <span {...(live ? { role: "status", "aria-live": "polite" } : {})} tabIndex={-1} ref={list.statusRef}>
        {L(`المعروض: ${list.items.length}`, `Showing ${list.items.length}`)}
      </span>
      {list.hasMore && (
        // Not disabled while loading, so keyboard focus stays on it;
        // a second click is ignored by loadMore.
        <button className="button button-outline" aria-busy={list.busy} onClick={list.loadMore}>
          {list.busy ? L("جارٍ التحميل…", "Loading…") : L("عرض المزيد", "Load more")}
        </button>
      )}
      {list.error && (
        <span role="alert">{L("تعذّر تحميل المزيد. حاول مرة أخرى.", "Could not load more. Try again.")}</span>
      )}
    </div>
  );
}
export function useData(url, refresh = 0, enabled = true) {
  const [data, setData] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [loadedUrl, setLoadedUrl] = useState(null),
    [updatedAt, setUpdatedAt] = useState(null),
    [retries, setRetries] = useState(0);
  useEffect(() => {
    let active = true;
    if (!enabled || !url) {
      setData(null);
      setLoading(false);
      setError("");
      return () => {
        active = false;
      };
    }
    // A refresh of the SAME url keeps showing the current data (no skeleton
    // flash on every live update); a different url starts clean.
    const sameUrl = loadedUrl === url && data !== null;
    if (!sameUrl) {
      setData(null);
      setLoading(true);
    }
    setError("");
    const target = url;
    api(url)
      .then((x) => {
        if (!active) return;
        setData(x);
        setLoadedUrl(target);
        setUpdatedAt(Date.now());
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [url, refresh, enabled, retries]);
  // stale: the last refresh failed but data from an earlier load of the same
  // url is still held (shown with its time, never replaced by zeros).
  const stale = !!error && data !== null && loadedUrl === url;
  return { data, loading, error, stale, updatedAt, reload: () => setRetries((n) => n + 1) };
}
// A code the member needs later (a ticket, a perk): shown, with a copy button.
export function SavedCode({ label, code }) {
  const { setToast } = useApp();
  const [, L] = useText();
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setToast(L("تم نسخ الكود", "Code copied"));
    } catch {
      setToast(L("تعذّر النسخ. انسخ الكود يدويًا.", "Could not copy. Please copy the code by hand."));
    }
  }
  return (
    <div className="saved-code">
      <span>{label}</span>
      <strong dir="ltr" translate="no">{code}</strong>
      <button type="button" className="button button-outline small-button" onClick={copy} aria-label={`${L("انسخ", "Copy")} ${label}`}>
        <Copy size={15} aria-hidden="true" />
        {L("انسخ", "Copy")}
      </button>
    </div>
  );
}
export function AppHeading({ eyebrow, title, description, action, headingRef, ...nav }) {
  const { lang, user } = useApp();
  return <PageHeader lang={lang} signedIn={!!user} eyebrow={eyebrow} title={title} description={description} actions={action} headingRef={headingRef} {...nav} />;
}
// Images attached to a post. Width/height come from the server so the layout
// does not jump while images load.
function PostImages({ images }) {
  if (!images?.length) return null;
  return (
    <div className={`post-images count-${Math.min(images.length, 4)}`}>
      {images.map((img) => (
        <a key={img.id} href={img.url} target="_blank" rel="noopener noreferrer">
          <img
            src={img.url}
            alt={img.alt || ""}
            width={img.width || undefined}
            height={img.height || undefined}
            loading="lazy"
            decoding="async"
          />
        </a>
      ))}
    </div>
  );
}
export // A stat value: whole numbers count up once when seen; anything else (money,
// %, decimals) shows as it is. Same digits as before (no grouping).
// eslint-disable-next-line react/prop-types -- internal component, a number or text
function Num({ value }) {
  return Number.isInteger(value) ? <CountUp value={value} plain /> : value;
}
// How recent your own post must be to slide in when a list first mounts.
const JUST_POSTED_MS = 15000;
// Link preview under a post (round 8). Only when the owner switched the flag
// linkpreview.enabled on; the server does the fetching, so a failure is simply
// no card. Text only: title, description and host, opened in a new tab.
const URL_IN_TEXT = /https?:\/\/[^\s<>"')]+/i;
// eslint-disable-next-line react/prop-types -- small local component; the app has no PropTypes dependency.
function LinkPreviewCard({ body }) {
  const { platform, user } = useApp();
  const url = platform?.flags?.["linkpreview.enabled"] === true && user ? String(body || "").match(URL_IN_TEXT)?.[0] : null;
  const { data } = useData(url ? `/link-preview?url=${encodeURIComponent(url)}` : "", 0, !!url);
  const p = data?.preview;
  if (!p) return null;
  return (
    <a className="link-preview" href={p.url} target="_blank" rel="noopener noreferrer nofollow ugc">
      <strong dir="auto">{p.title || p.host}</strong>
      {p.description && <span dir="auto">{p.description}</span>}
      <small dir="ltr">{p.host}</small>
    </a>
  );
}

export function PostList({ posts, onChange, stagger }) {
  const { user, setToast } = useApp();
  const [t, L] = useText();
  const askSignIn = useAskSignIn();
  // Motion PR 5: a like pops the heart and bursts a few sparks.
  const [bursts, setBursts] = useState({});
  // Posts that arrive at the top after the list first showed (a new post,
  // a refresh) slide in with a highlight. Load more adds at the end, so it
  // never counts.
  // The list as given (an alias, so the motion code reads one name).
  const list = posts || [];
  const [known, setKnown] = useState(() => ({ ids: new Set(list.map((p) => p.id)), fresh: new Set() }));
  const lead = [];
  for (const p of list) {
    if (known.ids.has(p.id)) break;
    lead.push(p.id);
  }
  const unseen = list.filter((p) => !known.ids.has(p.id));
  if (unseen.length) {
    const ids = new Set(known.ids);
    const fresh = new Set(known.fresh);
    unseen.forEach((p) => ids.add(p.id));
    // A filter switch brings a whole new list: nothing in it is "new".
    const sameList = lead.length < list.length;
    if (known.ids.size && sameList) lead.forEach((id) => fresh.add(id));
    setKnown({ ids, fresh });
  }
  // Your own post from the last few seconds also counts, for the case where
  // the list was empty and only now mounts with it.
  const [mountedAt] = useState(() => Date.now());
  const justPosted = (p) => p.own && new Date(p.createdAt).getTime() > mountedAt - JUST_POSTED_MS;
  const mobile = useIsMobile();
  const [sheet, setSheet] = useState(null);
  const isStaff = ["moderator", "admin", "super_admin"].includes(user?.role);
  const postUrl = (p) => location.origin + (PREVIEW_MODE ? "/#/" : "/") + `posts/${p.id}`;
  async function copyLink(p) {
    try {
      await navigator.clipboard.writeText(postUrl(p));
      setToast(L("تم نسخ الرابط", "Link copied"));
    } catch {
      setToast(L("تعذّر نسخ الرابط", "Could not copy the link"));
    }
  }
  async function togglePin(p) {
    try {
      await api(`/posts/${p.id}/pin`, { method: p.pinned ? "DELETE" : "POST" });
      setToast(p.pinned ? L("أُلغي التثبيت", "Post unpinned") : L("تم تثبيت المنشور", "Post pinned"));
      onChange?.();
    } catch (e) {
      setToast(e.message);
    }
  }
  async function report(p) {
    const reason = await ask({
      title: L("الإبلاغ عن المنشور", "Report this post"),
      confirm: L("إرسال البلاغ", "Send report"),
      field: { label: L("سبب الإبلاغ", "Reason for report"), hint: L("٨ أحرف على الأقل", "At least 8 characters"), min: 8, max: 400 },
    });
    if (!reason) return;
    try {
      await api("/reports", { method: "POST", body: JSON.stringify({ postId: p.id, reason }) });
      setToast(L("وصل البلاغ للمراجعة", "Report submitted for review"));
    } catch (e) {
      setToast(e.message);
    }
  }
  async function toggle(p, type) {
    if (!user) return askSignIn();
    if (type === "reaction" && !p.liked) setBursts((b) => ({ ...b, [p.id]: (b[p.id] || 0) + 1 }));
    try {
      await api(`/posts/${p.id}/${type}`, {
        method: (type === "reaction" ? p.liked : p.saved) ? "DELETE" : "PUT",
      });
      onChange?.();
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="post-list">
      {posts.map((p, i) => {
        const st = stagger?.(p.id, i);
        return (
        <article className={`post-card${st?.className || ""}${known.fresh.has(p.id) || justPosted(p) ? " post-new" : ""}`} style={st?.style} key={p.id}>
          <div className="post-top">
            <Link to={`/members/${p.author?.username}`} className="avatar">
              {p.author?.name?.charAt(0) || "U"}
            </Link>
            <div>
              <Link
                to={`/members/${p.author?.username}`}
                className="post-author"
                dir="auto"
              >
                {p.author?.name}
              </Link>
              <div className="post-meta">
                {p.community?.nameEn} <span>·</span>{" "}
                {day(p.createdAt, L)}
                {p.editedAt && <> <span>·</span> <span title={dateTime(p.editedAt, L)}>{L("معدّل", "Edited")}</span></>}
                {p.pinned && (
                  <span className="pinned-badge">
                    <Pin size={12} aria-hidden="true" /> {L("مثبّت", "Pinned")}
                  </span>
                )}
              </div>
            </div>
            {p.own && (
              <button
                className="icon-btn post-more"
                aria-label={L("حذف المنشور", "Delete post")}
                onClick={async () => {
                  if (await ask({ title: L("حذف المنشور؟", "Delete this post?"), confirm: L("حذف", "Delete") })) {
                    await api(`/posts/${p.id}`, { method: "DELETE" });
                    onChange?.();
                  }
                }}
              >
                <X size={17} />
              </button>
            )}
          </div>
          {p.bodyRich ? (
            // A rich body can hold links, so it is not itself a link (no nested anchors).
            <div className="post-body post-body-rich">
              <RichBody rich={p.bodyRich} text={p.body} />
            </div>
          ) : (
            <Link to={`/posts/${p.id}`} className="post-body" dir="auto">
              <MentionText text={p.body} links={false} />
            </Link>
          )}
          <LinkPreviewCard body={p.body} />
          <PostImages images={p.images} />
          <PollCard
            poll={p.poll}
            user={user}
            L={L}
            onSignIn={askSignIn}
            onVote={async (optionId) => {
              try {
                await api(`/polls/${p.poll.id}/vote`, { method: "POST", body: JSON.stringify({ optionId }) });
              } catch (e) {
                setToast(e.message);
              }
              onChange?.();
            }}
          />
          <div className="post-actions">
            <button
              onClick={() => toggle(p, "reaction")}
              className={`post-react${p.liked ? " selected" : ""}`}
              aria-pressed={!!p.liked}
            >
              <span className={bursts[p.id] ? "usam-pop" : ""} key={bursts[p.id] || 0}>
                <Heart size={17} fill={p.liked ? "currentColor" : "none"} />
              </span>
              <Burst fire={bursts[p.id] || 0} />
              <span className="usam-count-spring" key={p.reactionsCount}>
                {p.reactionsCount}
              </span>
            </button>
            <Link to={`/posts/${p.id}`}>
              <MessageCircle size={17} />
              {p.commentsCount}
            </Link>
            {!mobile && (
              <>
                <button onClick={() => toggle(p, "bookmark")} className={p.saved ? "selected" : ""}>
                  <Bookmark size={17} fill={p.saved ? "currentColor" : "none"} />
                  {t.saved}
                </button>
                <button onClick={() => copyLink(p)}>
                  <Share2 size={17} />
                  {L("مشاركة", "Share")}
                </button>
                {isStaff && (
                  <button aria-pressed={!!p.pinned} onClick={() => togglePin(p)}>
                    <Pin size={16} fill={p.pinned ? "currentColor" : "none"} />
                    {p.pinned ? L("إلغاء التثبيت", "Unpin") : L("تثبيت", "Pin")}
                  </button>
                )}
                {user && !p.own && (
                  <button aria-label={L("إبلاغ عن المنشور", "Report post")} onClick={() => report(p)}>
                    <Flag size={16} />
                  </button>
                )}
              </>
            )}
            {mobile && (
              <button aria-haspopup="dialog" aria-label={L("المزيد من الإجراءات", "More actions")} onClick={() => setSheet({ kind: "menu", post: p })}>
                <MoreHorizontal size={18} />
                {L("المزيد", "More")}
              </button>
            )}
          </div>
        </article>
        );
      })}
      {sheet && (
        <BottomSheet
          label={sheet.kind === "share" ? L("مشاركة المنشور", "Share post") : L("إجراءات المنشور", "Post actions")}
          onClose={() => setSheet(null)}
        >
          <ul className="sheet-list">
            {sheet.kind === "menu" ? (
              <>
                <li>
                  <button
                    onClick={() => {
                      toggle(sheet.post, "bookmark");
                      setSheet(null);
                    }}
                  >
                    <Bookmark size={18} fill={sheet.post.saved ? "currentColor" : "none"} />
                    {sheet.post.saved ? L("إزالة من المحفوظات", "Remove from saved") : t.saved}
                  </button>
                </li>
                <li>
                  <button onClick={() => setSheet({ kind: "share", post: sheet.post })}>
                    <Share2 size={18} />
                    {L("مشاركة", "Share")}
                  </button>
                </li>
                {isStaff && (
                  <li>
                    <button
                      onClick={() => {
                        togglePin(sheet.post);
                        setSheet(null);
                      }}
                    >
                      <Pin size={18} />
                      {sheet.post.pinned ? L("إلغاء التثبيت", "Unpin") : L("تثبيت", "Pin")}
                    </button>
                  </li>
                )}
                {user && !sheet.post.own && (
                  <li>
                    <button
                      onClick={() => {
                        const target = sheet.post;
                        setSheet(null);
                        report(target);
                      }}
                    >
                      <Flag size={18} />
                      {L("إبلاغ عن المنشور", "Report post")}
                    </button>
                  </li>
                )}
              </>
            ) : (
              <>
                <li>
                  <button
                    onClick={async () => {
                      await copyLink(sheet.post);
                      setSheet(null);
                    }}
                  >
                    <Link2 size={18} />
                    {L("نسخ الرابط", "Copy link")}
                  </button>
                </li>
                {typeof navigator !== "undefined" && navigator.share && (
                  <li>
                    <button
                      onClick={async () => {
                        const target = sheet.post;
                        setSheet(null);
                        try {
                          await navigator.share({ url: postUrl(target), title: target.body.slice(0, 80) });
                        } catch {
                          /* the member closed the system share dialog */
                        }
                      }}
                    >
                      <Share2 size={18} />
                      {L("مشاركة عبر…", "Share via…")}
                    </button>
                  </li>
                )}
              </>
            )}
          </ul>
        </BottomSheet>
      )}
    </div>
  );
}
export function Directory({ kind, embedded = false }) {
  const [t, L] = useText();
  const { user, setToast, celebrate, lang } = useApp();
  const askSignIn = useAskSignIn();
  const navigate = useNavigate();
  const [refresh, setRefresh] = useState(0);
  // In-flight guard for Register: one request and one toast per event, even
  // on a double click (ref for the same tick, state to disable the button).
  const registering = React.useRef(new Set());
  const [busyIds, setBusyIds] = useState(() => new Set());
  // Members directory: server-side search, persona filter and paging.
  // COM-NF-02: the filters live in the address (?q=&community=&persona=&sort=)
  // so Back, reload and sharing work. Typing is applied on Search.
  const [params, setParams] = useSearchParams();
  const memberFilter = {
    q: params.get("q") || "",
    community: params.get("community") || "",
    persona: params.get("persona") || "",
    sort: params.get("sort") || "",
  };
  const [memberQ, setMemberQ] = useState(memberFilter.q);
  useEffect(() => setMemberQ(memberFilter.q), [memberFilter.q]);
  const searchRef = React.useRef(null);
  // A select change also applies the text already typed, so box and results agree.
  const setFilter = (patch) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...memberFilter, q: memberQ.trim().slice(0, 80), ...patch })) if (v) next.set(k, v);
    setParams(next);
  };
  const hasFilter = Object.values(memberFilter).some(Boolean);
  const memberUrl = `/members?${new URLSearchParams(
    Object.entries(memberFilter).filter(([, v]) => v),
  )}`;
  const endpoints = {
    events: "/events",
    offers: "/offers",
    members: memberUrl,
    organizations: "/organizations",
    mentors: "/mentors",
  };
  const { data, loading, error, stale, updatedAt, reload } = useData(endpoints[kind], refresh);
  const memberPages = useMorePages(memberUrl, kind === "members" ? data : null, refresh);
  const meta = {
    events: [
      CalendarDays,
      t.events,
      L(
        "لقاءات تحول المعرفة إلى علاقات",
        "Meetings that turn knowledge into connections",
      ),
      L(
        "الفعاليات المنشورة تظهر هنا مع مكانها وموعدها وإمكانية التسجيل المجاني.",
        "Published events appear here with time, place and free registration.",
      ),
    ],
    offers: [
      Gift,
      t.offers,
      L("مزايا من شركاء موثوقين", "Perks from reviewed partners"),
      L(
        "المزايا الفعلية تظهر بعد اعتماد الجهة المصدرة ونشر العرض.",
        "Actual perks appear when an issuer has been reviewed and an offer published.",
      ),
    ],
    members: [
      Users,
      t.members,
      L(
        "اكتشف من يحب أن يكون مرئيًا",
        "Discover people who chose to be visible",
      ),
      L(
        "الملفات الظاهرة هنا لأعضاء وافقوا على الظهور في الدليل.",
        "Only members who opted into discovery are visible here.",
      ),
    ],
    organizations: [
      Building2,
      t.organizations,
      L("مؤسسات داخل الشبكة", "Organizations in the network"),
      L(
        "المؤسسات المعروضة خضعت لمراجعة إدارة المنصة.",
        "Listed organizations have been reviewed by platform admins.",
      ),
    ],
    mentors: [
      Lightbulb,
      t.mentors,
      L("خبرات تفتح زاوية جديدة", "Expertise that opens a new perspective"),
      L(
        "يمكنك طلب جلسة من المرشدين الذين نشروا ملفاتهم.",
        "Request a session from mentors who have published profiles.",
      ),
    ],
  }[kind];
  const Icon = meta[0];
  const items = kind === "members" ? memberPages.items : data?.items || [];
  const st = useStagger(items, kind);
  async function register(e) {
    if (!user) {
      askSignIn();
      return;
    }
    if (registering.current.has(e.id)) return;
    registering.current.add(e.id);
    setBusyIds(new Set(registering.current));
    try {
      const result = await api(`/events/${e.id}/register`, { method: "POST" });
      if (result.status === "registered") celebrate(L("تم تسجيلك في الفعالية", "You’re registered"));
      else setToast(L("أُضيف اسمك لقائمة الانتظار", "You’re on the waitlist"));
      setRefresh((x) => x + 1);
    } catch (err) {
      setToast(err.message);
    } finally {
      registering.current.delete(e.id);
      setBusyIds(new Set(registering.current));
    }
  }
  return (
    <>
      {!embedded && (
        <AppHeading
          eyebrow="USAM COMMUNITIES"
          title={meta[1]}
          description={meta[2]}
        />
      )}
      <div className="directory-intro">
        <Icon size={25} />
        <p>{meta[3]}</p>
      </div>
      {kind === "members" && (
        <form
          className="search-form directory-search"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter({ q: memberQ.trim().slice(0, 80) });
          }}
        >
          <Search size={20} />
          <input
            ref={searchRef}
            value={memberQ}
            onChange={(e) => setMemberQ(e.target.value)}
            maxLength="80"
            aria-label={L("ابحث بالاسم أو اسم المستخدم", "Search by name or username")}
            placeholder={L("الاسم أو اسم المستخدم...", "Name or username...")}
          />
          <select
            aria-label={L("المجتمع", "Community")}
            value={memberFilter.community}
            onChange={(e) => setFilter({ community: e.target.value })}
          >
            <option value="">{L("كل المجتمعات", "All communities")}</option>
            {personaData.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label={L("الترتيب", "Sort")}
            value={memberFilter.sort || "newest"}
            onChange={(e) => setFilter({ sort: e.target.value === "newest" ? "" : e.target.value })}
          >
            <option value="newest">{L("الأحدث", "Newest")}</option>
            <option value="name">{L("الاسم", "Name")}</option>
          </select>
          <button className="button button-accent">{t.search}</button>
          {hasFilter && (
            <button
              type="button"
              className="button button-outline"
              onClick={() => {
                setParams(new URLSearchParams());
                searchRef.current?.focus();
              }}
            >
              {L("مسح الفلاتر", "Clear")}
            </button>
          )}
        </form>
      )}
      {kind === "members" && (
        <p className="sr-only" role="status" aria-live="polite">
          {loading
            ? ""
            : items.length
              ? L(`المعروض: ${items.length} عضو${memberPages.hasMore ? " أو أكثر" : ""}`, `${items.length}${memberPages.hasMore ? "+" : ""} members shown`)
              : L("المعروض: 0 عضو", "0 members shown")}
        </p>
      )}
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {items.length ? (
          <>
          <div className="directory-grid">
            {items.map((item, i) => (
              <article className={`directory-card${st(item.id, i).className}`} style={st(item.id, i).style} key={item.id}>
                <div className="directory-card-top">
                  <span className="directory-icon">
                    <Icon size={22} />
                  </span>
                  <span className="directory-index">
                    USAM / {kind.toUpperCase()}
                  </span>
                </div>
                <h2>
                  {kind === "members"
                    ? item.name
                    : kind === "mentors"
                      ? item.User?.name
                      : kind === "organizations"
                        ? item.name
                        : item.title}
                </h2>
                <p>
                  {kind === "members"
                    ? item.bio ||
                      L("عضو في USAM Communities", "USAM Communities member")
                    : kind === "mentors"
                      ? item.expertise
                      : kind === "events"
                        ? item.description
                        : kind === "organizations"
                          ? item.description
                          : item.description}
                </p>
                <div className="directory-meta">
                  {kind === "events" ? (
                    <>
                      <span>
                        <CalendarDays size={15} />
                        {eventTime(item.startsAt, L)}
                      </span>
                      <span>
                        <MapPin size={15} />
                        {item.venue ||
                          L("المكان يحدد لاحقًا", "Venue to be confirmed")}
                      </span>
                    </>
                  ) : kind === "members" ? (
                    <span>
                      <MapPin size={15} />
                      {item.location ||
                        L("لم يحدد الموقع", "Location not listed")}
                    </span>
                  ) : kind === "mentors" ? (
                    <span>{item.availability}</span>
                  ) : kind === "offers" ? (
                    <span>{item.terms}</span>
                  ) : (
                    <span>{item.sector}</span>
                  )}
                </div>
                {kind === "events" ? (
                  <div className="card-actions">
                    <Link to={`/events/${item.id}`} className="text-link">
                      {t.learnMore}
                      <ArrowUpLeft size={15} />
                    </Link>
                    {item.priceType === "paid" ? (
                      <Link
                        className="button button-accent small-button"
                        to={`/events/${item.id}`}
                      >
                        {L("تذكرة", "Ticket")} · {formatEgp(item.priceEgp, lang)}
                      </Link>
                    ) : item.myRegistration &&
                      item.myRegistration.status !== "cancelled" ? (
                      <span className="status-pill active">
                        {item.myRegistration.status === "waitlisted"
                          ? L("قائمة الانتظار", "Waitlisted")
                          : L("مسجّل", "Registered")}
                      </span>
                    ) : (
                      <button
                        className="button button-accent small-button"
                        onClick={() => register(item)}
                        disabled={busyIds.has(item.id)}
                        aria-disabled={busyIds.has(item.id)}
                        aria-busy={busyIds.has(item.id)}
                      >
                        {L("سجّل مجانًا", "Register free")}
                      </button>
                    )}
                  </div>
                ) : kind === "members" ? (
                  <Link className="text-link" to={`/members/${item.username}`}>
                    {L("عرض الملف", "View profile")}
                    <ArrowUpLeft size={16} />
                  </Link>
                ) : kind === "offers" ? (
                  <button
                    className="text-link button-reset"
                    onClick={async () => {
                      if (!user) return askSignIn();
                      try {
                        await api(`/offers/${item.id}/claim`, { method: "POST" });
                        setToast(L("حُفظت الميزة في «مزاياي»", "Saved in My perks"));
                        navigate("/perks?tab=mine");
                      } catch (e) {
                        setToast(e.message);
                      }
                    }}
                  >
                    {L("اطلب الميزة", "Claim perk")}
                    <ArrowUpLeft size={16} />
                  </button>
                ) : null}
                {["mentors", "organizations", "offers"].includes(kind) && (
                  <Link className="text-link" to={`/${kind}/${kind === "organizations" ? item.slug || item.id : item.id}`} data-testid="directory-details">
                    {t.learnMore}
                    <ArrowUpLeft size={15} />
                  </Link>
                )}
              </article>
            ))}
          </div>
          {kind === "members" && loadMoreRow(memberPages, L, false)}
          </>
        ) : kind === "members" && hasFilter ? (
          <>
            <Empty
              icon={Icon}
              title={L("لا يوجد أعضاء مطابقون", "No members match")}
              body={L("جرّب تغيير الفلاتر أو امسحها.", "Try other filters, or clear them.")}
            />
          </>
        ) : (
          <Empty
            icon={Icon}
            title={L("لا توجد عناصر منشورة بعد", "Nothing published yet")}
            body={
              kind === "organizations"
                ? L(
                    "هل تمثل مؤسسة؟ قدّم طلب إضافة وسيراجعه فريق المنصة.",
                    "Represent an organization? Submit it for review.",
                  )
                : L(
                    "ستظهر العناصر هنا فور نشرها بعد المراجعة.",
                    "Items will appear here after they are reviewed and published.",
                  )
            }
            action={
              kind === "organizations" && user
                ? L("أضف مؤسستك", "Add your organization")
                : undefined
            }
            href={kind === "organizations" ? "/organization/new" : undefined}
          />
        )}
      </Loadable>
    </>
  );
}
export // The basic-information form: used by /settings and by the own profile in edit mode.
// part: "all" (own profile edit), "profile" (settings/profile) or "privacy" (settings/privacy).
// eslint-disable-next-line react/prop-types -- internal component
function ProfileEditForm({ part = "all" }) {
  const showProfile = part === "all" || part === "profile";
  const showPrivacy = part === "all" || part === "privacy";
  const { user, setUser, setToast } = useApp();
  const [t, L] = useText();
  const [form, setForm] = useState({
      ...user,
      skillsText: (user.skills || []).join(", "),
    }),
    [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const x = await api("/me", {
        method: "PATCH",
        body: JSON.stringify({
          ...form,
          skills: form.skillsText
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
        }),
      });
      setUser(x.user);
      setToast(L("تم حفظ التغييرات", "Changes saved"));
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <form className="settings-form" onSubmit={save}>
        <h2>{showProfile ? L("المعلومات الأساسية", "Basic information") : L("الخصوصية والرسائل", "Privacy and messages")}</h2>
        {showProfile && (
        <>
        <div className="form-columns">
          <label>
            {L("الاسم", "Name")}
            <input
              value={form.name}
              required
              minLength="2"
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label>
            {L("الموقع", "Location")}
            <input
              value={form.location || ""}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />
          </label>
        </div>
        <label>
          {L("العنوان المهني", "Headline")}
          <input
            maxLength="120"
            value={form.headline || ""}
            placeholder={L("مثال: مؤسس تطبيق للتوصيل", "For example: founder of a delivery app")}
            onChange={(e) => setForm({ ...form, headline: e.target.value })}
          />
        </label>
        <label>
          {L("نبذة عنك", "About you")}
          <textarea
            maxLength="400"
            value={form.bio || ""}
            onChange={(e) => setForm({ ...form, bio: e.target.value })}
          />
        </label>
        <label>
          {L("المهارات (افصل بينها بفاصلة)", "Skills (comma separated)")}
          <input
            value={form.skillsText}
            onChange={(e) => setForm({ ...form, skillsText: e.target.value })}
          />
        </label>
        <div className="form-columns">
          <label>
            {L("المساحة الأساسية", "Starting space")}
            <select
              value={form.persona}
              onChange={(e) => setForm({ ...form, persona: e.target.value })}
            >
              {personaData.map((p) => (
                <option value={p.slug} key={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("لغة الحساب", "Account language")}
            <select
              value={form.language}
              onChange={(e) => setForm({ ...form, language: e.target.value })}
            >
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
        </>
        )}
        {showPrivacy && (
        <>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={!!form.messagesEnabled}
            onChange={(e) =>
              setForm({ ...form, messagesEnabled: e.target.checked })
            }
          />
          <span>
            <strong>
              {L(
                "اسمح برسائل من أعضاء مجتمعاتك",
                "Allow messages from shared community members",
              )}
            </strong>
            <small>
              {L(
                "لا تبدأ محادثة إلا بموافقتك على استقبال الرسائل.",
                "Conversations require your opt in.",
              )}
            </small>
          </span>
        </label>
        <label>
          {L("من يمكنه مراسلتك؟", "Who can message you?")}
          <select
            value={form.dmPolicy || "followed-or-requests"}
            onChange={(e) => setForm({ ...form, dmPolicy: e.target.value })}
          >
            <option value="everyone">{L("الجميع (مباشرة إلى الوارد)", "Everyone (straight to your inbox)")}</option>
            <option value="followed-or-requests">{L("من تتابعهم، والباقي كطلبات", "People you follow; others become requests")}</option>
            <option value="nobody">{L("لا أحد", "Nobody")}</option>
          </select>
        </label>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={form.readReceiptsEnabled !== false}
            onChange={(e) =>
              setForm({ ...form, readReceiptsEnabled: e.target.checked })
            }
          />
          <span>
            <strong>{L("إشعارات القراءة", "Read receipts")}</strong>
            <small>
              {L(
                "تظهر كلمة «شوهدت» فقط إذا فعّلها الطرفان.",
                "\"Seen\" shows only when both of you keep this on.",
              )}
            </small>
          </span>
        </label>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={!!form.discoverable}
            onChange={(e) =>
              setForm({ ...form, discoverable: e.target.checked })
            }
          />
          <span>
            <strong>
              {L(
                "ظهور الملف في دليل الأعضاء",
                "Show profile in member directory",
              )}
            </strong>
            <small>
              {L(
                "عند إيقافه لن يظهر ملفك في نتائج الأعضاء.",
                "Turn this off to hide your profile from member results.",
              )}
            </small>
          </span>
        </label>
        <label className="toggle-row" aria-label={L("ساعد في تحسين المنصة", "Help improve the hub")}>
          <input
            type="checkbox"
            checked={!!form.analyticsConsent}
            onChange={(e) =>
              setForm({ ...form, analyticsConsent: e.target.checked })
            }
          />
          <span>
            <strong>{L("ساعد في تحسين المنصة", "Help improve the hub")}</strong>
            <small>
              {L(
                "عند التفعيل نربط عدّ استخدامك البسيط (مثل الانضمام أو النشر) بحسابك. عند الإيقاف يُعدّ دون ربطه بك. لا نحفظ نصوصك.",
                "When on, simple usage counts (like joining or posting) are linked to your account. When off, they are counted without your name. Your text is never stored.",
              )}
            </small>
          </span>
        </label>
        <small>
          <Link to="/privacy#event-logging" data-testid="event-logging-link">
            {L("اقرأ التفاصيل عن تسجيل الاستخدام", "Read the details about usage logging")}
          </Link>
        </small>
        </>
        )}
        <button className="button button-accent" disabled={busy}>
          {busy ? t.loading : L("حفظ التغييرات", "Save changes")}
          <Check size={17} />
        </button>
      </form>
    </>
  );
}
export // Re-encode in the browser: caps dimensions (bandwidth) and drops all
// metadata including EXIF GPS, which a raw upload would leak to other members.
function resizeToDataUrl(file, max = 512) {
  return new Promise((resolve, reject) => {
    // Read via FileReader (a data: URL), NOT URL.createObjectURL: the app's
    // Content-Security-Policy allows `img-src data:` but not `blob:`, so a blob
    // URL makes the browser refuse to decode the image and every upload fails.
    // (Found by the real-browser E2E suite.)
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("invalid_image"));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.9));
      };
      img.onerror = () => reject(new Error("invalid_image"));
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
export // --- Settings: profile photo (wires POST/DELETE /users/me/avatar) ---------
function AvatarCard() {
  const { user, setUser, setToast } = useApp();
  const [, L] = useText();
  const [busy, setBusy] = useState(false);
  async function onPick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) {
      setToast(L("اختر صورة بحجم أقل من ١٥ ميجابايت", "Choose an image under 15 MB"));
      return;
    }
    setBusy(true);
    try {
      const image = await resizeToDataUrl(file);
      const r = await api("/users/me/avatar", {
        method: "POST",
        body: JSON.stringify({ image }),
      });
      setUser({ ...user, avatarUrl: r.avatarUrl });
      setToast(L("تم تحديث الصورة", "Photo updated"));
    } catch (err) {
      setToast(
        {
          invalid_image: L("تعذر قراءة الصورة", "Could not read that image"),
          unsupported_image: L("هذا الملف ليس صورة مدعومة. استخدم JPEG أو PNG أو WebP أو GIF.", "This file is not a supported image. Use JPEG, PNG, WebP or GIF."),
          file_too_large: L("الصورة كبيرة جدًا", "Image is too large"),
        }[err.message] || err.message,
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api("/users/me/avatar", { method: "DELETE" });
      setUser({ ...user, avatarUrl: "" });
      setToast(L("تمت إزالة الصورة", "Photo removed"));
    } catch (err) {
      setToast(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="settings-form security-box">
      <h2>{L("الصورة الشخصية", "Profile photo")}</h2>
      <div className="avatar-row">
        <AvatarImage person={user} className="profile-avatar" />
        <div>
          <label className="button button-outline" aria-disabled={busy}>
            {L("رفع صورة", "Upload photo")}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={onPick}
              disabled={busy}
              hidden
            />
          </label>
          {user.avatarUrl && (
            <button className="button button-outline" onClick={remove} disabled={busy}>
              {L("إزالة", "Remove")}
            </button>
          )}
          <p className="muted">
            {L(
              "تُصغَّر الصورة وتُزال بياناتها الوصفية (مثل الموقع) قبل الرفع.",
              "Your photo is resized and its metadata (such as location) is stripped before upload.",
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
export // --- Settings: blocked members (unblock) ---------------------------------
// COM-ADM-07: the member side of moderation (GET /me/moderation, POST
// /me/moderation/:id/appeal). Shows each mute or ban with its reason, place
// and end, and one appeal per active action. It never shows who acted.
// Shown only when the member has an action, or when a notice linked here.
function moderationWhere(a, L, lang) {
  if (a.scope === "platform") return L("كل المنصة", "the whole platform");
  return a.community ? (lang === "ar" ? a.community.nameAr : a.community.nameEn) : L("مجتمع", "a community");
}
// The programs, rooms and partners text (COM-ADM-11). The public page shows
// nothing until the request ends (no flash from built-in to published text),
// and the built-in text is used with no swap if the request fails.
// `url` is the draft preview for staff; there a failure is shown, not hidden.
function useHubContent(url = "/hub-content") {
  const builtIn = { programs, rooms, partners };
  const [state, setState] = useState({ content: builtIn, loading: true, error: "" });
  useEffect(() => {
    let active = true;
    if (url === "/hub-content") {
      // Programs, rooms and partners are database rows now (/cms/:type). A type with no rows at all
      // (total 0: not migrated yet) or an unreachable API shows the old hub-content text, then the built-in text.
      Promise.all([api(url).catch(() => null), ...HUB_TYPES.map((k) => api(`/cms/${k}`).catch(() => null))]).then(([hub, ...lists]) => {
        if (!active) return;
        const ok = Array.isArray(hub?.programs) && Array.isArray(hub?.rooms) && Array.isArray(hub?.partners);
        const base = ok ? { programs: hub.programs, rooms: hub.rooms, partners: hub.partners } : builtIn;
        const content = {};
        HUB_TYPES.forEach((k, i) => {
          const list = lists[i];
          content[k] = list && Array.isArray(list.items) && list.total > 0 ? list.items : base[k];
        });
        setState({ content, loading: false, error: "" });
      });
      return () => {
        active = false;
      };
    }
    api(url)
      .then((d) => {
        if (!active) return;
        if (!Array.isArray(d?.programs) || !Array.isArray(d?.rooms) || !Array.isArray(d?.partners)) throw new Error("request_failed");
        setState({ content: { programs: d.programs, rooms: d.rooms, partners: d.partners }, loading: false, error: "" });
      })
      .catch((e) => active && setState((s) => ({ ...s, loading: false, error: e.message || "request_failed" })));
    return () => {
      active = false;
    };
  }, [url]);
  return state;
}
export const HUB_TYPES = ["programs", "rooms", "partners"];
export // eslint-disable-next-line react/prop-types -- internal component: type (programs|rooms|partners), preview (draft, staff only)
function ExperienceCatalog({ type, preview = false }) {
  const { lang, user } = useApp(),
    [t, L] = useText();
  const hub = useHubContent(preview ? "/admin/hub-content/preview" : "/hub-content");
  const previewBanner = preview && (
    <div className="preview-banner" role="status">
      <strong>{L("معاينة", "Preview")}</strong>
      <span>{L("هذه مسودة غير منشورة ولا يراها الزوار.", "This is an unpublished draft. Visitors cannot see it.")}</span>
      <nav aria-label={L("صفحات المعاينة", "Preview pages")}>
        {HUB_TYPES.map((k) => (
          <Link key={k} to={`/admin/content-preview/${k}`} aria-current={k === type ? "page" : undefined}>
            {{ programs: L("البرامج", "Programs"), rooms: L("الغرف", "Rooms"), partners: L("الشركاء", "Partners") }[k]}
          </Link>
        ))}
        <Link to="/admin/content/pages">{L("العودة للمحرر", "Back to the editor")}</Link>
      </nav>
    </div>
  );
  if (preview && (hub.loading || hub.error))
    return (
      <div className="wrap">
        {previewBanner}
        {hub.error === "no_draft" ? (
          <Empty icon={Layers} title={L("لا توجد مسودة للمعاينة", "There is no draft to preview")} />
        ) : (
          <Loadable {...stateOf(hub)}>
            <></>
          </Loadable>
        )}
      </div>
    );
  const config = {
    programs: {
      items: hub.content.programs,
      icon: Target,
      eyebrow: L("مسارات تطبيقية", "PRACTICAL PATHWAYS"),
      title: L(
        "برامج تحوّل المعرفة إلى حركة.",
        "Programs that turn insight into action.",
      ),
      body: L(
        "مسارات قصيرة مرتبطة بكل مجتمع، لها مخرجات واضحة وخطوات قابلة للتطبيق.",
        "Short pathways for each community, with clear outputs and practical steps.",
      ),
    },
    rooms: {
      items: hub.content.rooms,
      icon: Layers,
      eyebrow: L("لقاءات منسقة", "CURATED CONNECTIONS"),
      title: L(
        "غرف صغيرة لمحادثات أعمق.",
        "Small rooms for deeper conversations.",
      ),
      body: L(
        "طلب مشاركة، مراجعة بشرية، جلسة ميسّرة، ثم متابعة تحترم موافقة كل عضو.",
        "Apply, receive a human review, join a facilitated session, then follow up with member consent.",
      ),
    },
    partners: {
      items: hub.content.partners,
      icon: Handshake,
      eyebrow: L("اصنع أثرًا معنا", "BUILD WITH US"),
      title: L("شراكات لها دور واضح.", "Partnerships with a clear purpose."),
      body: L(
        "نماذج تعاون محددة تبدأ بطلب وتقييم بشري قبل أي نشر أو تفعيل.",
        "Defined collaboration models that begin with a request and human review before activation.",
      ),
    },
  }[type];
  const Icon = config.icon;
  // The hero text is built in (not part of the published content), so it
  // paints at once; only the cards wait for the request. The reserved
  // height keeps the footer below the first screen (no layout shift).
  if (!preview && hub.loading)
    return (
      // Same child order as the full page below, so React keeps the hero
      // (no remount and no second, later paint of the heading).
      <>
        {previewBanner}
        <PageHero eyebrow={config.eyebrow} title={config.title} body={config.body} icon={Icon} />
        <div className="wrap page-pending hub-pending" aria-busy="true" data-testid="hub-loading" />
      </>
    );
  return (
    <>
      {previewBanner}
      <PageHero
        eyebrow={config.eyebrow}
        title={config.title}
        body={config.body}
        icon={Icon}
      />
      <div className="wrap experience-grid">
        {config.items.map((item, i) => {
          const persona = personaData.find((p) => p.slug === item.persona);
          return (
            <article
              className={`experience-card ${persona?.color || ""}`}
              key={item.id}
            >
              <div className="experience-index">
                <span>{String(i + 1).padStart(2, "0")}</span>
                <Icon size={23} />
              </div>
              {persona && <span className="resource-kind">{persona.name}</span>}
              {item.image?.url && !preview && (
                <img
                  className="experience-image"
                  src={item.image.url}
                  alt={(lang === "ar" ? item.imageAltAr : item.imageAltEn) || ""}
                  width={item.image.width || 640}
                  height={item.image.height || 360}
                  loading="lazy"
                  decoding="async"
                />
              )}
              <h2>{lang === "ar" ? item.titleAr : item.titleEn}</h2>
              <p>{lang === "ar" ? item.summaryAr : item.summaryEn}</p>
              <div className="experience-meta">
                {type === "programs"
                  ? lang === "ar"
                    ? item.lengthAr
                    : item.lengthEn
                  : type === "rooms"
                    ? lang === "ar"
                      ? item.formatAr
                      : item.formatEn
                    : L("طلب ومراجعة وتفعيل", "Request · review · activation")}
              </div>
              {!preview && (
                <Link className="text-link" to={`/${type}/${item.slug || item.id}`} data-testid="experience-details">
                  {L("التفاصيل", "Details")}
                  <ArrowUpLeft size={16} />
                </Link>
              )}
              <Link
                className="text-link"
                to={
                  user
                    ? type === "partners"
                      ? "/contact"
                      : `/communities/${item.persona || "launchpad"}`
                    : "/signup"
                }
              >
                {type === "partners"
                  ? L("قدّم طلب شراكة", "Start a partnership request")
                  : type === "rooms"
                    ? L("اطلب المشاركة", "Apply to join")
                    : L("ابدأ من مجتمعك", "Start in your community")}
                <ArrowUpLeft size={16} />
              </Link>
            </article>
          );
        })}
      </div>
      <section className="wrap experience-flow">
        <div>
          <span>01</span>
          <strong>{L("اختَر", "Choose")}</strong>
          <p>
            {L(
              "برنامجًا أو غرفة مرتبطة بهدفك الحالي.",
              "A program or room relevant to your current goal.",
            )}
          </p>
        </div>
        <div>
          <span>02</span>
          <strong>{L("شارك السياق", "Share context")}</strong>
          <p>
            {L(
              "أكمل ملفك وحدد ما تحتاجه وما يمكنك تقديمه.",
              "Complete your profile and explain what you need and can contribute.",
            )}
          </p>
        </div>
        <div>
          <span>03</span>
          <strong>{L("ابدأ بخطوة", "Take a step")}</strong>
          <p>
            {L(
              "انضم أو قدّم طلبًا ثم تابع النتيجة من مساحتك.",
              "Join or apply, then track the outcome from your space.",
            )}
          </p>
        </div>
      </section>
    </>
  );
}
export function formatEgp(value, lang) {
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(value || 0);
}
export function couponErrorText(code, L) {
  return (
    {
      coupon_invalid: L("الكود غير صحيح أو غير مفعّل", "This code is not valid"),
      coupon_expired: L("انتهت صلاحية هذا الكود", "This code has expired"),
      coupon_not_started: L("هذا الكود لم يبدأ بعد", "This code is not active yet"),
      coupon_not_applicable: L("الكود لا ينطبق على هذا الاختيار", "This code doesn't apply to this choice"),
      coupon_exhausted: L("تم استخدام هذا الكود بالكامل", "This code has been fully used"),
      coupon_already_used: L("استخدمت هذا الكود من قبل", "You have already used this code"),
      coupon_changed: L("تغيّر الكود، طبّقه مرة أخرى", "The code changed, apply it again"),
      coupon_above_cap: L("هذا الخصم أكبر من الحد المسموح، ولا يمكن استخدامه هنا", "This discount is above the allowed limit and cannot be used here"),
      coupon_below_floor: L("السعر بعد الخصم أقل من الحد الأدنى، ولا يمكن استخدام الكود هنا", "The price after this discount is below the minimum, so the code cannot be used here"),
      too_many_requests: L("محاولات كثيرة، حاول لاحقًا", "Too many attempts, try again later"),
    }[code] || code
  );
}
export // Promo code input used by plan checkout and paid event tickets.
function CouponField({ value, onChange, onApply, onRemove, applied, error, busy }) {
  const [, L] = useText();
  const { lang } = useApp();
  if (applied)
    return (
      <div className="coupon-applied" role="status">
        <BadgeCheck size={18} />
        <span>
          <strong>{applied.code}</strong>
          {applied.description ? ` · ${applied.description}` : ""} · −{formatEgp(applied.discountEgp, lang)}
        </span>
        <button type="button" className="text-link button-reset" onClick={onRemove}>
          {L("إزالة", "Remove")}
        </button>
      </div>
    );
  return (
    <form className="coupon-field" onSubmit={onApply}>
      <label>
        {L("كود الخصم", "Promo code")}
        <span className="coupon-row">
          <input
            dir="ltr"
            maxLength="40"
            autoComplete="off"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="WELCOME20"
          />
          <button className="button button-outline" disabled={busy || !value.trim()}>
            {busy ? "…" : L("تطبيق", "Apply")}
          </button>
        </span>
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
