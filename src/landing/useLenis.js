import { useEffect } from "react";
import { readMotionTier } from "../motion/useDeviceTier.js";

// Smooth wheel scrolling on the landing only. Lenis loads in its own chunk
// after first paint. Off for reduced motion, touch screens and low-end
// devices; it stops when the landing unmounts (so never in admin).
// Lenis moves the real window scroll, so GSAP ScrollTrigger keeps working.
//
// Lenis keeps its own scroll target, so a plain window.scrollTo while it
// runs can be pulled back. App code that jumps uses scrollToY() below,
// and Lenis re-measures when the page height changes (a lazy section or
// a pin spacer arriving). localStorage usam-lenis = off turns it off
// (tests that need exact scroll positions use it).

let active = null;

// Jumps to `y` at once, through Lenis when it runs.
export function scrollToY(y) {
  if (active) active.scrollTo(y, { immediate: true, force: true });
  else window.scrollTo(0, y);
}

function wanted() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  try {
    if (localStorage.getItem("usam-lenis") === "off") return false;
  } catch {
    /* storage blocked: decide by the device */
  }
  const ok = window.matchMedia("(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)");
  return ok.matches && readMotionTier() === "full";
}

export function useLenis() {
  useEffect(() => {
    if (!wanted()) return undefined;
    let lenis = null;
    let frame = 0;
    let alive = true;
    let ro = null;
    const id = setTimeout(() => {
      Promise.all([import("lenis"), import("lenis/dist/lenis.css")])
        .then(([{ default: Lenis }]) => {
          if (!alive) return;
          lenis = new Lenis({ autoRaf: false, anchors: true });
          active = lenis;
          const loop = (t) => {
            lenis.raf(t);
            frame = requestAnimationFrame(loop);
          };
          frame = requestAnimationFrame(loop);
          if (typeof ResizeObserver !== "undefined") {
            ro = new ResizeObserver(() => lenis.resize());
            ro.observe(document.body);
          }
          document.documentElement.setAttribute("data-lenis", "on");
        })
        .catch(() => {
          /* Lenis failed to load: native scrolling stays */
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(id);
      cancelAnimationFrame(frame);
      ro?.disconnect();
      if (active === lenis) active = null;
      lenis?.destroy();
      document.documentElement.removeAttribute("data-lenis");
    };
  }, []);
}
