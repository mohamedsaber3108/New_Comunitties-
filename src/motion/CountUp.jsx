/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";

// Counts from 0 to `value` once, when it first scrolls into view.
// Reduced motion shows the final number at once. Screen readers always
// get the final number (aria-label), never the moving one.
export function CountUp({ value, locale, duration = motionTokens.duration.countUp, className = "" }) {
  const ref = useRef(null);
  const { reduced } = useMotionPrefs();
  const [shown, setShown] = useState(reduced ? value : 0);
  const fmt = (n) => Math.round(n).toLocaleString(locale);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced || typeof IntersectionObserver === "undefined") {
      setShown(value);
      return undefined;
    }
    let frame = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const start = performance.now();
        const step = (now) => {
          const t = Math.min(1, (now - start) / (duration * 1000));
          // easeOutCubic, close to the standard token curve.
          setShown(value * (1 - (1 - t) ** 3));
          if (t < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value, reduced, duration]);
  return (
    <span ref={ref} className={`usam-countup ${className}`} aria-label={fmt(value)}>
      <span aria-hidden="true">{fmt(shown)}</span>
    </span>
  );
}
