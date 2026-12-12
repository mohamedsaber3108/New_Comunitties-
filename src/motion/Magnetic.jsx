/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useRef } from "react";

// Pulls its child a little toward the pointer (max --usam-magnetic-strength),
// then springs back with the CSS spring curve. Desktop only (CSS media
// query); off for reduced motion. Plain DOM and CSS, so the main chunk
// carries no animation library for it. The child keeps its own focus ring
// and click target.
export function Magnetic({ children, className = "" }) {
  const ref = useRef(null);
  const set = (x, y) => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--mx", x.toFixed(3));
    el.style.setProperty("--my", y.toFixed(3));
  };
  return (
    <span
      ref={ref}
      className={`usam-magnetic ${className}`}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
      }}
      onPointerLeave={() => set(0, 0)}
    >
      {children}
    </span>
  );
}
