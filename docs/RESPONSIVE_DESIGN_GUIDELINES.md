# Responsive design guidelines

Source: main `ba74431`. Numbers marked OBSERVED were measured in a browser; this document measured none. Everything else is read from code (READ) or marked INFERRED.

## 1. Breakpoints

All breakpoints are `max-width` queries in `src/style.css` (desktop first). Minimum page width is 320 px (`body { min-width: 320px }`, `src/style.css:88`).

| Breakpoint | Main block | What changes |
|---|---|---|
| 1150 px | `style.css:2855` | Header nav gap 20 px; hero h1 66 px; persona and explore grids go to 2 columns; sidebar 220 px; dashboard and feed aside 245 px. |
| 800 px | `style.css:2885` | `.wrap` becomes `min(100% - 36px, 1380px)`; header 72 px; desktop nav, theme button and header CTA hide; `.mobile-menu` and `.mobile-nav` show; hero, philosophy, integration, detail and feature grids go to one column; sidebar becomes a fixed drawer; dashboard and feed go to one column; app main padding `28px 20px 90px` (room for the bottom nav). |
| 560 px | `style.css:3043` | `.wrap` becomes `100% - 32px`; hero h1 `clamp(50px, 11.5vw, 66px)`; hero actions stack; section head h2 37 px; persona grids to one column. |

Smaller or unlike breakpoints used by single features: 480 px (`style.css:2484`, hub-content form), 850/1000/700 (`4150-4167`), 900/620 (`4297-4312`), 1100/720 (`4613-4621`), 1180/900/680 (`5141-5162`). New work uses 1150, 800 and 560 only.

Landing files repeat the same three: `src/landing/hero-scene.css:424,429,440`; Act 2 and 3 use 800 px (`src/landing/pathways.css:276`).

Container: grid width 1380 px (`docs/DESIGN_SYSTEM.md:19`).

## 2. Mobile navigation

| Part | Where | Behaviour |
|---|---|---|
| Public menu button | `main.jsx:589-596` | `.icon-btn.mobile-menu`, `aria-expanded`, `aria-label` "Menu" / "القائمة". Toggles `.mobile-nav` (`main.jsx:601`), a link list: communities, feed, events, programs, rooms, pricing, perks, resources, help, then sign-up or dashboard. |
| App drawer | `.sidebar` at 800 px, `style.css:2955-2970` | Off-screen with `translateX`. In RTL it slides from the right (`[dir="rtl"] .sidebar`, `style.css:2963-2968`). Uses the drawer easing and 250 ms sidebar token. |
| Drawer scrim | `.drawer-scrim`, `style.css:2972` | `z-index: 60`, `aria-hidden`; data-dialog-keep not needed. |
| App menu button | `main.jsx:1581` | Same `.mobile-menu` class. |
| Bottom nav | `.bottom-nav`, `style.css:3002-3013`, markup `main.jsx:1633` | Phone-only tab bar; `.app-main` bottom padding 90 px leaves room for it. |
| Toasts | `.toast-region` | `inset-inline-end: 25px`, `max-width: calc(100vw - 50px)`. |

## 3. Landing pin and its fallback

Act 2 pins the pathways grid while the visitor scrolls (`src/landing/PathwaysScroll.jsx`).

| Rule | Value | Line |
|---|---|---|
| Pin media query | `(min-width: 801px) and (min-height: 700px)` | `PathwaysScroll.jsx:33` |
| Pin allowed only when | not reduced motion, device tier `full`, query matches | `PathwaysScroll.jsx:60-61` |
| Otherwise | `mode` stays `"static"`: the four cards show as a plain grid, no pin, no GSAP download | `PathwaysScroll.jsx:62`, effect returns at `:67` |
| Leaving the query (resize, zoom, reduced motion turns on) | `gsap.matchMedia()` undoes the pin and restores the static grid | `PathwaysScroll.jsx:73-76, 144` |
| Pin offset | height of `.site-header`, set as `--pin-offset` | `PathwaysScroll.jsx:80-82` |
| Page height changes (fonts, lazy sections) | ResizeObserver re-measures at most once a frame | `PathwaysScroll.jsx:129-130` (commit `4ab70ab`) |
| Keyboard focus before cards arrive | jumps scroll to `enterShare` (0.3) so the focused card is visible | `PathwaysScroll.jsx:86-91` |

Why the height condition: the pinned grid must fit one screen, also at browser zoom (comment at `PathwaysScroll.jsx:54`).

WebGL hero layer: only at `(min-width: 801px)` with no reduced motion, tier `full` and working WebGL (`HeroScene.jsx:30-42`). Everything else keeps the CSS mesh. Lenis smooth scroll: only `(hover: hover) and (pointer: fine)`, no reduced motion, tier `full` (`useLenis.js:wanted`).

Device tier is `low` on 4 or fewer cores or Save-Data (`src/motion/useDeviceTier.js:5-16`). Tests force a tier with `localStorage usam-motion-tier` = `low` or `full`.

## 4. Touch rules

| Rule | Where |
|---|---|
| Tilt and magnetic effects only with `(hover: hover) and (pointer: fine)` and no reduced motion | `src/motion/motion.css:173` |
| Keyboard shortcut hints (`kbd`) hide on coarse pointers | `style.css:2263-2267` |
| No hover-only information: hover effects also run on focus | `docs/DESIGN_SYSTEM.md:15` |
| Marquees pause on hover and on focus | `docs/DESIGN_SYSTEM.md:50` |
| Header icon buttons use `.icon-btn`; minimum touch target size is NOT enforced by a test | TODO, not measured |

## 5. Checks that exist

| Check | Where |
|---|---|
| No sideways scroll at 360 px on public, member and admin pages, in Arabic and English | `e2e/a11y.spec.js` (`overflow`, `wide`) |
| Text contrast at 320 px, light and dark, Arabic and English | `e2e/contrast.spec.js:46-47` |
| Landing pin falls back to the grid on narrow screens | `e2e/pathways-scroll.spec.js` |

Known gap (audit section 5): no screenshot pass at 320, 360 and 390 px has been done by eye (`docs/WEBSITE_COMPLETE_AUTONOMOUS_AUDIT.md:55`).

## 6. Rules for new work

1. Use 1150, 800 and 560 px. Write `max-width` blocks next to the component.
2. Use logical properties (`inset-inline-start`, `padding-inline`) so RTL needs no copy of the rule.
3. Grid columns that hold scrolling children use `minmax(0, 1fr)` (`style.css:2978-2982`).
4. A pinned or fixed effect needs a static fallback and a reduced-motion rule.
5. Test at 360 px with `e2e/a11y.spec.js` before opening a PR.
