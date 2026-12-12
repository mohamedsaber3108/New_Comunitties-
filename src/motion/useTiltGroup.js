import { useEffect } from "react";

// Tilt-on-hover for every card matching `selector` inside `ref`, with one
// delegated listener (no wrapper per card). Sets --tilt-x / --tilt-y
// (-1 to 1) on the card under the pointer; CSS turns them into a small 3D
// tilt and a lift (motion.css, .usam-tilt-card). Keyboard focus gets the
// lift through :focus-within. Desktop pointers only; off for reduced motion.
export function useTiltGroup(ref, selector) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !selector || !window.matchMedia) return undefined;
    const ok = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    if (!ok.matches) return undefined;
    let current = null;
    let frame = 0;
    let last = null;
    const clear = (el) => {
      if (!el) return;
      el.style.removeProperty("--tilt-x");
      el.style.removeProperty("--tilt-y");
      el.classList.remove("is-tilting");
    };
    const apply = () => {
      frame = 0;
      if (!current || !last) return;
      const r = current.getBoundingClientRect();
      current.style.setProperty("--tilt-x", (((last.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      current.style.setProperty("--tilt-y", (((last.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    };
    const onMove = (e) => {
      const card = e.target.closest?.(selector);
      if (card !== current) {
        clear(current);
        current = card && root.contains(card) ? card : null;
        current?.classList.add("usam-tilt-card", "is-tilting");
      }
      last = e;
      if (current && !frame) frame = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      clear(current);
      current = null;
    };
    root.addEventListener("pointermove", onMove, { passive: true });
    root.addEventListener("pointerleave", onLeave);
    return () => {
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(frame);
      clear(current);
    };
  }, [ref, selector]);
}
