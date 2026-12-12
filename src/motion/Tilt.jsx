/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useState } from "react";
import { m, useMotionValue, useSpring } from "motion/react";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";
import { useMedia } from "./useDeviceTier.js";

// Lifts and tilts its child toward the pointer (max `max` degrees) with a
// spring. Keyboard focus inside gives the same lift, so hover-only effects
// also run on focus. Off for reduced motion; no tilt on touch screens.
// Passes `active` (hovered or focused) to a render-prop child.
export function Tilt({ children, max = motionTokens.tilt.max, lift = motionTokens.tilt.lift, className = "", ...rest }) {
  const { reduced } = useMotionPrefs();
  const fine = useMedia("(hover: hover) and (pointer: fine)");
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const sx = useSpring(rx, motionTokens.spring.soft);
  const sy = useSpring(ry, motionTokens.spring.soft);
  const active = hover || focus;
  const onMove = (e) => {
    if (reduced || !fine) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    ry.set(x * 2 * max);
    rx.set(-y * 2 * max);
  };
  const reset = () => {
    rx.set(0);
    ry.set(0);
  };
  return (
    <m.div
      className={`usam-tilt ${className}`}
      style={reduced ? undefined : { rotateX: sx, rotateY: sy, transformPerspective: 900 }}
      animate={{ y: active && !reduced ? -lift : 0 }}
      transition={motionTokens.spring.snappy}
      onPointerEnter={() => setHover(true)}
      onPointerMove={onMove}
      onPointerLeave={() => {
        setHover(false);
        reset();
      }}
      onFocusCapture={() => setFocus(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
      }}
      {...rest}
    >
      {typeof children === "function" ? children(active) : children}
    </m.div>
  );
}
