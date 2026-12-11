import { useEffect } from "react";

// Reveals marked children of `ref` once they scroll into view: fade plus a
// 16px rise, 40ms apart (capped at 12). Mark an element with data-reveal;
// siblings in one group stagger by their order. Or pass a CSS selector to
// mark existing markup, with no wrapper elements, so grids keep their
// direct children.
//
// Content is only hidden after this hook runs (html.usam-reveal-ready), so
// without JS, or if it fails, everything stays visible. Reduced motion
// makes the reveal instant (tokens are 0.01ms).
export function useScrollReveal(ref, selector = "") {
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined") return undefined;
    document.documentElement.classList.add("usam-reveal-ready");
    if (selector) root.querySelectorAll(selector).forEach((el) => el.setAttribute("data-reveal", ""));
    const items = Array.from(root.querySelectorAll("[data-reveal]"));
    // Stagger index within each parent.
    const counts = new Map();
    for (const el of items) {
      const n = counts.get(el.parentElement) || 0;
      counts.set(el.parentElement, n + 1);
      el.style.setProperty("--reveal-i", String(Math.min(n, 12)));
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.setAttribute("data-revealed", "");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -40px 0px", threshold: 0.01 },
    );
    items.forEach((el) => io.observe(el));
    // A fast jump (End key, an anchor) can skip past an item without it
    // ever intersecting. Show anything that is already above the fold.
    let frame = 0;
    const sweep = () => {
      frame = 0;
      for (const el of items) {
        if (el.hasAttribute("data-revealed")) continue;
        if (el.getBoundingClientRect().top < window.innerHeight) {
          el.setAttribute("data-revealed", "");
          io.unobserve(el);
        }
      }
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(sweep);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [ref, selector]);
}
