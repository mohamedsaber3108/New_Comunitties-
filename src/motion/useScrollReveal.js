import { useEffect } from "react";

// Reveals marked children of `ref` once they scroll into view: fade plus a
// 16px rise, 40ms apart (capped at 12). Mark an element with data-reveal,
// or pass a CSS selector to mark existing markup with no wrapper elements,
// so grids keep their direct children.
//
// With `live`, content that arrives later (loaded lists, a route change
// inside a layout) is picked up too. `key` restarts the scan (a pathname).
//
// Content is only hidden after this hook runs (html.usam-reveal-ready), so
// without JS, or if it fails, everything stays visible. Items already on
// screen when first seen, or passed by a fast jump, show at once. Reduced
// motion makes the reveal instant (tokens are 0.01ms).
export function useScrollReveal(ref, selector = "", { live = false, key = "" } = {}) {
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined") return undefined;
    document.documentElement.classList.add("usam-reveal-ready");
    const seen = new WeakSet();
    const pending = new Set();
    const counts = new WeakMap();
    const show = (el) => {
      el.setAttribute("data-revealed", "");
      pending.delete(el);
      io.unobserve(el);
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) show(e.target);
      },
      { rootMargin: "0px 0px -40px 0px", threshold: 0.01 },
    );
    // Reads first, then writes, so one scan forces at most one layout. Only
    // new elements are touched, so a DOM change does not restyle old ones.
    const scan = (initial) => {
      const fresh = [];
      if (selector) for (const el of root.querySelectorAll(selector)) if (!seen.has(el)) fresh.push(el);
      for (const el of root.querySelectorAll("[data-reveal]:not([data-revealed])")) if (!seen.has(el) && !fresh.includes(el)) fresh.push(el);
      if (!fresh.length) return;
      const fold = window.innerHeight;
      const tops = initial ? fresh.map((el) => el.getBoundingClientRect().top) : null;
      fresh.forEach((el, i) => {
        seen.add(el);
        if (!el.hasAttribute("data-reveal")) el.setAttribute("data-reveal", "");
        // On the very first scan nothing above the fold is hidden; late
        // arrivals that are already on screen stagger in.
        if (initial && tops[i] < fold) {
          el.setAttribute("data-revealed", "");
          return;
        }
        const n = counts.get(el.parentElement) || 0;
        counts.set(el.parentElement, n + 1);
        el.style.setProperty("--reveal-i", String(Math.min(n, 12)));
        pending.add(el);
        io.observe(el);
      });
    };
    scan(true);
    let mo = null;
    let scanFrame = 0;
    if (live && typeof MutationObserver !== "undefined") {
      mo = new MutationObserver(() => {
        if (!scanFrame) scanFrame = requestAnimationFrame(() => {
          scanFrame = 0;
          scan(false);
        });
      });
      mo.observe(root, { childList: true, subtree: true });
    }
    // A fast jump (End key, an anchor) can skip past an item without it
    // ever intersecting. Show anything that is already above the fold.
    let frame = 0;
    const sweep = () => {
      frame = 0;
      for (const el of pending) if (el.getBoundingClientRect().top < window.innerHeight) show(el);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(sweep);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      io.disconnect();
      mo?.disconnect();
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scanFrame);
      // Nothing stays hidden once the hook is gone.
      pending.forEach((el) => el.setAttribute("data-revealed", ""));
    };
  }, [ref, selector, live, key]);
}
