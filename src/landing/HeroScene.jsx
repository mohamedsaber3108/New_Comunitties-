/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motionTokens, readMotionTier } from "../motion/index.js";
import "./landing-tiers.css";
import { Link } from "react-router-dom";
import { SplitWords, countWords } from "./SplitWords.jsx";
import { usePointerParallax } from "./usePointerParallax.js";
import { ICON } from "../styles/icons.js";

// Landing hero, Act 1: "One space, four pathways".
// The hero is the intro: it plays once on load (about 1.6 s), never blocks
// clicks, and has nothing to skip. Motion is CSS (hero-scene.css) so it
// starts with first paint and needs no JS chunk. Reduced motion shows the
// final frame at once.
//
// Props: L(ar, en) for text, logo (the USAM logo element), pathways
// [{ slug, name, icon, color, tagline }], primary { to, label, icon },
// secondary { to, label, icon } (optional), tertiary { to, label } (a text link).

// Where each card and its thread end, in % of the visual box. The thread
// end sits on the card edge closest to the logo.
const SPOTS = [
  { card: "pos-a", end: [26, 26] },
  { card: "pos-b", end: [74, 20] },
  { card: "pos-c", end: [24, 79] },
  { card: "pos-d", end: [73, 81] },
];
// The WebGL layer (three + R3F) is its own chunk, fetched after first paint
// and only where it helps: a wide screen, a full device tier, no reduced
// motion and working WebGL. Anything else keeps the CSS mesh.
const HeroGL = lazy(() => import("./HeroGL.jsx"));
function canUseWebGL() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  if (!window.matchMedia("(prefers-reduced-motion: no-preference) and (min-width: 801px)").matches) return false;
  // Full tier only (cores, width, no reduced motion): see motion/useDeviceTier.js.
  if (readMotionTier() !== "full") return false;
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
class GLBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
function HeroGLGate({ onReady }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!canUseWebGL()) return undefined;
    const go = () => setOn(true);
    const id = window.requestIdleCallback
      ? window.requestIdleCallback(go, { timeout: motionTokens.webgl.delayMs * 2 })
      : setTimeout(go, motionTokens.webgl.delayMs);
    return () => (window.cancelIdleCallback && window.requestIdleCallback ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, []);
  if (!on) return null;
  return (
    <GLBoundary>
      <Suspense fallback={null}>
        <HeroGL onReady={onReady} />
      </Suspense>
    </GLBoundary>
  );
}

// A soft curve from the logo (50, 50) to the end point.
function threadPath([x, y]) {
  const cx = (50 + x) / 2 + (y < 50 ? -6 : 6);
  const cy = (50 + y) / 2 + (x < 50 ? 6 : -6);
  return `M50 50 Q${cx} ${cy} ${x} ${y}`;
}

// The landing shell (scripts/landing-shell.mjs) started the entrance at its
// first paint. When React takes over, move each one-off animation to where
// the shell's would be now, so nothing restarts or jumps. Then the shell
// is no longer needed.
function useContinueShellEntrance(ref) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains("boot-home") || !ref.current?.getAnimations) return;
    const paint = performance.getEntriesByType?.("paint").find((e) => e.name === "first-contentful-paint");
    const elapsed = Math.max(0, performance.now() - (paint ? paint.startTime : 0));
    for (const a of ref.current.getAnimations({ subtree: true })) {
      const t = a.effect?.getComputedTiming?.();
      if (t && Number.isFinite(t.endTime)) a.currentTime = Math.min(elapsed, t.endTime);
    }
    root.classList.remove("boot-home");
  }, [ref]);
}

export function HeroScene({ L, eyebrow, lines, body, foot, logo, pathways, primary, secondary, tertiary }) {
  const sectionRef = useRef(null);
  useContinueShellEntrance(sectionRef);
  const visualRef = useRef(null);
  usePointerParallax(visualRef);
  const [gl, setGl] = useState(false);
  const headline = lines.map((l) => l.text).join(" ");
  // Index of each line's first word, for the stagger.
  const starts = lines.map((_, n) => lines.slice(0, n).reduce((sum, l) => sum + countWords(l.text), 0));
  const copyStart = lines.reduce((sum, l) => sum + countWords(l.text), 0);
  return (
    <section ref={sectionRef} className={`hero hero-scene${gl ? " gl-on" : ""}`} style={{ "--hero-words": copyStart }}>
      <HeroGLGate onReady={() => setGl(true)} />
      <div className="hero-mesh" aria-hidden="true">
        <span className="mesh-blob mesh-a" />
        <span className="mesh-blob mesh-b" />
        <span className="mesh-blob mesh-c" />
        <span className="mesh-grain" />
      </div>
      <div className="hero-grid wrap">
        <div className="hero-copy">
          <span className="eyebrow hero-in" style={{ "--d": 0 }}>
            <span className="eyebrow-line" />
            {eyebrow}
          </span>
          <h1 aria-label={headline}>
            {lines.map((line, n) => {
              const words = <SplitWords text={line.text} start={starts[n]} />;
              return (
                <React.Fragment key={n}>
                  {line.em ? <em>{words}</em> : words}
                  {n < lines.length - 1 && <br />}
                </React.Fragment>
              );
            })}
          </h1>
          <p className="hero-in hero-after-words" style={{ "--d": 0 }}>
            {body}
          </p>
          <div className="hero-actions hero-in hero-after-words" style={{ "--d": 1 }}>
            <Link className="button button-accent" to={primary.to}>
              {primary.label}
              {primary.icon}
            </Link>
            {secondary && (
              <Link className="button button-outline" to={secondary.to}>
                {secondary.label}
                {secondary.icon}
              </Link>
            )}
            {tertiary && (
              <Link className="hero-link" to={tertiary.to}>
                {tertiary.label}
              </Link>
            )}
          </div>
          <div className="hero-foot hero-in hero-after-words" style={{ "--d": 2 }}>
            <span className="asterisk" aria-hidden="true">
              ✳
            </span>
            <span>{foot}</span>
          </div>
        </div>
        <div className="hero-stage" ref={visualRef}>
          <svg className="hero-threads" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            {SPOTS.map((s, i) => (
              <g key={s.card} style={{ "--t": i }}>
                <path className="thread-line" d={threadPath(s.end)} pathLength="1" />
                <path className="thread-spark" d={threadPath(s.end)} pathLength="1" />
              </g>
            ))}
          </svg>
          <div className="hero-core" aria-hidden="true">
            <span className="core-ring" />
            <span className="core-ring core-ring-2" />
            <div className="core-disc">
              {logo}
              <strong>COMMUNITIES</strong>
            </div>
          </div>
          <ul className="hero-cards" aria-label={L("المسارات الأربعة", "The four pathways")}>
            {pathways.map((p, i) => {
              const Icon = p.icon;
              return (
                <li key={p.slug} className={`hero-card-slot ${SPOTS[i].card}`} style={{ "--t": i, "--depth": 1 - i * 0.18 }}>
                  <Link className={`hero-card tone-${p.color}`} to={`/communities/${p.slug}`} data-cursor="view" data-cursor-label={L("افتح", "Open")}>
                    <span className="hero-card-icon" aria-hidden="true">
                      <Icon size={ICON.sm} />
                    </span>
                    <span className="hero-card-text">
                      <span className="hero-card-name">{p.name}</span>
                      <small>{p.tagline}</small>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
