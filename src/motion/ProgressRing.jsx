/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";

// A small ring that draws in to `value` of `max` (stroke-dashoffset, kit
// chart-draw timing). Decorative: the text next to it carries the number.
export function ProgressRing({ value, max, size = 40 }) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <svg className="usam-ring" viewBox="0 0 40 40" width={size} height={size} aria-hidden="true" focusable="false">
      <circle className="usam-ring-track" cx="20" cy="20" r="16" pathLength="1" />
      <circle className="usam-ring-fill" cx="20" cy="20" r="16" pathLength="1" style={{ "--share": share }} />
    </svg>
  );
}
