/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";

// A slow loop of items that pauses on hover and on keyboard focus. The
// list shows once for screen readers; the copy that makes the loop
// seamless is hidden from them. Reduced motion: no loop, items wrap.
// RTL runs the other way (CSS, from dir).
export function Marquee({ items, label, className = "", speed = "slow" }) {
  return (
    <div className={`usam-marquee speed-${speed} ${className}`} role="region" aria-label={label}>
      <div className="usam-marquee-track">
        <ul className="usam-marquee-list">
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
        <ul className="usam-marquee-list" aria-hidden="true">
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
