/* eslint-disable react/prop-types -- small local components; the app has no PropTypes dependency. */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useEffect, useState } from "react";
import { useSearchParams, useParams, Link } from "react-router-dom";
import { Search, UserRound, ArrowUpLeft, CalendarDays, Hash, X } from "lucide-react";
import { api, useApp, useText } from "../core.jsx";
import { useData, AppHeading, Loadable, PostList } from "./common.jsx";

// Trending tags of the last 7 days (public data).
function TrendingTags({ L }) {
  const { data } = useData("/tags/trending?days=7&limit=10");
  if (!data?.items?.length) return null;
  return (
    <section aria-label={L("وسوم رائجة", "Trending tags")}>
      <h2>{L("وسوم رائجة", "Trending tags")}</h2>
      <div className="tag-chips">
        {data.items.map((t) => (
          <Link key={t.tag} to={`/tags/${encodeURIComponent(t.tag)}`} className="tag-chip">
            <bdi>#{t.tag}</bdi>
            <span>{t.posts}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

// The member's own recent searches, each deletable.
function RecentSearches({ L, onPick, refresh }) {
  const { data, reload } = useData("/me/recent-searches", refresh);
  const items = data?.items || [];
  if (!items.length) return null;
  const forget = (id) => api(id ? `/me/recent-searches/${id}` : "/me/recent-searches", { method: "DELETE" }).then(reload, () => {});
  return (
    <section aria-label={L("عمليات البحث الأخيرة", "Recent searches")}>
      <h2>{L("عمليات البحث الأخيرة", "Recent searches")}</h2>
      <ul className="search-recent">
        {items.map((r) => (
          <li key={r.id}>
            <button type="button" className="button-reset recent-text" onClick={() => onPick(r.q)}>
              <bdi>{r.q}</bdi>
            </button>
            <button type="button" className="button-reset" onClick={() => forget(r.id)} aria-label={L(`حذف ${r.q}`, `Remove ${r.q}`)}>
              <X size={16} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="button button-outline" onClick={() => forget(null)}>
        {L("مسح الكل", "Clear all")}
      </button>
    </section>
  );
}

// Short suggestions under the box while typing (2+ characters).
function useSuggestions(q) {
  const [items, setItems] = useState([]);
  const text = q.trim();
  useEffect(() => {
    if (text.length < 2) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      api(`/search/suggest?q=${encodeURIComponent(text)}`)
        .then((x) => live && setItems(x.items || []))
        .catch(() => live && setItems([]));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text]);
  return text.length < 2 ? [] : items;
}

// /tags/:tag: published posts that use the tag.
export function TagPage() {
  const [, L] = useText();
  const { tag = "" } = useParams();
  const { data, loading, error, stale, updatedAt, reload } = useData(`/tags/${encodeURIComponent(tag)}`);
  return (
    <>
      <AppHeading eyebrow={L("وسم", "TAG")} title={<bdi>#{tag}</bdi>} description={L("المنشورات التي تستخدم هذا الوسم.", "Posts that use this tag.")} />
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data?.items?.length ? <PostList posts={data.items} /> : <p>{L("لا توجد منشورات بهذا الوسم بعد.", "No posts use this tag yet.")}</p>}
      </Loadable>
      <TrendingTags L={L} />
    </>
  );
}

export function SearchPage() {
  const [t, L] = useText();
  const { user } = useApp();
  // The address holds the search, so a link, a refresh and Back all work.
  const [params, setParams] = useSearchParams();
  const submitted = (params.get("q") || "").trim();
  // What the person typed since the last search; it is dropped when the address changes (Back).
  const [typed, setTyped] = useState({ at: submitted, text: submitted });
  const q = typed.at === submitted ? typed.text : submitted;
  const setQ = (text) => setTyped({ at: submitted, text });
  const [recentTick, setRecentTick] = useState(0);
  const suggestions = useSuggestions(submitted === q ? "" : q);
  const run = (text) => {
    const v = String(text || "").trim();
    setQ(v);
    setParams(v ? { q: v } : {});
    if (user && v.length >= 2) api("/me/recent-searches", { method: "POST", body: JSON.stringify({ q: v }) }).then(() => setRecentTick((n) => n + 1), () => {});
  };
  const { data, loading, error, stale, updatedAt, reload } = useData(
    `/search?q=${encodeURIComponent(submitted)}`,
    0,
    submitted.length >= 2,
  );
  return (
    <>
      <AppHeading
        eyebrow={L("اعثر على ما يهمك", "FIND WHAT MATTERS")}
        title={t.search}
        description={L(
          "ابحث عن أعضاء ومنشورات وفعاليات منشورة.",
          "Search published members, posts and events.",
        )}
      />
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(new FormData(e.currentTarget).get("q"));
        }}
      >
        <Search size={20} />
        <input
          key={submitted}
          name="q"
          defaultValue={submitted}
          onChange={(e) => setQ(e.target.value)}
          minLength="2"
          placeholder={L(
            "اسم، موضوع، أو فعالية...",
            "Name, topic, or event...",
          )}
          autoFocus
        />
        <button className="button button-accent">{t.search}</button>
      </form>
      {suggestions.length > 0 && (
        <ul className="search-suggest" aria-label={L("اقتراحات", "Suggestions")}>
          {suggestions.map((s) => (
            <li key={`${s.type}:${s.href}`}>
              <Link to={s.href}>
                {s.type === "tag" ? <Hash size={16} aria-hidden="true" /> : s.type === "event" ? <CalendarDays size={16} aria-hidden="true" /> : <UserRound size={16} aria-hidden="true" />}
                <bdi>{s.text}</bdi>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {submitted.length < 2 && (
        <>
          {user && <RecentSearches L={L} onPick={run} refresh={recentTick} />}
          <TrendingTags L={L} />
        </>
      )}
      {submitted.length >= 2 && (
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          <div className="search-results">
            <h2>
              {t.members} <span>{data?.members?.length || 0}</span>
            </h2>
            {data?.members?.map((m) => (
              <Link
                key={m.id}
                to={`/members/${m.username}`}
                className="search-item"
              >
                <UserRound size={19} />
                <bdi>{m.name}</bdi>
                <span className="search-type">{L("عضو", "Member")}</span>
                <ArrowUpLeft size={16} />
              </Link>
            ))}
            <h2>
              {t.events} <span>{data?.events?.length || 0}</span>
            </h2>
            {data?.events?.map((e) => (
              <Link key={e.id} to={`/events/${e.id}`} className="search-item">
                <CalendarDays size={19} />
                <bdi>{e.title}</bdi>
                <span className="search-type">{L("فعالية", "Event")}</span>
                <ArrowUpLeft size={16} />
              </Link>
            ))}
            <h2>
              {t.feed} <span>{data?.posts?.length || 0}</span>
            </h2>
            <PostList posts={data?.posts || []} />
          </div>
        </Loadable>
      )}
    </>
  );
}
