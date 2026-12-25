// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Search, UserRound, ArrowUpLeft, CalendarDays } from "lucide-react";
import { useText } from "../core.jsx";
import { useData, AppHeading, Loadable, PostList } from "./common.jsx";

export function SearchPage() {
  const [t, L] = useText();
  // The address holds the search, so a link, a refresh and Back all work.
  const [params, setParams] = useSearchParams();
  const submitted = (params.get("q") || "").trim();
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
          const q = new FormData(e.currentTarget).get("q").trim();
          setParams(q ? { q } : {});
        }}
      >
        <Search size={20} />
        <input
          key={submitted}
          name="q"
          defaultValue={submitted}
          minLength="2"
          placeholder={L(
            "اسم، موضوع، أو فعالية...",
            "Name, topic, or event...",
          )}
          autoFocus
        />
        <button className="button button-accent">{t.search}</button>
      </form>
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
