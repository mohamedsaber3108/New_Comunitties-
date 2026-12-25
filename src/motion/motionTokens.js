// JS mirror of src/styles/motion-tokens.css. Keep both files in sync.
export const motionTokens = {
  duration: {
    hover: 0.16,
    page: 0.25,
    pageAdmin: 0.15,
    dialog: 0.2,
    sidebar: 0.25,
    stagger: 0.04,
    chartDraw: 0.6,
    countUp: 1.4,
    countUpPrice: 0.6,
  },
  ease: {
    standard: [0.22, 1, 0.36, 1],
    drawer: [0.32, 0.72, 0, 1],
    // GSAP name for the pathways travel in.
    gsapOut: "power2.out",
  },
  distance: { rise: 8, slide: 16 },
  spring: {
    soft: { type: "spring", stiffness: 140, damping: 20, mass: 1 },
    snappy: { type: "spring", stiffness: 380, damping: 30, mass: 0.8 },
    bouncy: { type: "spring", stiffness: 520, damping: 17, mass: 0.7 },
    gentle: { type: "spring", stiffness: 90, damping: 18, mass: 1 },
  },
  staggerCap: 12,
  // Act 3 cards and other tilt surfaces.
  tilt: { max: 6, lift: 6 },
  magnetic: { strength: 10 },
  // Parallax: max shift in px (Full tier only).
  parallax: { max: 24 },
  // CountUp resets to 0 this many px before the number reaches the screen.
  countUpAhead: 160,
  // Landing WebGL layer: pixel ratio range and the wait after first paint.
  webgl: { dpr: [1, 1.5], delayMs: 1200 },
  // Cursor ring (mirrors --usam-cursor-*). Sizes in px, follow = lerp per frame.
  cursor: { size: 28, grow: 1.7, press: 0.82, follow: 0.22, dim: 0.35, fillAlpha: 0.14 },
  // Landing Act 2: pinned pathways scroll (mirrors --usam-scroll-*).
  scroll: { pinLength: "+=200%", scrub: 0.6, enterShare: 0.3 },
};
