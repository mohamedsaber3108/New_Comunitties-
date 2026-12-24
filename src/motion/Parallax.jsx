/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useRef } from "react";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";

// Moves its content slowly against the scroll, a little less than the page.
// Full tier only: Lite and Reduced render a plain wrapper that never moves.
// Props: `speed` (0 to 1, share of the distance from the screen centre, default
// 0.12), `max` (px cap, default --usam-parallax-max), `axis` ("y" default, or
// "x" along the inline axis, mirrored in RTL), `as` (tag), `className`.
// Moves with the CSS `translate` property (compositor only, no layout), reads
// layout once per frame, listens passively, and stops while the tab is hidden
// or the element is off screen. Decorative content only.
export function Parallax({ children, speed = 0.12, max = motionTokens.parallax.max, axis = "y", as: Tag = "div", className = "", ...rest }) {
  const ref = useRef(null);
  const { full, dir } = useMotionPrefs();
  useEffect(() => {
    const el = ref.current;
    if (!full || !el) return undefined;
    let frame = 0;
    let visible = true;
    const apply = () => {
      frame = 0;
      if (!visible || document.hidden) return;
      const r = el.getBoundingClientRect();
      const off = r.top + r.height / 2 - window.innerHeight / 2;
      const v = Math.max(-max, Math.min(max, -off * speed));
      el.style.translate = axis === "x" ? `${(v * dir).toFixed(2)}px 0` : `0 ${v.toFixed(2)}px`;
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const io =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([e]) => {
            visible = e.isIntersecting;
            queue();
          });
    io?.observe(el);
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue, { passive: true });
    document.addEventListener("visibilitychange", queue);
    queue();
    return () => {
      io?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      document.removeEventListener("visibilitychange", queue);
      el.style.translate = "";
    };
  }, [full, max, speed, axis, dir]);
  return (
    <Tag ref={ref} className={`usam-parallax ${className}`} data-parallax={full ? "on" : "off"} {...rest}>
      {children}
    </Tag>
  );
}
