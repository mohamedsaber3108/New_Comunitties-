# Landing Lighthouse, before and after the motion PRs

Measured on 2026-12-12 on this server. Lighthouse 12, mobile form factor (simulated slow 4G and 4x CPU), performance and accessibility only, 3 runs each. The app server ran behind a local gzip proxy at level 5, the same as `deploy/nginx.conf`, so transfer sizes match live. Local numbers are noisy; compare the ranges, not one run.

| Build | Performance | LCP | CLS | TBT | FCP | Accessibility |
|---|---|---|---|---|---|---|
| main `b06c726` (before) | 90 / 82 / 78 | 3.2 / 4.0 / 4.4 s | 0.016 / 0 / 0 | 100 / 0 / 150 ms | 2.3 / 3.1 / 3.0 s | 100 |
| PR 2 hero only (#69) | 80 / 78 / 78 | 4.3 / 4.5 / 4.4 s | 0 / 0.004 / 0 | 0 ms | 3.1 / 3.2 / 3.1 s | 100 |
| whole stack before PR 7 fixes | 71 / 71 / 73 | 4.7 / 4.8 / 4.7 s | 0.003 | 240 / 210 / 190 ms | 3.6 / 3.5 / 3.4 s | 96 |
| whole stack, PR 7 (after) | 79 / 73 / 79 | 4.4 / 5.0 / 4.4 s | 0.003 / 0 / 0.003 | 50 / 140 / 50 ms | 3.1 / 3.3 / 3.2 s | 100 |

## What PR 7 fixed

| Problem | Fix | Effect |
|---|---|---|
| `aria-label` on a plain span (CountUp) | hidden text copy while counting | accessibility 96 -> 100 |
| reveal scan restyled old items on every DOM change | touch new items only; read, then write | less style and layout work |
| whole landing rendered before first paint | below-the-hero renders one frame later | TBT 200 -> 50 ms |
| Motion code in the main chunk (Magnetic, MorphIcon, provider) | CSS versions; Motion only in the lazy pathways chunk | main JS 135.48 -> 116.71 KB gzip |

## Bundle (gzip)

| Chunk | main `b06c726` | after | When |
|---|---|---|---|
| main index | 109.57 KB | 116.71 KB (+7.1) | always |
| react | 83.32 KB | 83.36 KB | always |
| PathwaysScroll + Motion | - | 19.13 KB | landing |
| GSAP + ScrollTrigger | - | 45.96 KB | landing, desktop pin |
| Lenis | - | 6.32 KB | landing, desktop |
| lottie_light | - | 48.47 KB | when a Lottie shows |
| HeroGL (three + R3F) | - | 250.89 KB | landing, desktop, after first paint |

## Targets

The targets were Performance 85 or more, LCP under 2.5 s and CLS under 0.05 on mobile.

- CLS: met (0.003 or less).
- Performance and LCP: not met, and main misses them too (82 median, LCP 4.0 s).

About 90% of LCP is render delay. Nothing paints until about 200 KB gzip of app script has downloaded and run, because the app renders only in the browser. Motion is not the limit: turning every loop off gained about 0.3 s. Reaching LCP under 2.5 s needs one of these:

1. Prerender the landing to HTML at build time, so text paints before the script runs.
2. Split `src/main.jsx` (13k lines) by route, so the landing loads only its own code.

Both are their own PR.
