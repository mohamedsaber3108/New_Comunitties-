/* eslint-disable react/prop-types -- internal components; props are documented above each one */
// Polls in posts: the card shown under a post and the composer fields.
// Plain text only (React escapes it), native radios, logical CSS properties so
// Arabic (RTL) and English (LTR) both lay out correctly.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useId, useState } from "react";
import { dateTime } from "./dates.js";

export const POLL_MIN = 2;
export const POLL_MAX = 6;
export const emptyPoll = () => ({ on: false, question: "", options: ["", ""], closesAt: "" });

// The `poll` object for POST /posts, or null when the composer has none.
export function pollPayload(p) {
  if (!p?.on) return null;
  const options = p.options.map((o) => o.trim()).filter(Boolean);
  const closes = p.closesAt ? new Date(p.closesAt) : null;
  return {
    question: p.question.trim(),
    options,
    ...(closes && !Number.isNaN(closes.getTime()) ? { closesAt: closes.toISOString() } : {}),
  };
}

// True when the composer's poll can be sent (so the Publish button can wait).
export function pollReady(p) {
  if (!p?.on) return true;
  const x = pollPayload(p);
  const distinct = new Set(x.options.map((o) => o.toLowerCase()));
  return x.question.length >= 2 && x.options.length >= POLL_MIN && distinct.size === x.options.length;
}

export function PollComposer({ value, onChange, L }) {
  const uid = useId();
  const set = (patch) => onChange({ ...value, ...patch });
  const setOption = (i, text) => set({ options: value.options.map((o, j) => (j === i ? text : o)) });
  return (
    <fieldset className="poll-compose">
      <legend>{L("استطلاع", "Poll")}</legend>
      <label htmlFor={`${uid}-q`}>{L("سؤال الاستطلاع", "Poll question")}</label>
      <input
        id={`${uid}-q`}
        type="text"
        dir="auto"
        maxLength={200}
        value={value.question}
        onChange={(e) => set({ question: e.target.value })}
        required
      />
      {value.options.map((o, i) => (
        <div className="poll-compose-option" key={i}>
          <label htmlFor={`${uid}-o${i}`}>{L(`الخيار ${i + 1}`, `Option ${i + 1}`)}</label>
          <input
            id={`${uid}-o${i}`}
            type="text"
            dir="auto"
            maxLength={100}
            value={o}
            onChange={(e) => setOption(i, e.target.value)}
            required={i < POLL_MIN}
          />
          {value.options.length > POLL_MIN && (
            <button
              type="button"
              className="button button-outline"
              onClick={() => set({ options: value.options.filter((_, j) => j !== i) })}
              aria-label={L(`إزالة الخيار ${i + 1}`, `Remove option ${i + 1}`)}
            >
              {L("إزالة", "Remove")}
            </button>
          )}
        </div>
      ))}
      {value.options.length < POLL_MAX && (
        <button type="button" className="button button-outline" onClick={() => set({ options: [...value.options, ""] })}>
          {L("إضافة خيار", "Add option")}
        </button>
      )}
      <label htmlFor={`${uid}-c`}>{L("يُغلق في (اختياري)", "Closes at (optional)")}</label>
      <input id={`${uid}-c`} type="datetime-local" value={value.closesAt} onChange={(e) => set({ closesAt: e.target.value })} />
      <p className="poll-note">
        {L(
          "التصويت نهائي ولا يمكن تغييره. تظهر النتائج لمن صوّت أو بعد الإغلاق، ولا تظهر هوية المصوّتين.",
          "A vote is final. Results show to members who voted, or after the poll closes. Voters are never named.",
        )}
      </p>
    </fieldset>
  );
}

// poll: the server view. onVote(optionId) returns a promise; onSignIn runs
// when a signed-out visitor tries to vote.
export function PollCard({ poll, user, onVote, onSignIn, L }) {
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const name = useId();
  if (!poll) return null;
  const closesText = poll.closesAt ? dateTime(poll.closesAt, L) : "";
  async function submit(e) {
    e.preventDefault();
    if (!user) return onSignIn?.();
    if (!choice) return;
    setBusy(true);
    try {
      await onVote(choice);
    } finally {
      setBusy(false);
    }
  }
  if (poll.showResults) {
    const total = poll.totalVotes || 0;
    return (
      <section className="poll-card" aria-label={L("استطلاع", "Poll")}>
        <h3 className="poll-question" dir="auto">{poll.question}</h3>
        <ul className="poll-results">
          {poll.options.map((o) => {
            const pct = total ? Math.round(((o.votes || 0) / total) * 100) : 0;
            const mine = poll.myOptionId === o.id;
            return (
              <li key={o.id} className={mine ? "mine" : ""}>
                <div className="poll-row">
                  <span dir="auto">
                    {o.text}
                    {mine && <strong> {L("(تصويتك)", "(your vote)")}</strong>}
                  </span>
                  <span>
                    {o.votes} · {pct}%
                  </span>
                </div>
                <div className="poll-bar" aria-hidden="true">
                  <span style={{ inlineSize: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="poll-note" role="status">
          {L(`إجمالي الأصوات: ${total}`, `Total votes: ${total}`)}
          {poll.closed ? ` · ${L("مغلق", "Closed")}` : closesText ? ` · ${L("يُغلق", "Closes")} ${closesText}` : ""}
        </p>
      </section>
    );
  }
  return (
    <form className="poll-card" onSubmit={submit}>
      <fieldset>
        <legend className="poll-question" dir="auto">{poll.question}</legend>
        {poll.options.map((o) => (
          <label className="poll-option" key={o.id}>
            <input type="radio" name={name} value={o.id} checked={choice === o.id} onChange={() => setChoice(o.id)} />
            <span dir="auto">{o.text}</span>
          </label>
        ))}
      </fieldset>
      <div className="poll-actions">
        <button className="button button-accent" disabled={busy || (user && !choice)}>
          {user ? L("صوّت", "Vote") : L("سجّل الدخول للتصويت", "Sign in to vote")}
        </button>
        <span className="poll-note">
          {L("التصويت نهائي. تظهر النتائج بعد تصويتك.", "A vote is final. Results show after you vote.")}
          {closesText ? ` ${L("يُغلق", "Closes")} ${closesText}` : ""}
        </span>
      </div>
    </form>
  );
}
