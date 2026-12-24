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

The four community surfaces use pale gold, teal, grey and sage treatments. Fonts: Tajawal for Arabic, DM Sans and Manrope for English. Main grid width is 1380px. Semantic regions, keyboard focus and reduced-motion preference are implemented.

## Scale: type, icons, spacing, breakpoints

All values live in `src/styles/tokens.css`, which `src/main.jsx` imports before any other module, so every stylesheet can use them. New CSS must use them: `npm run lint` runs stylelint (`.stylelintrc.json`), which refuses a raw px value in `font-size`, `font`, `margin*`, `padding*` and `gap`. A px value inside a `var()` fallback is allowed. Legacy files that still hold raw values that match no token are listed in `.stylelintignore`; remove a file from that list once it is clean.

### Type

| Token | Value | Typical use |
|---|---|---|
| `--fs-12` | 12px (13px in Arabic) | smallest text: tags, meta, eyebrows, captions. **Minimum for any text.** |
| `--fs-14` | 14px | buttons, nav, secondary text |
| `--fs-16` | 16px | body text |
| `--fs-18` | 18px | lead paragraphs, small card titles |
| `--fs-20` | 20px | card titles |
| `--fs-24` | 24px | panel headings |
| `--fs-30` | 30px | page sub-headings |
| `--fs-38` | 38px | large numbers |
| `--fs-48` | 48px | largest fixed heading |
| `--fs-h2` | `clamp(30px, 3.4vw, 48px)` | the one section H2 (landing sections, pathways, CTA) |
| `--fs-display` | `clamp(40px, 4.4vw, 64px)` | hero H1 (landing and page heroes), landing stat numbers |

- Never go below `--fs-12`. In Arabic (`:root:lang(ar)`) `--fs-12` is 13px, so the Arabic minimum is 13px automatically.
- Line height: `--lh-body` 1.6 for paragraphs, `--lh-heading` 1.3 for Arabic headings (h1-h4).
- Arabic: headings, `.eyebrow` and `.feature-no` get `letter-spacing: 0` and `text-transform: none` (tokens.css), on top of the site-wide `letter-spacing: normal` rule for Arabic. Never track or split Arabic letters.

```css
.card-title { font-size: var(--fs-20); }
.card-meta { font: 700 var(--fs-12) "DM Sans", sans-serif; }
.section-head h2 { font-size: var(--fs-h2); }
.hero h1 { font-size: var(--fs-display); }
```

### Spacing

`--space-1` … `--space-8` = 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 px. Use only these for margin, padding, gap and inset.

```css
.panel { padding: var(--space-5); display: grid; gap: var(--space-3); }
.panel + .panel { margin-top: var(--space-6); }
```

### Icons

`--icon-16`, `--icon-20`, `--icon-24`, `--icon-32`, `--icon-48`. Lucide icons take the size prop from `ICON` in `src/styles/icons.js` (`xs` 16, `sm` 20, `md` 24, `lg` 32, `xl` 48). The stroke width is 1.75 everywhere, set once in tokens.css (`svg.lucide { stroke-width: var(--icon-stroke) }`); do not pass `strokeWidth` per icon.

```jsx
import { ICON } from "./styles/icons.js";
<ArrowUpLeft size={ICON.xs} />   // inline with text
<Users size={ICON.md} />         // list and card icons
<MessageCircle size={ICON.xl} /> // feature illustration
```

### Breakpoints

Only four widths: **560px** (phone), **800px** (tablet, one-column layouts), **1150px** (small laptop; the header collapses below it) and **1440px** (wide desktop). CSS variables cannot be used inside `@media`, so write the number. Existing queries at other widths that are 40px or more away from these were left as they are (see the list below); move them only with a screenshot check.

Left as they are: 480px (broadcasts.css, style.css), 600px, 620px, 640px (billing.css, ops.css), 680px, 700px, 720px, 760px (users.css), 850px, 900px, 1000px, 1100px. Changed: 1180px → 1150px (style.css). `nav.css` uses 1149.98px, which is the 1150px breakpoint written as an exclusive max-width.

### Decorations

Decorations stay quiet: `.cta-decor` is 200px (140px on phones), down from 380px; `.feature-symbol` is 128px, down from 194px.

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
