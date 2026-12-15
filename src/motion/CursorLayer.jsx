// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useRef } from "react";
import { motionTokens } from "./motionTokens.js";
import { useDeviceTier, useMedia } from "./useDeviceTier.js";
import "./cursor.css";

// Desktop-only follower ring. The native cursor stays visible. One rAF loop
// writes one transform; states are class toggles set by event delegation.
const POINTER_QUERY = "(hover: hover) and (pointer: fine)";
const MOTION_QUERY = "(prefers-reduced-motion: no-preference)";
const TEXT_INPUT = 'textarea, [contenteditable=""], [contenteditable="true"], input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="image"])';
const INTERACTIVE = 'a[href], button, [role="button"], [role="tab"], [role="link"], summary, select, label[for], input[type="button"], input[type="submit"], input[type="reset"], input[type="checkbox"], input[type="radio"]';
const DISABLED = '[disabled], [aria-disabled="true"]';

// Pure: which state a hovered element asks for.
export function cursorStateFor(el) {
  if (!el || !el.closest) return { state: "default", label: "" };
  if (el.closest(TEXT_INPUT)) return { state: "text", label: "" };
  if (el.closest(DISABLED)) return { state: "disabled", label: "" };
  const view = el.closest('[data-cursor="view"]');
  if (view) return { state: "view", label: view.getAttribute("data-cursor-label") || "" };
  if (el.closest(INTERACTIVE)) return { state: "link", label: "" };
  return { state: "default", label: "" };
}

const STATES = ["link", "view", "text", "disabled"];

function CursorRing() {
  const ringRef = useRef(null);
  const labelRef = useRef(null);

  useEffect(() => {
    const ring = ringRef.current;
    const label = labelRef.current;
    if (!ring || !label) return undefined;
    const half = motionTokens.cursor.size / 2;
    const k = motionTokens.cursor.follow;
    let tx = 0;
    let ty = 0;
    let x = 0;
    let y = 0;
    let raf = 0;
    let seen = false;
    let current = "default";

    const frame = () => {
      raf = 0;
      x += (tx - x) * k;
      y += (ty - y) * k;
      ring.style.transform = `translate3d(${(x - half).toFixed(2)}px, ${(y - half).toFixed(2)}px, 0)`;
      if (Math.abs(tx - x) > 0.1 || Math.abs(ty - y) > 0.1) raf = requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const setState = (next, text) => {
      if (next !== current) {
        STATES.forEach((s) => ring.classList.toggle(`is-${s}`, s === next));
        current = next;
      }
      if (label.textContent !== text) label.textContent = text;
    };
    const onMove = (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      tx = e.clientX;
      ty = e.clientY;
      if (!seen) {
        seen = true;
        x = tx;
        y = ty;
        ring.classList.add("is-on");
      }
      kick();
    };
    const onOver = (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      const { state, label: text } = cursorStateFor(e.target);
      setState(state, text);
    };
    const onDown = (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      ring.classList.add("is-press");
    };
    const onUp = () => ring.classList.remove("is-press");
    const onLeave = (e) => {
      if (!e.relatedTarget) {
        ring.classList.remove("is-on", "is-press");
        seen = false;
      }
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerover", onOver, { passive: true });
    document.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("pointerup", onUp, { passive: true });
    document.addEventListener("pointercancel", onUp, { passive: true });
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      document.documentElement.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  return (
    <div ref={ringRef} className="cursor-ring" data-testid="cursor-ring" aria-hidden="true">
      <span className="cursor-ring-body">
        <span className="cursor-ring-fill" />
        <span ref={labelRef} className="cursor-ring-label" />
      </span>
    </div>
  );
}

export function CursorLayer() {
  const finePointer = useMedia(POINTER_QUERY);
  const motionOk = useMedia(MOTION_QUERY);
  const tier = useDeviceTier();
  if (!finePointer || !motionOk || tier === "low") return null;
  return <CursorRing />;
}
