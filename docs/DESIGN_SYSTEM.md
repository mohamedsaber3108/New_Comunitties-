# Design system

The supplied USAM reference was visually inspected on 26 October 2026. Its actual public appearance uses an off-white background, deep green text and buttons, a teal emphasis, and restrained gold details. This implementation uses the official public USAM wordmark downloaded from `https://usamif.com/brand/usam-wordmark.png`, plus a separate Communities label. It has no access to prior Hub approved screenshots; this is a new interpretation of the supplied brand, not a claim that it preserves an unseen existing screen.

| Token | Light | Dark | Purpose |
|---|---|---|---|
| `--bg` | `#f7f8f6` | `#081c1b` | page |
| `--surface` | `#ffffff` | `#12302c` | cards |
| `--ink` | `#092522` | `#e9f5ef` | text |
| `--accent` | `#16736d` | `#68c3b4` | emphasis and actions |
| `--line` | `#d9e1dc` | `#31524b` | borders |
| `--dark` | `#082f2c` | `#e9f5ef` | dark brand surface |
| gold detail | `#d9ad47` | `#d9ad47` | selective highlight |

The four community surfaces use pale gold, teal, grey and sage treatments. Fonts: Tajawal for Arabic, DM Sans and Manrope for English. Main grid width is 1380px; responsive breakpoints are 1150px, 800px and 560px. Semantic regions, keyboard focus and reduced-motion preference are implemented. Visual screenshots and contrast audits of this local build remain unverified because the available cloud browser could not connect to the local server.

## Motion

Motion is a shared system. Pages use the primitives below and never hand-roll their own effect.

### Rules

- Animate only `transform`, `opacity` and `filter`.
- Every duration and curve comes from `src/styles/motion-tokens.css`, mirrored in `src/motion/motionTokens.js`. No numbers in components.
- Reduced motion: no pinning, parallax, Lenis, marquee, particles or WebGL. Content appears at once and the page stays usable. Every endless loop is set to `animation: none` (the global rule only shortens durations, and a 0.01 ms loop would flicker).
- RTL: horizontal motion is mirrored from `dir`. Arabic text animates by word, never by letter, with `letter-spacing: normal` and heading `line-height` of 1.3 or more.
- Decorative layers are `aria-hidden`. Hover effects also run on keyboard focus. Nothing flashes more than 3 times a second.
- The main chunk carries no animation library. Motion, GSAP, Lenis, Lottie and three.js load in lazy chunks where they are used.

### Tokens

| Token | Value | Use |
|---|---|---|
| `--usam-motion-duration-hover` | 160ms | hover, focus |
| `--usam-motion-duration-page-fade` | 250ms | page change, reveals |
| `--usam-motion-duration-page-fade-admin` | 150ms | admin |
| `--usam-motion-duration-dialog` | 200ms | dialogs, toasts |
| `--usam-motion-duration-stagger` | 40ms | list stagger (max 12 items) |
| `--usam-motion-duration-chart-draw` | 600ms | charts, rings |
| `--usam-easing-spring` | `linear(...)` | CSS spring with a small overshoot |
| `motionTokens.spring.soft` / `.snappy` | 140/20/1, 380/30/0.8 | Motion springs (stiffness, damping, mass) |
| `--usam-hero-*` | see file | landing hero, Act 1 (about 1.6 s) |
| `--usam-scroll-pin-length` | 200vh | landing Act 2 |
| `--usam-tilt-max` | 6deg | card tilt |
| `--usam-magnetic-strength` | 10px | magnetic CTA |
| `--usam-marquee-duration` | 60s | marquees |

### Primitives (`src/motion/`)

| Primitive | Job |
|---|---|
| `useScrollReveal(ref, selector, { live })` | fade + 16px rise as items scroll in; marks existing markup by selector |
| `useTiltGroup(ref, selector)` | tilt-on-hover for every matching card, one listener |
| `Tilt` | Motion tilt + lift with springs (landing Act 3) |
| `CountUp` | counts to a number once, real number off screen |
| `Marquee` | slow loop, pauses on hover and focus |
| `Magnetic` | pulls a button toward the pointer (desktop) |
| `Burst` | spark or confetti particles |
| `MorphIcon` | spring swap between two icons |
| `ProgressRing` | ring that draws to a share |
| `Countdown` | time left to an event, once a minute |
| `LottieStage` | our own Lottie art (lottie_light, no eval) |
| `useDeviceTier` | `low` on 4 or fewer cores or Save-Data |

App-wide reveals and tilt run from `usePageFade` in `src/main.jsx`, with selectors in `src/motion/appMotion.js`. Per-page moments live in `src/motion/page-life.css`.

### Landing

| Part | File | Library |
|---|---|---|
| Act 1 hero | `src/landing/HeroScene.jsx` | CSS |
| WebGL layer | `src/landing/HeroGL.jsx` | three + R3F, lazy, desktop only |
| Acts 2 and 3 | `src/landing/PathwaysScroll.jsx` | GSAP ScrollTrigger + Motion, lazy |
| Smooth scroll | `src/landing/useLenis.js` | Lenis, lazy, desktop only |

Lighthouse numbers: `docs/motion/LIGHTHOUSE.md`.
