import { ProgressRing } from "../motion/ProgressRing.jsx";
import { Link, useLocation, useParams } from "react-router-dom";
import { Check, ArrowUpLeft, BookOpen, MessageCircle, CalendarDays, Smile, X, Plus, Send, Info, PenLine } from "lucide-react";
import { EMOJI_GROUPS, emojiMatches } from "../emoji.js";
import React, { useState, useEffect } from "react";
import { normalizeAr } from "../normalizeAr.js";
import { emptyPoll, pollPayload, PollComposer, pollReady } from "../PollCard.jsx";
import { useStagger } from "../ui.jsx";
import { RichInput, useDraft, DraftNote } from "../rich/RichInput.jsx";
import { CommentThread } from "./comment-thread.jsx";
import { BottomSheet, useIsMobile } from "../BottomSheet.jsx";
import { usePullToRefresh, PullIndicator, RefreshButton } from "../pullRefresh.jsx";
import { api, useApp, useText, personaData } from "../core.jsx";
import { useData, AppHeading, Loadable, PostList, Empty, resizeToDataUrl } from "./common.jsx";
import { cairoDay } from "../dates.js";

// @mention autocomplete: the existing directory search, at most 5 hits.
async function searchMembers(q) {
  const r = await api(`/members?${new URLSearchParams({ q, limit: "5" })}`);
  return (r.items || []).map((m) => ({ id: m.id, name: m.name, username: m.username }));
}
export function Dashboard() {
  const { user, lang } = useApp();
  const [t, L] = useText();
  const persona =
    personaData.find((x) => x.slug === user.persona) || personaData[0];
  const { data: posts, loading, error, stale, updatedAt, reload } = useData("/posts");
  const { data: events } = useData("/events");
  // Checklist (round 8): profile photo, join a community, first post. Dismissible per member.
  const { data: checklist } = useData("/me/checklist");
  const [hidden, setHidden] = useState(false);
  const guide = {
    launchpad: "idea-to-first-interview",
    freelancespace: "portfolio-proof",
    hrconnect: "role-scorecard",
    studentzone: "learning-sprint",
  }[persona.slug];
  const doneOf = (key) => !!checklist?.items?.find((i) => i.key === key)?.done;
  const steps = [
    {
      done: doneOf("photo"),
      title: L("أضف صورة لملفك", "Add a profile photo"),
      href: "/settings/profile",
    },
    {
      done: doneOf("community"),
      title: L("انضم لمساحة تشبهك", "Join a community"),
      href: `/communities/${persona.slug}`,
    },
    {
      done: doneOf("post"),
      title: L("ابدأ نقاشًا مهنيًا", "Start a conversation"),
      href: `/feed?community=${persona.slug}`,
    },
  ];
  const dismissChecklist = () => {
    setHidden(true);
    api("/me/prefs", { method: "PUT", body: JSON.stringify({ checklistDismissed: true }) }).catch(() => setHidden(false));
  };
  return (
    <>
      <div className="welcome-strip">
        <span>
          {L("مساحتك اليوم", "YOUR SPACE TODAY")} ·{" "}
          {new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
          }).format(new Date())}
        </span>
        <span>✳ USAM COMMUNITIES</span>
      </div>
      <AppHeading
        eyebrow={L("صباح الفرص", "YOUR NEXT MOVE")}
        title={
          <>
            {L("أهلًا،", "Hello,")} <em>{user.name.split(" ")[0]}</em>
            <span className="heading-period">.</span>
          </>
        }
        description={L(
          "ابدأ من مجتمعك، تابع المحادثات، واكتشف خطوة مهنية جديدة.",
          "Start in your community, follow the conversation and find a new professional step.",
        )}
      />
      {checklist && !checklist.dismissed && !hidden && steps.some((x) => !x.done) && (
      <section className="onboarding-panel" aria-label={L("قائمة البداية", "Getting started checklist")}>
        <div className="onboarding-top">
          <div>
            <span className="eyebrow">{L("بدايتك هنا", "GET STARTED")}</span>
            <h2>
              {L(
                "ثلاث خطوات تبني حضورك.",
                "Three steps to build your presence.",
              )}
            </h2>
          </div>
          <span className="onboarding-progress">
            <ProgressRing value={steps.filter((x) => x.done).length} max={3} size={34} />
            {steps.filter((x) => x.done).length} / 3
          </span>
          <button type="button" className="button button-outline" onClick={dismissChecklist} data-testid="checklist-dismiss">
            <X size={16} aria-hidden="true" />
            {L("إخفاء", "Dismiss")}
          </button>
        </div>
        <div className="onboarding-steps">
          {steps.map((x, i) => (
            <Link to={x.href} key={x.href} className={x.done ? "done" : ""}>
              <span>
                {x.done ? <Check size={18} /> : String(i + 1).padStart(2, "0")}
              </span>
              <strong dir="auto">{x.title}</strong>
              <ArrowUpLeft size={16} />
            </Link>
          ))}
        </div>
        <Link to={`/resources/${guide}`} className="onboarding-guide">
          <BookOpen size={20} />
          <span>
            {L("دليل عملي لمسارك", "A practical guide for your path")} ·{" "}
            {persona.name}
          </span>
          <ArrowUpLeft size={16} />
        </Link>
      </section>
      )}
      <div className="dashboard-grid">
        <div className="dashboard-main">
          <Link
            to={`/communities/${persona.slug}`}
            className={`dashboard-persona ${persona.color}`}
          >
            <div>
              <span className="eyebrow">
                {L("مساحتك الأساسية", "YOUR STARTING SPACE")}
              </span>
              <h2>{persona.name}</h2>
              <p>{L(persona.descAr, persona.descEn)}</p>
              <span className="button button-dark">
                {L("افتح المجتمع", "Open community")}
                <ArrowUpLeft size={17} />
              </span>
            </div>
            <persona.icon size={88} strokeWidth={0.8} />
          </Link>
          <div className="feed-toolbar">
            <div>
              <span className="eyebrow">
                {L("على الشبكة", "ON THE NETWORK")}
              </span>
              <h2>{L("أحدث المحادثات", "Latest conversations")}</h2>
            </div>
            <Link to="/feed" className="text-link">
              {t.viewAll}
              <ArrowUpLeft size={16} />
            </Link>
          </div>
          <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
            {posts?.items?.length ? (
              <PostList posts={posts.items.slice(0, 3)} />
            ) : (
              <Empty
                icon={MessageCircle}
                title={L(
                  "ابدأ محادثة تفتح بابًا",
                  "Start a conversation that opens a door",
                )}
                body={L(
                  "بعد انضمامك لأحد المجتمعات، شارك أول منشور لك.",
                  "Join a community and share your first post.",
                )}
                action={t.communities}
                href="/communities"
              />
            )}
          </Loadable>
        </div>
        <aside className="dashboard-aside">
          <div className="mini-panel next-step">
            <span className="eyebrow">{L("خطوتك التالية", "NEXT STEP")}</span>
            <span className="mini-panel-symbol">✳</span>
            <h3>{L("كبر شبكتك المهنية.", "Grow your professional circle.")}</h3>
            <p>
              {L(
                "اكتشف الأعضاء الذين اختاروا إظهار ملفاتهم وتواصل داخل المجتمع.",
                "Discover members who chose to make their profiles visible.",
              )}
            </p>
            <Link to="/members" className="text-link">
              {t.members}
              <ArrowUpLeft size={16} />
            </Link>
          </div>
          <div className="mini-panel">
            <div className="mini-panel-header">
              <span className="eyebrow">{L("القادم", "COMING UP")}</span>
              <CalendarDays size={19} />
            </div>
            <h3>{t.events}</h3>
            {events?.items?.length ? (
              events.items.slice(0, 2).map((e) => (
                <Link className="tiny-event" to={`/events/${e.id}`} key={e.id}>
                  <bdi>{e.title}</bdi>
                  <small>{cairoDay(e.startsAt, L)}</small>
                </Link>
              ))
            ) : (
              <p>
                {L(
                  "عندما تنشر الإدارة فعالية، ستظهر هنا.",
                  "Published events will appear here.",
                )}
              </p>
            )}
            <Link to="/events" className="text-link">
              {t.viewAll}
              <ArrowUpLeft size={16} />
            </Link>
          </div>
          <div className="mini-panel switch-panel">
            <span className="eyebrow">
              {L("استكشف المزيد", "EXPLORE MORE")}
            </span>
            {personaData
              .filter((x) => x.slug !== persona.slug)
              .map((x) => (
                <Link to={`/communities/${x.slug}`} key={x.slug}>
                  <x.icon size={18} />
                  {x.name}
                  <ArrowUpLeft size={15} />
                </Link>
              ))}
          </div>
        </aside>
      </div>
    </>
  );
}
// Emoji picker (SHC-05). Plain Unicode, no images, no network. Focus stays in
// the search box; the grid is a listbox driven by aria-activedescendant.
const EMOJI_RECENT_KEY = "usam-emoji-recent";
const EMOJI_COLS = 8;
const EMOJI_ALL = EMOJI_GROUPS.flatMap((g) => g.items);
function readRecentEmoji() {
  try {
    const a = JSON.parse(localStorage.getItem(EMOJI_RECENT_KEY));
    return Array.isArray(a) ? a.filter((x) => typeof x === "string").slice(0, 16) : [];
  } catch {
    return [];
  }
}
/* eslint-disable react/prop-types -- internal component: inputRef (text box ref), value, onChange(next), maxLength */
function EmojiPicker({ inputRef, value, onChange, maxLength, editorApiRef }) {
  const mobile = useIsMobile();
  const { lang } = useApp();
  const [, L] = useText();
  const uid = React.useId();
  const wrapRef = React.useRef(null),
    searchRef = React.useRef(null);
  const [open, setOpen] = useState(false),
    [q, setQ] = useState(""),
    [group, setGroup] = useState("smileys"),
    [recent, setRecent] = useState([]),
    [active, setActive] = useState(0);
  const [tooLong, setTooLong] = useState(false);
  const needle = normalizeAr(q.trim());
  const list = needle
    ? EMOJI_ALL.filter((x) => emojiMatches(x, needle))
    : group === "recent"
      ? recent.map((c) => EMOJI_ALL.find((x) => x[0] === c)).filter(Boolean)
      : EMOJI_GROUPS.find((g) => g.id === group).items;
  const optId = (i) => `${uid}-opt-${i}`;
  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${uid}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, group, needle, uid]);
  function toggle() {
    setTooLong(false);
    if (open) return setOpen(false);
    const r = readRecentEmoji();
    setRecent(r);
    setGroup(r.length ? "recent" : "smileys");
    setQ("");
    setActive(0);
    setOpen(true);
  }
  function close(refocus) {
    setOpen(false);
    if (!refocus) return;
    const back = () => (editorApiRef?.current || inputRef.current)?.focus();
    // The sheet's own focus return runs on unmount: focus the box after it.
    if (mobile) setTimeout(back, 30);
    else back();
  }
  function remember(c) {
    try {
      localStorage.setItem(EMOJI_RECENT_KEY, JSON.stringify([c, ...readRecentEmoji().filter((x) => x !== c)].slice(0, 16)));
    } catch {
      /* storage may be blocked: recent list is optional */
    }
  }
  function insert(item) {
    const editor = editorApiRef?.current;
    if (editor && item) {
      setOpen(false);
      if (maxLength && value.length + item[0].length > maxLength) {
        setTooLong(true);
        setTimeout(() => setTooLong(false), 4000);
        return editor.focus();
      }
      remember(item[0]);
      return editor.insertText(item[0]);
    }
    const el = inputRef.current;
    if (!el || !item) return;
    const s = el.selectionStart ?? value.length,
      e = el.selectionEnd ?? s;
    const next = value.slice(0, s) + item[0] + value.slice(e);
    setOpen(false);
    if (maxLength && next.length > maxLength) {
      // Say why nothing was added (a live region), then clear the note.
      setTooLong(true);
      setTimeout(() => setTooLong(false), 4000);
      return el.focus();
    }
    onChange(next);
    try {
      localStorage.setItem(
        EMOJI_RECENT_KEY,
        JSON.stringify([item[0], ...readRecentEmoji().filter((c) => c !== item[0])].slice(0, 16)),
      );
    } catch {
      /* storage may be blocked: recent list is optional */
    }
    // The controlled value is applied by React first; then put the caret after the emoji.
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(s + item[0].length, s + item[0].length);
    }, 0);
  }
  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close(true);
    }
    const rtl = lang === "ar";
    const step = {
      ArrowRight: rtl ? -1 : 1,
      ArrowLeft: rtl ? 1 : -1,
      ArrowDown: EMOJI_COLS,
      ArrowUp: -EMOJI_COLS,
    }[e.key];
    if (step && list.length) {
      e.preventDefault();
      setActive((i) => Math.max(0, Math.min(list.length - 1, i + step)));
    } else if (e.key === "Enter" && e.target === searchRef.current) {
      // Enter that confirms an IME composition must not pick (Safari sends keyCode 229 after compositionend).
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      insert(list[active]);
    }
  }
  const tabs = [
    ...(recent.length ? [{ id: "recent", ar: "الأخيرة", en: "Recent" }] : []),
    ...EMOJI_GROUPS,
  ];
  const panel = (
    <>
          <input
            ref={searchRef}
            className="emoji-search"
            dir="auto"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${uid}-list`}
            aria-activedescendant={list.length ? optId(active) : undefined}
            aria-label={L("ابحث عن إيموجي", "Search emoji")}
            placeholder={L("ابحث بالاسم", "Search by name")}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
          />
          {!needle && (
            <div className="emoji-groups" role="group" aria-label={L("المجموعات", "Groups")}>
              {tabs.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={group === g.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setGroup(g.id);
                    setActive(0);
                  }}
                >
                  {L(g.ar, g.en)}
                </button>
              ))}
            </div>
          )}
          <div
            id={`${uid}-list`}
            className="emoji-grid"
            role="listbox"
            aria-label={L("الإيموجي", "Emoji")}
          >
            {list.map((x, i) => (
              <button
                key={x[0]}
                id={optId(i)}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === active}
                aria-label={L(x[1], x[2])}
                className={`emoji-opt ${i === active ? "active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(x)}
              >
                {x[0]}
              </button>
            ))}
          </div>
          <p className={list.length ? "sr-only" : "emoji-empty"} role="status">
            {list.length
              ? needle
                ? L(`${list.length} نتيجة`, `${list.length} emoji found`)
                : ""
              : L("لا توجد نتائج", "No emoji found")}
          </p>
    </>
  );
  return (
    <div
      className="emoji-wrap"
      ref={wrapRef}
      onBlur={(e) => {
        // The mobile sheet lives outside this box and keeps its own focus trap.
        if (open && !mobile && !wrapRef.current.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className="icon-btn emoji-btn"
        aria-label={L("إضافة إيموجي", "Add emoji")}
        aria-haspopup="dialog"
        aria-expanded={open}
        // Safari does not focus a clicked button, so without this the blur closes the picker and the click reopens it.
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggle}
      >
        <Smile size={18} />
      </button>
      <span role="status" className={tooLong ? "emoji-note" : "sr-only"}>
        {tooLong ? L("النص طويل جدًا للإضافة", "Too long to add") : ""}
      </span>
      {open && mobile && (
        <BottomSheet label={L("اختيار إيموجي", "Choose an emoji")} onClose={() => close(true)} initialFocusRef={searchRef}>
          {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- keys bubble up from the search box inside this sheet */}
          <div className="emoji-sheet" onKeyDown={onKey}>
            {panel}
          </div>
        </BottomSheet>
      )}
      {open && !mobile && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- keys bubble up from the search box inside this dialog
        <div
          className="emoji-pop"
          role="dialog"
          aria-label={L("اختيار إيموجي", "Choose an emoji")}
          onKeyDown={onKey}
        >
          {panel}
        </div>
      )}
    </div>
  );
}
export /* eslint-enable react/prop-types */
function Feed({ savedOnly = false }) {
  const { user, setToast, celebrate } = useApp();
  const [t, L] = useText();
  const params = new URLSearchParams(useLocation().search);
  const [community, setCommunity] = useState(params.get("community") || ""),
    [mode, setMode] = useState("all"),
    [body, setBody] = useState(""),
    [bodyRich, setBodyRich] = useState(null),
    [composeKey, setComposeKey] = useState(0),
    bodyRef = React.useRef(null),
    editorApiRef = React.useRef(null),
    [refresh, setRefresh] = useState(0),
    [busy, setBusy] = useState(false),
    [pollDraft, setPollDraft] = useState(emptyPoll),
    [limit, setLimit] = useState(20);
  const [older, setOlder] = useState([]),
    [olderCursor, setOlderCursor] = useState(null);
  useEffect(() => {
    setLimit(20);
    setOlder([]);
    setOlderCursor(null);
  }, [community, mode]);
  // Up to 100 posts: widen the live window. Beyond that: append older pages
  // through the `before` cursor.
  async function showMore() {
    if (limit < 100 && !older.length) return setLimit((x) => Math.min(100, x + 20));
    const last = (older.length ? older : data.items).at(-1);
    try {
      const p = await api(
        `/posts?${community ? "community=" + community + "&" : ""}${mode === "following" ? "mode=following&" : ""}limit=20&before=${encodeURIComponent(last.createdAt)}`,
      );
      setOlder((x) => [...x, ...p.items]);
      setOlderCursor(p.hasMore ? p.nextBefore : null);
    } catch (e) {
      setToast(e.message);
    }
  }
  // "Show more" grows the window instead of stitching pages, so a refresh
  // after a reaction/comment keeps every visible post consistent.
  const { data, loading, error, stale, updatedAt, reload } = useData(
    savedOnly
      ? "/saved"
      : `/posts?${community ? "community=" + community + "&" : ""}${mode === "following" ? "mode=following&" : ""}limit=${limit}`,
    refresh,
  );
  const stagger = useStagger(data?.items);
  // Pull-to-refresh (touch) and the same action as a button.
  const ptr = usePullToRefresh(async () => {
    setLimit(20);
    setOlder([]);
    setOlderCursor(null);
    setRefresh((x) => x + 1);
  });
  // Auto-saved draft of the new post, one per community.
  const draft = useDraft(user && community ? `post:${community}` : "", { text: body, rich: bodyRich }, (d) => {
    setBody(d.text);
    setBodyRich(d.rich);
  });
  const [joined, setJoined] = useState(null);
  useEffect(() => {
    if (user && community)
      api(`/communities/${community}`)
        .then((x) => setJoined(x.joined))
        .catch(() => setJoined(false));
    else setJoined(null);
  }, [community, user, refresh]);
  // Images are uploaded as soon as they are picked, then referenced by id
  // when the post is published (unused uploads are cleaned up server-side).
  const [images, setImages] = useState([]),
    [uploading, setUploading] = useState(false);
  async function pickImages(e) {
    const files = [...(e.target.files || [])].slice(0, 4 - images.length);
    e.target.value = "";
    if (!files.length) return;
    setUploading(true);
    try {
      for (const file of files) {
        if (!file.type.startsWith("image/")) throw new Error("unsupported_file_type");
        const dataUrl = await resizeToDataUrl(file, 1600);
        const r = await api("/media/images", {
          method: "POST",
          body: JSON.stringify({ image: dataUrl }),
        });
        setImages((x) => [...x, r]);
      }
    } catch (err) {
      setToast(
        {
          unsupported_file_type: L("نوع الملف غير مدعوم", "Unsupported file type"),
          file_too_large: L("الصورة كبيرة جدًا", "Image is too large"),
          invalid_image: L("تعذّر قراءة الصورة", "Could not read the image"),
          unsupported_image: L("هذا الملف ليس صورة مدعومة. استخدم JPEG أو PNG أو WebP أو GIF.", "This file is not a supported image. Use JPEG, PNG, WebP or GIF."),
          upload_limit_reached: L("وصلت للحد اليومي للرفع", "Daily upload limit reached"),
        }[err.message] || err.message,
      );
    } finally {
      setUploading(false);
    }
  }
  async function removeImage(img) {
    setImages((x) => x.filter((i) => i.id !== img.id));
    api(`/media/images/${img.id}`, { method: "DELETE" }).catch(() => {});
  }
  async function publish(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await api("/posts", {
        method: "POST",
        body: JSON.stringify({
          ...(bodyRich ? { bodyRich } : { body }),
          community,
          imageIds: images.map((i) => i.id),
          // What each image shows, for screen readers (optional).
          imageAlts: Object.fromEntries(images.filter((i) => i.alt?.trim()).map((i) => [i.id, i.alt.trim()])),
          ...(pollPayload(pollDraft) ? { poll: pollPayload(pollDraft) } : {}),
        }),
      });
      draft.discard();
      setBody("");
      setBodyRich(null);
      setComposeKey((k) => k + 1);
      setImages([]);
      setPollDraft(emptyPoll());
      setRefresh((x) => x + 1);
      if (created?.pendingReview)
        setToast(
          L(
            "استلمنا منشورك. سيظهر بعد مراجعة المشرف، لأن حسابك جديد.",
            "We got your post. It shows after a moderator checks it, because your account is new.",
          ),
        );
      else celebrate(L("تم نشر منشورك", "Your post is published"));
    } catch (e) {
      setToast(
        e.message === "join_community_first"
          ? L("انضم للمجتمع أولًا", "Join the community first")
          : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PullIndicator ptr={ptr} />
      <AppHeading
        eyebrow={
          savedOnly
            ? L("احتفظ بما يهمك", "KEEP WHAT MATTERS")
            : L("المحادثة المستمرة", "THE CONVERSATION")
        }
        title={savedOnly ? t.saved : t.feed}
        description={
          savedOnly
            ? L(
                "المنشورات التي حفظتها في مكان واحد.",
                "Posts you saved, all in one place.",
              )
            : L(
                "مساحة للأسئلة والأفكار والخبرة التي يمكن مشاركتها.",
                "A space for questions, ideas and experience worth sharing.",
              )
        }
      />
      <div className="feed-layout">
        <div className="feed-main">
          {!savedOnly && (
            <>
              <div className="feed-filters">
                <button
                  className={!community && mode === "all" ? "active" : ""}
                  onClick={() => {
                    setCommunity("");
                    setMode("all");
                  }}
                >
                  {L("الكل", "All")}
                </button>
                {user && (
                  <button
                    className={mode === "following" ? "active" : ""}
                    onClick={() => {
                      setCommunity("");
                      setMode("following");
                    }}
                  >
                    {L("أتابعهم", "Following")}
                  </button>
                )}
                {personaData.map((p) => (
                  <button
                    key={p.slug}
                    className={community === p.slug ? "active" : ""}
                    onClick={() => {
                      setCommunity(p.slug);
                      setMode("all");
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="feed-tools">
                <RefreshButton ptr={ptr} />
              </div>
              {user && community && joined && (
                <form className="compose" onSubmit={publish}>
                  <div className="compose-row">
                    <span className="avatar">{user.name.charAt(0)}</span>
                    <RichInput
                      text={body}
                      rich={bodyRich}
                      onChange={(t2, r) => (setBody(t2), setBodyRich(r))}
                      resetKey={composeKey}
                      inputRef={bodyRef}
                      editorApiRef={editorApiRef}
                      maxLength={3000}
                      label={L("نص المنشور", "Post text")}
                      placeholder={L("ما الفكرة التي تحب مشاركتها؟", "What would you like to share?")}
                      search={searchMembers}
                      L={L}
                    />
                  </div>
                  {images.length > 0 && (
                    <div className="compose-images">
                      {images.map((img) => (
                        <figure key={img.id}>
                          <img src={img.url} alt={img.alt || ""} />
                          <input
                            className="compose-image-alt"
                            type="text"
                            maxLength={300}
                            dir="auto"
                            value={img.alt || ""}
                            placeholder={L("صف الصورة (اختياري)", "Describe the image (optional)")}
                            aria-label={L("وصف الصورة لقارئ الشاشة", "Image description for screen readers")}
                            onChange={(e) =>
                              setImages((xs) => xs.map((x) => (x.id === img.id ? { ...x, alt: e.target.value } : x)))
                            }
                          />
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={L("إزالة الصورة", "Remove image")}
                            onClick={() => removeImage(img)}
                          >
                            <X size={14} />
                          </button>
                        </figure>
                      ))}
                    </div>
                  )}
                  {pollDraft.on && <PollComposer value={pollDraft} onChange={setPollDraft} L={L} />}
                  <div className="compose-bottom">
                    <EmojiPicker inputRef={bodyRef} editorApiRef={editorApiRef} value={body} onChange={(v) => (setBody(v), setBodyRich(null))} maxLength={3000} />
                    <span>{body.length}/3000</span>
                    <DraftNote status={draft.status} L={L} />
                    <label
                      className={`button button-outline compose-attach ${images.length >= 4 || uploading ? "disabled" : ""}`}
                    >
                      <Plus size={15} />
                      {uploading
                        ? t.loading
                        : L(`صور (${images.length}/4)`, `Images (${images.length}/4)`)}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        multiple
                        hidden
                        disabled={images.length >= 4 || uploading}
                        onChange={pickImages}
                        aria-label={L("أضف صورًا", "Add images")}
                      />
                    </label>
                    <button
                      type="button"
                      className="button button-outline"
                      aria-pressed={pollDraft.on}
                      onClick={() => setPollDraft((x) => (x.on ? emptyPoll() : { ...x, on: true }))}
                    >
                      {pollDraft.on ? L("إزالة الاستطلاع", "Remove poll") : L("إضافة استطلاع", "Add a poll")}
                    </button>
                    <button
                      className="button button-accent"
                      disabled={busy || uploading || body.trim().length < 2 || body.length > 3000 || !pollReady(pollDraft)}
                    >
                      {t.publish}
                      <Send size={16} />
                    </button>
                  </div>
                </form>
              )}
              {user && community && joined === false && (
                <div className="join-prompt">
                  <Info size={18} />
                  {L(
                    "انضم لهذا المجتمع لتتمكن من النشر.",
                    "Join this community to publish.",
                  )}{" "}
                  <Link to={`/communities/${community}`}>
                    {t.join}
                    <ArrowUpLeft size={15} />
                  </Link>
                </div>
              )}
            </>
          )}
          <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
            {data?.items?.length ? (
              <>
                <PostList
                  posts={[...data.items, ...older]}
                  stagger={stagger}
                  onChange={() => setRefresh((x) => x + 1)}
                />
                {(older.length ? olderCursor : data.hasMore) && (
                  <button
                    type="button"
                    className="button button-outline load-older"
                    onClick={showMore}
                  >
                    {L("عرض منشورات أقدم", "Show older posts")}
                  </button>
                )}
              </>
            ) : (
              <Empty
                icon={MessageCircle}
                title={
                  savedOnly
                    ? L("لم تحفظ أي منشورات بعد", "No saved posts yet")
                    : L("لا توجد منشورات هنا بعد", "No posts here yet")
                }
                body={
                  savedOnly
                    ? L(
                        "يمكنك حفظ أي منشور لتعود إليه لاحقًا.",
                        "Save posts to revisit them later.",
                      )
                    : L(
                        "اختر مجتمعًا وانضم إليه لتبدأ المحادثة.",
                        "Choose a community and join to start the conversation.",
                      )
                }
                action={savedOnly ? t.feed : t.communities}
                href={savedOnly ? "/feed" : "/communities"}
              />
            )}
          </Loadable>
        </div>
        <aside className="feed-aside">
          <div className="mini-panel">
            <span className="eyebrow">
              {L("مجتمعاتك القادمة", "DISCOVER SPACES")}
            </span>
            <h3>
              {L("أربع زوايا، منظور أوسع.", "Four spaces. More perspectives.")}
            </h3>
            {personaData.map((p) => (
              <Link
                className="side-community"
                key={p.slug}
                to={`/communities/${p.slug}`}
              >
                <span className={`side-community-icon ${p.color}`}>
                  <p.icon size={17} />
                </span>
                {p.name}
                <ArrowUpLeft size={15} />
              </Link>
            ))}
          </div>
        </aside>
      </div>
    </>
  );
}
export function PostDetail() {
  const { id } = useParams(),
    { setToast } = useApp();
  const [t, L] = useText();
  const [refresh, setRefresh] = useState(0),
    [editing, setEditing] = useState(false),
    [editBody, setEditBody] = useState(""),
    [editRich, setEditRich] = useState(null);
  const { data, loading, error, stale, updatedAt, reload } = useData(`/posts/${id}`, refresh);
  const p = data?.item;
  return (
    <>
      <AppHeading eyebrow={t.feed} title={L("المحادثة", "Conversation")} />
      <div className="narrow-content">
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          {p ? (
            <>
              <PostList posts={[p]} onChange={() => setRefresh((x) => x + 1)} />
              {p.own && (
                <div className="post-edit-wrap">
                  {editing ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await api(`/posts/${id}`, {
                            method: "PATCH",
                            body: JSON.stringify(editRich ? { bodyRich: editRich } : { body: editBody }),
                          });
                          setEditing(false);
                          setRefresh((x) => x + 1);
                          setToast(L("تم تعديل المنشور", "Post updated"));
                        } catch (e) {
                          setToast(e.message);
                        }
                      }}
                    >
                      <label>
                        {L("عدّل منشورك", "Edit your post")}
                        <RichInput
                          text={editBody}
                          rich={editRich}
                          onChange={(t2, r) => (setEditBody(t2), setEditRich(r))}
                          maxLength={3000}
                          label={L("عدّل منشورك", "Edit your post")}
                          search={searchMembers}
                          L={L}
                        />
                      </label>
                      <div>
                        <button className="button button-accent">
                          {L("احفظ التعديل", "Save changes")}
                        </button>
                        <button
                          type="button"
                          className="button button-outline"
                          onClick={() => setEditing(false)}
                        >
                          {t.cancel}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      className="post-edit-trigger"
                      onClick={() => {
                        setEditBody(p.body);
                        setEditRich(p.bodyRich || null);
                        setEditing(true);
                      }}
                    >
                      <PenLine size={16} />
                      {L("تعديل المنشور", "Edit post")}
                    </button>
                  )}
                </div>
              )}
              <div className="comments-panel">
                <CommentThread key={id} postId={id} Emoji={EmojiPicker} search={searchMembers} />
              </div>
            </>
          ) : (
            <Empty title={L("المنشور غير متاح", "Post unavailable")} />
          )}
        </Loadable>
      </div>
    </>
  );
}
