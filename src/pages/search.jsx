// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState } from "react";
import { useLocation, Link } from "react-router-dom";
import { Search, UserRound, ArrowUpLeft, CalendarDays } from "lucide-react";
import { useText } from "../core.jsx";
import { useData, AppHeading, Loadable, PostList } from "./common.jsx";

export function SearchPage() {
  const [t, L] = useText();
  const [q, setQ] = useState(
      new URLSearchParams(useLocation().search).get("q") || "",
    ),
    [submitted, setSubmitted] = useState("");
  const { data, loading, error, stale, updatedAt, reload } = useData(
    `/search?q=${encodeURIComponent(submitted)}`,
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
          setSubmitted(q);
        }}
      >
        <Search size={20} />
        <input
          value={q}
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
