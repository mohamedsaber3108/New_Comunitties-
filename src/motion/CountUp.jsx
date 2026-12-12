/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";

// Counts from 0 to `value` once, when it first comes into view. Until then
// it shows the real number, so text that is never scrolled to (find in
// page, copy, tests) is never a fake 0. The reset to 0 happens just before
// the number reaches the screen, so the jump is not seen. `plain` keeps
// the digits as String(n) (no grouping, no locale digits). Reduced motion
// shows the final number only. Screen readers get the final number
// (a visually hidden copy while it counts; aria-label is not allowed on a
// plain span). At rest the text is the one real number.
const AHEAD = motionTokens.countUpAhead; // px below the fold where the count starts

export function CountUp({ value, locale, plain = false, duration = motionTokens.duration.countUp, className = "" }) {
  const ref = useRef(null);
  const { reduced } = useMotionPrefs();
  const [shown, setShown] = useState(value);
  // Counting while shown differs from the real value.
  const counting = Math.round(shown) !== Math.round(value);
  const fmt = (n) => (plain ? String(Math.round(n)) : Math.round(n).toLocaleString(locale));
  // Already on screen at mount: start from 0 before the first paint.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || reduced || typeof IntersectionObserver === "undefined") return;
    if (el.getBoundingClientRect().top < window.innerHeight + AHEAD) setShown(0);
  }, [reduced]);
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
      { rootMargin: `0px 0px ${AHEAD}px 0px` },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      setShown(value);
    };
  }, [value, reduced, duration]);
  return (
    <span ref={ref} className={`usam-countup ${className}`}>
      {counting ? (
        <>
          <span className="usam-sr-only">{fmt(value)}</span>
          <span aria-hidden="true">{fmt(shown)}</span>
        </>
      ) : (
        fmt(value)
      )}
    </span>
  );
}
