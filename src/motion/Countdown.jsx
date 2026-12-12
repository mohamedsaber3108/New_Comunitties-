/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useState } from "react";

// Time left until `to`, as days, hours and minutes, ticking once a minute
// (seconds would make screen readers chatty and move too much). Shows
// nothing once the time has passed. The digits roll in when they change
// (CSS .usam-countdown-digit); reduced motion keeps them still.
const MINUTE = 60 * 1000;

function parts(ms) {
  const m = Math.max(0, Math.floor(ms / MINUTE));
  return { d: Math.floor(m / 1440), h: Math.floor((m % 1440) / 60), m: m % 60 };
}

export function Countdown({ to, labels, locale, title }) {
  const target = new Date(to).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!(target > Date.now())) return undefined;
    const id = setInterval(() => setNow(Date.now()), MINUTE / 4);
    return () => clearInterval(id);
  }, [target]);
  if (!(target > now)) return null;
  const p = parts(target - now);
  const fmt = (n) => n.toLocaleString(locale, { minimumIntegerDigits: 2 });
  return (
    <div className="usam-countdown" role="timer" aria-label={`${title}: ${p.d} ${labels.d}, ${p.h} ${labels.h}, ${p.m} ${labels.m}`}>
      <span className="usam-countdown-title" aria-hidden="true">
        {title}
      </span>
      {[
        ["d", p.d],
        ["h", p.h],
        ["m", p.m],
      ].map(([k, v]) => (
        <span className="usam-countdown-cell" key={k} aria-hidden="true">
          <b className="usam-countdown-digit" key={v}>
            {fmt(v)}
          </b>
          <small>{labels[k]}</small>
        </span>
      ))}
    </div>
  );
}
