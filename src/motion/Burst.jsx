/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { useMotionPrefs } from "./useMotionPrefs.js";

// A one-off burst of small particles. Change `fire` (a counter) to play it
// again; 0 shows nothing. "spark" is a small ring of dots (reactions),
// "confetti" is bigger and colourful (joining). Decorative, aria-hidden,
// and not rendered at all in the Reduced tier. Only transform and opacity move.
// Props: `fire` (counter), `kind` ("spark" | "confetti").
const COUNT = { spark: 8, confetti: 14 };
const COLORS = ["var(--accent)", "var(--brand-gold)", "#dc7653", "#5b9bc2", "#9a7bc4", "#4fae80"];

export function Burst({ fire, kind = "spark" }) {
  const { reduced } = useMotionPrefs();
  if (!fire || reduced) return null;
  const n = COUNT[kind] || COUNT.spark;
  return (
    <span key={fire} className={`usam-burst usam-burst-${kind}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i
          key={i}
          style={{
            "--a": `${(360 / n) * i}deg`,
            "--c": COLORS[i % COLORS.length],
            "--d": kind === "confetti" ? `${28 + (i % 3) * 10}px` : "16px",
          }}
        />
      ))}
    </span>
  );
}
