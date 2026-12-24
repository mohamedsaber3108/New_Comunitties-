/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { m } from "motion/react";
import { MotionProvider, Tilt, motionTokens, useMedia, useMotionPrefs, useMotionTier } from "../motion/index.js";
import "./pathways.css";
import { scrollToY } from "./useLenis.js";
import { ICON } from "../styles/icons.js";

// Landing Acts 2 and 3. Loaded lazily (own chunk with GSAP).
//
// Act 2 (wide screens, full tier, no reduced motion): the section pins for
// about 200vh. The four cards travel in from where the hero cards float
// and settle into a 2x2 grid; then each card takes its turn as the active
// one and shows its value, with live numbers when the API has them.
// Progress dots show the active card.
// Act 3: once the pin releases (and always on the static fallback) the
// cards lift and tilt on hover or focus and reveal their CTA.
// Fallback (reduced motion, low-end device, narrow screen): a static grid
// with everything shown. All content is in the DOM in every mode, so it
// reads without animation and every link stays in the tab order.

// Where each card starts, as a share of the viewport, before it travels
// into the grid (roughly the hero card spots, above the section).
const FROM = [
  { x: -0.18, y: -0.55, r: -8 },
  { x: 0.2, y: -0.62, r: 7 },
  { x: -0.22, y: -0.28, r: 6 },
  { x: 0.24, y: -0.3, r: -6 },
];

// Where the pin runs. Below this size the static grid shows instead.
const PIN_QUERY = "(min-width: 801px) and (min-height: 700px)";

function useLiveStats(pathways, loadStats) {
  const [stats, setStats] = useState({});
  useEffect(() => {
    let alive = true;
    Promise.all(pathways.map((p) => loadStats(p.slug).catch(() => null))).then((rows) => {
      if (!alive) return;
      const next = {};
      rows.forEach((row, i) => {
        if (row) next[pathways[i].slug] = row;
      });
      setStats(next);
    });
    return () => {
      alive = false;
    };
  }, [pathways, loadStats]);
  return stats;
}

export default function PathwaysScroll({ L, title, body, pathways, loadStats }) {
  const rootRef = useRef(null);
  const pinRef = useRef(null);
  const { reduced, rtl } = useMotionPrefs();
  const tier = useMotionTier();
  // The pinned grid must fit one screen: wide and tall enough (also at zoom).
  const wide = useMedia(PIN_QUERY);
  const canPin = !reduced && tier === "full" && wide;
  const [mode, setMode] = useState("static");
  const [active, setActive] = useState(-1);
  const stats = useLiveStats(pathways, loadStats);

  useEffect(() => {
    if (!canPin) return undefined;
    let alive = true;
    let mm = null;
    Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(([{ gsap }, { ScrollTrigger }]) => {
      if (!alive || !rootRef.current) return;
      gsap.registerPlugin(ScrollTrigger);
      mm = gsap.matchMedia();
      // matchMedia undoes everything when reduced motion turns on or the
      // screen gets narrow, and restores the static grid.
      mm.add(`(prefers-reduced-motion: no-preference) and ${PIN_QUERY}`, () => {
        const slots = gsap.utils.toArray(".pathway-slot", rootRef.current);
        const { pinLength, scrub, enterShare } = motionTokens.scroll;
        const dir = rtl ? -1 : 1;
        // Pin below the sticky site header.
        const offset = document.querySelector(".site-header")?.offsetHeight || 0;
        rootRef.current.style.setProperty("--pin-offset", `${offset}px`);
        setMode("pinned");
        // Keyboard: focusing a card before the cards have arrived jumps to
        // the point where the grid is in place, so the focused card shows.
        const onFocusIn = () => {
          const st = tl.scrollTrigger;
          if (st && st.progress < enterShare) scrollToY(st.start + (st.end - st.start) * enterShare);
        };
        const host = rootRef.current;
        host.addEventListener("focusin", onFocusIn);
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: rootRef.current,
            pin: pinRef.current,
            start: `top top+=${offset}`,
            end: pinLength,
            scrub,
            onUpdate(self) {
              const p = self.progress;
              // Until the cards have arrived they take no clicks, so a card
              // on its way in never covers the hero buttons.
              rootRef.current?.toggleAttribute("data-entered", p >= enterShare);
              const next = p < enterShare ? -1 : Math.min(3, Math.floor(((p - enterShare) / (1 - enterShare)) * 4));
              setActive(next);
            },
            onLeave: () => setActive(-1),
            onLeaveBack: () => setActive(-1),
          },
        });
        tl.from(slots, {
          x: (i) => FROM[i].x * window.innerWidth * dir,
          y: (i) => FROM[i].y * window.innerHeight,
          rotate: (i) => FROM[i].r * dir,
          scale: 0.6,
          opacity: 0,
          // The last card lands exactly at enterShare, so the turns that
          // follow start with the grid in place.
          duration: enterShare - motionTokens.duration.stagger * (slots.length - 1),
          ease: motionTokens.ease.gsapOut,
          stagger: motionTokens.duration.stagger,
        });
        tl.to({}, { duration: 1 - enterShare });
        // The pin's scroll points are measured once. When the page grows or
        // shrinks above or around it (fonts, lazy sections, images), measure
        // again, at most once a frame.
        let refreshFrame = 0;
        const ro =
          typeof ResizeObserver !== "undefined"
            ? new ResizeObserver(() => {
                if (!refreshFrame)
                  refreshFrame = requestAnimationFrame(() => {
                    refreshFrame = 0;
                    ScrollTrigger.refresh();
                  });
              })
            : null;
        ro?.observe(document.body);
        return () => {
          ro?.disconnect();
          cancelAnimationFrame(refreshFrame);
          host.removeEventListener("focusin", onFocusIn);
          host.removeAttribute("data-entered");
          setMode("static");
          setActive(-1);
        };
      });
    }).catch(() => {
      /* GSAP failed to load: the static grid stays */
    });
    return () => {
      alive = false;
      mm?.revert();
    };
  }, [canPin, rtl]);

  const pinned = mode === "pinned";
  // Motion (for the Act 3 tilt and CTA) lives only in this lazy chunk.
  return (
    <MotionProvider>
    <section
      id="communities"
      ref={rootRef}
      className={`pathways${pinned ? " is-pinned" : " is-static"}`}
      data-mode={mode}
      data-active={active}
      aria-labelledby="pathways-title"
    >
      <div ref={pinRef} className="pathways-pin">
        <div className="pathways-inner wrap">
          <header className="pathways-head">
            <h2 id="pathways-title">{title}</h2>
            <p>{body}</p>
          </header>
          <ul className="pathways-grid">
            {pathways.map((p, i) => (
              <li key={p.slug} className="pathway-slot">
                <PathwayCard
                  L={L}
                  p={p}
                  stats={stats[p.slug]}
                  state={!pinned || active < 0 ? "idle" : active === i ? "active" : "dim"}
                />
              </li>
            ))}
          </ul>
          {pinned && (
            <ol className="pathway-dots" aria-hidden="true">
              {pathways.map((p, i) => (
                <li key={p.slug} className={active === i ? "on" : ""} />
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
    </MotionProvider>
  );
}

function PathwayCard({ L, p, stats, state }) {
  const { reduced } = useMotionPrefs();
  const Icon = p.icon;
  const members = stats?.membersCount;
  const latest = stats?.latestTitle;
  return (
    <Tilt className={`pathway-card tone-${p.color} state-${state}`}>
      {(lifted) => (
        <>
          <div className="pathway-top">
            <span className="pathway-icon" aria-hidden="true">
              <Icon size={ICON.md} />
            </span>
            <span className="pathway-num" aria-hidden="true">
              {p.num}
            </span>
          </div>
          <h3>
            <Link to={`/communities/${p.slug}`} className="pathway-link" data-cursor="view" data-cursor-label={L("افتح", "Open")}>
              {p.name}
            </Link>
          </h3>
          <p className="pathway-audience">{p.audience}</p>
          <p className="pathway-desc">{p.desc}</p>
          <dl className="pathway-stats">
            <div>
              <dt>{L("الأعضاء", "Members")}</dt>
              <dd>{members > 0 ? members.toLocaleString(L("ar-EG", "en-US")) : L("كن من أوائل الأعضاء", "Be among the first")}</dd>
            </div>
            <div>
              <dt>{L("آخر منشور", "Latest post")}</dt>
              <dd className="pathway-latest">{latest || L("لا منشورات بعد. ابدأ أنت.", "No posts yet. Start the first.")}</dd>
            </div>
          </dl>
          {/* Decorative: the heading link is the real link and covers the card. */}
          <m.span
            className="pathway-cta"
            aria-hidden="true"
            initial={false}
            animate={reduced || lifted || state === "active" ? { opacity: 1, y: 0 } : { opacity: 0, y: motionTokens.distance.rise }}
            transition={motionTokens.spring.snappy}
          >
            {p.cta}
          </m.span>
        </>
      )}
    </Tilt>
  );
}
