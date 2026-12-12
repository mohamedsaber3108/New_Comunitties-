/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { m, useMotionValue, useSpring } from "motion/react";
import { motionTokens } from "./motionTokens.js";
import { useMotionPrefs } from "./useMotionPrefs.js";
import { useMedia } from "./useDeviceTier.js";

// Pulls its child a little toward the pointer (max `strength` px), then
// springs back. Desktop only; off for reduced motion. The child keeps its
// own focus ring and click target.
export function Magnetic({ children, strength = motionTokens.magnetic.strength, className = "" }) {
  const { reduced } = useMotionPrefs();
  const fine = useMedia("(hover: hover) and (pointer: fine)");
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, motionTokens.spring.snappy);
  const sy = useSpring(y, motionTokens.spring.snappy);
  const on = fine && !reduced;
  return (
    <m.span
      className={`usam-magnetic ${className}`}
      style={on ? { x: sx, y: sy, display: "inline-block" } : { display: "inline-block" }}
      onPointerMove={(e) => {
        if (!on) return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set(((e.clientX - r.left) / r.width - 0.5) * 2 * strength);
        y.set(((e.clientY - r.top) / r.height - 0.5) * 2 * strength);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </m.span>
  );
}
