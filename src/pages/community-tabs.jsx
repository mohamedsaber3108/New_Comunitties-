/* eslint-disable react/prop-types -- internal components, props documented above each one */
// The tab bodies of /communities/:slug (Members, Events, About, Rules) and the
// "I accept the rules" dialog. The Posts tab stays in communities.jsx.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpLeft, CalendarDays, MapPin, ScrollText, Users } from "lucide-react";
import { Dialog } from "../ui.jsx";
import { AvatarImage, useApp, useText } from "../core.jsx";
import { Empty, Loadable, loadMoreRow, stateOf, useData, useMorePages } from "./common.jsx";

// Members: paginated, only people who chose to be listed (same rule as the
// member directory; the server filters blocked people too).
export function MembersTab({ slug, total }) {
  const [, L] = useText();
  const base = `/communities/${slug}/members?limit=24`;
  const first = useData(base);
  const more = useMorePages(base, first.data, 0);
  return (
    <Loadable {...stateOf(first)}>
      {more.items.length ? (
        <>
          <p className="muted community-members-note">
            {L(
              `${total ?? first.data?.total ?? 0} عضو في المجتمع. تظهر هنا الملفات التي اختار أصحابها الظهور فقط.`,
              `${total ?? first.data?.total ?? 0} members. Only people who chose to appear in the directory are listed.`,
            )}
          </p>
          <ul className="community-members" data-testid="community-members">
            {more.items.map((m) => (
              <li key={m.id}>
                <Link to={`/members/${m.username}`} className="community-member">
                  <AvatarImage person={m} className="community-member-avatar" />
                  <span>
                    <strong dir="auto">{m.name}</strong>
                    <small dir="auto">{m.headline || m.bio || ""}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {(more.hasMore || more.items.length > 24) && loadMoreRow(more, L)}
        </>
      ) : (
        <Empty
          icon={Users}
          title={L("لا يوجد أعضاء ظاهرون بعد", "No visible members yet")}
          body={L("سيظهر هنا الأعضاء الذين يسمحون بظهور ملفهم.", "Members who allow their profile to be shown will appear here.")}
        />
      )}
    </Loadable>
  );
}

export function EventsTab({ slug }) {
  const { lang } = useApp();
  const [, L] = useText();
  const list = useData(`/events?community=${encodeURIComponent(slug)}`);
  const items = list.data?.items || [];
  return (
    <Loadable {...stateOf(list)}>
      {items.length ? (
        <ul className="community-events" data-testid="community-events">
          {items.map((ev) => (
            <li key={ev.id}>
              <Link to={`/events/${ev.id}`} className="community-event">
                <strong dir="auto">{ev.title}</strong>
                <span>
                  <CalendarDays size={15} aria-hidden="true" />{" "}
                  {new Date(ev.startsAt).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" })}
                </span>
                <span>
                  <MapPin size={15} aria-hidden="true" /> {ev.venue || L("المكان يحدد لاحقًا", "Venue to be confirmed")}
                </span>
                <span className="text-link">
                  {L("التفاصيل", "Details")} <ArrowUpLeft size={15} aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          icon={CalendarDays}
          title={L("لا توجد فعاليات قادمة", "No upcoming events")}
          body={L("ستظهر هنا فعاليات هذا المجتمع عند نشرها.", "Events of this community appear here when they are published.")}
          href="/events"
          action={L("كل الفعاليات", "All events")}
        />
      )}
    </Loadable>
  );
}

// About: the description the admins edited (the persona text is the fallback).
export function AboutTab({ description, members, fallback }) {
  const [, L] = useText();
  const text = (description || "").trim() || fallback;
  return (
    <div className="community-about" data-testid="community-about">
      <p dir="auto" className="community-text">
        {text}
      </p>
      <p className="muted">
        <Users size={16} aria-hidden="true" /> {L(`${members} عضو`, `${members} members`)}
      </p>
    </div>
  );
}

export function RulesTab({ rules }) {
  const [, L] = useText();
  const text = (rules || "").trim();
  return text ? (
    <div className="community-rules" data-testid="community-rules">
      <p dir="auto" className="community-text">
        {text}
      </p>
    </div>
  ) : (
    <Empty icon={ScrollText} title={L("لم تُحدَّد قواعد بعد", "No rules set yet")} body={L("تسري إرشادات المنصة العامة.", "The platform guidelines apply.")} href="/guidelines" action={L("إرشادات المنصة", "Platform guidelines")} />
  );
}

// Asked before joining a community that has rules. Accepting is recorded on
// the server with the join (POST /communities/:slug/join { acceptRules: true }).
export function RulesDialog({ name, rules, busy, onAccept, onClose }) {
  const [, L] = useText();
  const [ok, setOk] = useState(false);
  const ref = useRef(null);
  return (
    <Dialog className="perk-apply-panel" aria-labelledby="rules-dialog-title" initialFocusRef={ref} onClose={onClose}>
      <button type="button" className="perk-panel-scrim" aria-label={L("إغلاق", "Close")} onClick={onClose} />
      <form
        className="bill-form community-rules-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok && !busy) onAccept();
        }}
      >
        <h2 id="rules-dialog-title">{L(`قواعد ${name}`, `Rules of ${name}`)}</h2>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard */}
        <div className="community-rules-box" tabIndex={0} role="region" aria-label={L("نص القواعد", "Rules text")}>
          <p dir="auto" className="community-text">
            {rules}
          </p>
        </div>
        <label className="check-row">
          <input ref={ref} type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
          {L("أقبل قواعد هذا المجتمع", "I accept the rules")}
        </label>
        <div className="bill-dialog-actions">
          <button type="submit" className="button button-accent" disabled={!ok || busy} aria-busy={busy}>
            {L("انضم", "Join")}
          </button>
          <button type="button" className="button button-outline" onClick={onClose}>
            {L("إلغاء", "Cancel")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
