import { useEffect } from "react";
import { readDeviceTier } from "../motion/useDeviceTier.js";

// Smooth wheel scrolling on the landing only. Lenis loads in its own chunk
// after first paint. Off for reduced motion, touch screens and low-end
// devices; it stops when the landing unmounts (so never in admin).
// Lenis moves the real window scroll, so GSAP ScrollTrigger keeps working.
export function useLenis() {
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const ok = window.matchMedia("(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)");
    if (!ok.matches || readDeviceTier() === "low") return undefined;
    let lenis = null;
    let frame = 0;
    let alive = true;
    const id = setTimeout(() => {
      Promise.all([import("lenis"), import("lenis/dist/lenis.css")]).then(([{ default: Lenis }]) => {
        if (!alive) return;
        lenis = new Lenis({ autoRaf: false, anchors: true });
        const loop = (t) => {
          lenis.raf(t);
          frame = requestAnimationFrame(loop);
        };
        frame = requestAnimationFrame(loop);
        document.documentElement.setAttribute("data-lenis", "on");
      }).catch(() => {
        /* Lenis failed to load: native scrolling stays */
      });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(id);
      cancelAnimationFrame(frame);
      lenis?.destroy();
      document.documentElement.removeAttribute("data-lenis");
    };
  }, []);
}
