# Animation and motion architecture

Source: main `ba74431`. Short rules and the primitive list are also in `docs/DESIGN_SYSTEM.md` (section Motion). This file maps those rules to code.

## 1. Rules (and where they are enforced)

| Rule | Enforced by |
|---|---|
| Animate only `transform`, `opacity`, `filter` | Header of `src/motion/motion.css:1-2`, `src/landing/hero-scene.css:3` (convention, no lint) |
| Durations and curves come from tokens, no numbers in components | `src/styles/motion-tokens.css` mirrored by `src/motion/motionTokens.js:1-2` ("Keep both files in sync") |
| Reduced motion: no pin, parallax, Lenis, marquee, particles, WebGL | See section 5 |
| Decorative layers `aria-hidden`; hover also on focus | `HeroScene.jsx`, `SplitWords.jsx:15` |
| Main chunk carries no animation library | Section 4; `docs/motion/LIGHTHOUSE.md` bundle table |

## 2. Tokens

CSS: `src/styles/motion-tokens.css:3-62`. JS mirror: `src/motion/motionTokens.js:2-37`.

| Group | CSS custom properties | JS key |
|---|---|---|
| Durations | `--usam-motion-duration-hover` 160ms, `-page-fade` 250ms, `-page-fade-admin` 150ms, `-dialog` 200ms, `-sidebar` 250ms, `-stagger` 40ms, `-chart-draw` 600ms, `-hero` 5000ms | `duration.hover/page/pageAdmin/dialog/sidebar/stagger/chartDraw` (seconds) |
| Easing | `--usam-motion-easing-standard` `cubic-bezier(0.22,1,0.36,1)`, `-drawer` `(0.32,0.72,0,1)`, `--usam-easing-spring` (`linear(...)`) | `ease.standard`, `ease.drawer`, `ease.gsapOut = "power2.out"` |
| Distance | `-rise` 8px, `-slide` 16px, `--usam-scroll-reveal-distance` 16px | `distance.rise/slide` |
| Springs | `--usam-spring-soft: 140 20 1`, `--usam-spring-snappy: 380 30 0.8` | `spring.soft`, `spring.snappy` |
| Scroll | `--usam-scroll-pin-length` 200vh, `--usam-tilt-max` 6deg, `--usam-count-up` 1400ms, `--usam-marquee-duration` 60s, `--usam-magnetic-strength` 10px | `scroll { pinLength "+=200%", scrub 0.6, enterShare 0.3 }`, `tilt { max 6, lift 6 }`, `magnetic.strength`, `duration.countUp` |
| Page life | `--usam-bell-duration` 900ms, `-shake` 420ms, `-glow-pulse` 3.6s, `-glow-drift` 14s, `-spin` 9s, `-bob` 2.4s, `-core-pulse` 5s, `--usam-burst-duration` 520ms | CSS only |
| Hero Act 1 | `--usam-hero-word-duration` 640ms, `-word-stagger` 55ms, `-copy-*` 420/70ms, `-thread-*` 380/820ms, `-card-*` 820/90ms, `-float` 7s, `-mesh` 26s, `-spark` 3.2s, `-parallax-max` 12px | CSS only |
| Other | `staggerCap` 12, `countUpAhead` 160px, `webgl { dpr [1,1.5], delayMs 1200 }` | `motionTokens` |

Changing a value means editing both files in the same commit. `e2e/motion.spec.js` and `e2e/motion-foundation.spec.js` check that tokens load.

## 3. Primitives

Full prop list: `docs/COMPONENT_LIBRARY.md` section 2. Summary by engine:

| Engine | Primitives | Chunk behaviour |
|---|---|---|
| Plain CSS + IntersectionObserver | `useScrollReveal`, `useTiltGroup`, `CountUp`, `Marquee`, `Magnetic`, `Burst`, `MorphIcon`, `Countdown`, `ProgressRing`, page fade | In the main chunk (small). Motion code was moved to CSS in PR 7 (`docs/motion/LIGHTHOUSE.md:19-20`). |
| Motion (`motion/react`) | `Reveal`, `Stagger`, `Tilt`, `PageTransition`, `MotionProvider` | `MotionProvider` is `LazyMotion` with `import("./features.js")` (`MotionProvider.jsx:7-9`). Used only in the lazy pathways chunk. |
| GSAP + ScrollTrigger | Act 2 pin | `import("gsap")`, `import("gsap/ScrollTrigger")` inside an effect (`PathwaysScroll.jsx:70-72`). Loaded only when `canPin`. |
| Lenis | Smooth wheel scroll | `import("lenis")` after a timeout (`useLenis.js:41-42`). |
| lottie-web | `LottieStage` | `import("lottie-web/build/player/lottie_light")` plus the JSON (`LottieStage.jsx:11-21`). Art files `src/motion/lottie/success.json`, `empty.json`. |
| three + `@react-three/fiber` | `HeroGL` | `lazy(() => import("./HeroGL.jsx"))` (`HeroScene.jsx:29`). |

App-wide effects run from `usePageFade` (`main.jsx:10873-10892`): adds `page-fade` (admin: `page-fade-admin`) and `page-rise` on route change, skips the fade when the static landing shell already painted (`BOOTED_HOME`, `main.jsx:10872`), then calls `useScrollReveal(ref, APP_REVEAL, { live: true, key: pathname })` and `useTiltGroup(ref, admin ? "" : APP_TILT)`. Selector lists: `src/motion/appMotion.js:25-35`. Per-page moments (bell, shake, glow, message bubbles) are in `src/motion/page-life.css`.

`useScrollReveal` hides items only after the hook is ready (`.usam-reveal-ready`, `motion.css:6-9`), so no-JS shows all content.

## 4. Lazy chunks and sizes

Gzip sizes from `docs/motion/LIGHTHOUSE.md:24-34` (measured 2026-12-12, after PR 7, before the landing shell in #76):

| Chunk | Gzip | Loads when |
|---|---|---|
| main index | 116.71 KB | always |
| react | 83.36 KB | always |
| PathwaysScroll + Motion | 19.13 KB | landing |
| GSAP + ScrollTrigger | 45.96 KB | landing, desktop pin only |
| Lenis | 6.32 KB | landing, desktop, fine pointer |
| lottie_light | 48.47 KB | when a Lottie is shown |
| HeroGL (three + R3F) | 250.89 KB | landing, desktop, after first paint |

Build splits: `vite.config.js:79-85` names two manual chunks, `icons` (lucide-react) and `react`. Other chunks come from dynamic `import()`. Current sizes were not re-measured for this document (`npm run build` not run): TODO.

## 5. Reduced-motion rules

| Layer | Behaviour | Where |
|---|---|---|
| Tokens | Durations drop to `0.01ms`, hero stagger and delays to `0ms`, parallax to `0px` | `motion-tokens.css:62-83` |
| Reveal | No offset, items fade only | `motion.css:15-19`; JS: `useMotionPrefs` returns `rise` and `slide` 0 (`useMotionPrefs.js:15-16`) |
| Endless loops | `animation: none` (the 0.01 ms token alone would flicker) | `motion.css:65`, `236`, `295`; `page-life.css:308`; `hero-scene.css:477`; `pathways.css:285`; `style.css:1093`, `1205`, `3335`, `3344` |
| Landing pin | Not created; static grid | `PathwaysScroll.jsx:61` |
| Lenis | Not started | `useLenis.js:wanted()` |
| WebGL | Not mounted; CSS mesh stays | `HeroScene.jsx:30-35` |
| Tilt, magnetic | Only inside `(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)` | `motion.css:173` |
| CountUp | Final number at once | `CountUp.jsx` comment |
| Toast success mark | Finished tick, no dots | `style.css:3335-3343` |

Device tier `low` (4 or fewer cores, Save-Data) gives the same static fallbacks as reduced motion for pin, Lenis and WebGL (`useDeviceTier.js:5-16`).

## 6. Landing acts

| Act | Component | Engine | Behaviour |
|---|---|---|---|
| 1. Hero, "One space, four pathways" | `src/landing/HeroScene.jsx` + `hero-scene.css` | CSS | Plays once, about 1.6 s, never blocks clicks (`HeroScene.jsx:11-15`). Words rise via `SplitWords`. CTAs only fade, so they are clickable at once (commit `35c12c2`). Pointer parallax max 12 px. |
| 1b. WebGL layer | `HeroGL.jsx` | three + R3F | After first paint plus `webgl.delayMs`, wrapped in an error boundary (`GLBoundary`, `HeroScene.jsx:41-52`). DPR 1 to 1.5. |
| 2. Pinned pathways | `PathwaysScroll.jsx` | GSAP ScrollTrigger | Pin length `+=200%`, scrub 0.6; the four cards fly in until `enterShare` 0.3, then one is active per quarter (`:104`). Horizontal travel is mirrored in RTL (`dir = rtl ? -1 : 1`, `:79`). |
| 3. Pathway cards | `PathwaysScroll.jsx:206` | Motion `Tilt` | Tilt and lift with springs; live numbers from `src/landing/pathwayStats.js`. |
| Stats band | `LandingStats.jsx` | CSS | `CountUp` numbers and two `Marquee` rows (pause on hover and focus). |
| Smooth scroll | `useLenis.js` | Lenis | App jumps go through `scrollToY` so Lenis does not pull the page back (commit `5cad415`). |

## 7. Rules for new motion

1. Add the token to both `motion-tokens.css` and `motionTokens.js`; add a reduced-motion value if it has a duration.
2. Prefer CSS. Import Motion, GSAP, Lenis, lottie or three only from a lazy chunk.
3. Add `animation: none` for every infinite loop under `prefers-reduced-motion: reduce`.
4. Mirror horizontal motion from `useMotionPrefs().dir` or `[dir="rtl"]`.
5. Wait for `document.getAnimations()` to finish in tests that check colour (`e2e/a11y.spec.js:52-59`).

## 8. Tiers and the shared primitives (round 5)

`<html data-motion-tier="full|lite|reduced">` is set once for the whole app (`TierMark` in `src/core.jsx`, using `useTierAttribute`). Rules: `src/motion/useDeviceTier.js`; unit test `server/motion-tier.test.js`.

| Tier | Who | What runs |
|---|---|---|
| Full | more than 4 cores, width 1024 px or more, no reduced motion, no Save-Data | everything: WebGL hero, pin, Lenis, `Parallax`, pointer pull and tilt |
| Lite | everyone else | CSS and Motion `transform` and `opacity` only. No WebGL, no pin, no parallax. Reveals, count-up, burst, morph, springs run. |
| Reduced | `prefers-reduced-motion` (or forced in tests) | nothing moves. Content is visible at once. `Burst` renders nothing, `Reveal` renders at rest, `CountUp` shows the final number, loops are `animation: none`. |

Hooks: `useMotionPrefs()` returns `{ reduced, tier, full, rtl, dir, rise, slide }`. Springs: `motionTokens.spring.soft | snappy | bouncy | gentle` (CSS twins `--usam-spring-*`, curves `--usam-easing-spring`, `--usam-easing-spring-bouncy`). `--usam-dir` is `1` (LTR) or `-1` (RTL): multiply horizontal distances by it. Site-wide CSS for round 5: `src/motion/site-motion.css`.

Primitives (all in `src/motion/`, exported from `index.js`). Arabic text splits by word only (`SplitWords`); no primitive splits by letter.

| Primitive | Engine | Props | Example |
|---|---|---|---|
| `Reveal` | Motion (lazy chunk) | `delay` (s), `as`, `axis` `"y"` or `"x"` (inline axis, mirrored in RTL) | `<Reveal axis="x">...</Reveal>` |
| `Stagger` | Motion | `as`; first 12 children delayed 40 ms each | `<Stagger as="ul"><li/>...</Stagger>` |
| `Tilt` | Motion | `max`, `lift`, render-prop child gets `active`; fine pointer only | `<Tilt>{(on) => <Card active={on} />}</Tilt>` |
| `Magnetic` | CSS vars | `className`; desktop, no-reduced only | `<Magnetic><a className="button">Join</a></Magnetic>` |
| `CountUp` | rAF | `value`, `locale`, `plain`, `duration`, `format(n)`, `tween` (count from the shown number on later changes) | `<CountUp value={1000} tween format={(n) => formatEgp(n, lang)} />` |
| `Burst` | CSS | `fire` (counter), `kind` `"spark"` or `"confetti"`; nothing in Reduced | `<Burst fire={n} kind="confetti" />` |
| `Parallax` | `translate` + scroll | `speed`, `max`, `axis`, `as`; Full only, stops when hidden or off screen | `<Parallax className="auth-art-content">...</Parallax>` |
| `MorphButton` | CSS | `done`, `label`, `doneLabel`, `idle`, `doneIcon`, `burst`, `pending` | `<MorphButton done={joined} label="Join" doneLabel="Leave" idle={<Plus/>} doneIcon={<Check/>} burst={n} onClick={toggle} />` |
| `PageTransition` | Motion | wraps route content; 250 ms site, 150 ms admin; no animation in Reduced or on the first path | inside `AnimatePresence` in a lazy chunk |
| `LottieStage` | lottie_light, lazy | `name` (`success`, `empty`), `loop`, `size` | `<LottieStage name="success" size={96} />` |

## 9. Page transitions: decision

- React Router `viewTransition`: tested on the header links. The app uses `BrowserRouter`, and with it `document.startViewTransition` was never called (0 calls in a Playwright probe), so the prop has no effect. It needs a data router (`createBrowserRouter` + `RouterProvider`), which means rewriting every route. Not adopted.
- Used instead: the CSS page fade on `<main>` (`usePageFade`, `.page-fade` 250 ms, `.page-fade-admin` 150 ms, 8 px rise after the first page). It works with the lazy route chunks and `Suspense` (the reserved-height fallback shows inside `<main>`), adds no library to the entry chunk and does not remount anything.
- Focus: on every route change (not the first load) `usePageFade` moves focus to `<main id="main" tabindex="-1">` with `preventScroll`, unless the new page already moved focus inside itself (the payment result heading does). This did not exist before round 5. `main:focus` has no outline (it is a container).
- Known, not changed: each `<Route>` wraps its own layout element, so the header and shell remount on a route change (measured in the e2e work: the shell element is replaced). Fixing it needs layout routes.

## 10. Every page and its moment

| Page | Moment | Primitive | Full | Lite | Reduced |
|---|---|---|---|---|---|
| `/` landing | hero words, threads, pinned pathways, tilt, stats count | `SplitWords`, GSAP, `Tilt`, `CountUp`, `Marquee` | all, WebGL and Lenis | no WebGL or pin, rest runs | static, content at once |
| `/communities`, `/explore`, directories | cards reveal in order, hover lift | `useScrollReveal`, `useTiltGroup` | yes | yes | none |
| `/communities/:slug` | Join button morphs to a check, confetti | `MorphButton` (+ `Burst`) | yes | yes | icon swaps, no burst |
| `/feed`, post cards | reaction heart pops, spark burst, like count springs | `Burst`, `.usam-pop`, `.usam-count-spring` | yes | yes | none |
| app shell | notification bell rings when unread rises, badge bounces | `.usam-bell`, `.usam-bounce` | yes | yes | none |
| `/messages` | new bubble springs in from its own side (mirrored in RTL) | `.message-bubble` + `--usam-dir` | yes | yes | none |
| `/pricing` | monthly/yearly toggle counts the prices; featured plan glow | `CountUp tween` | yes | yes | final price at once |
| `/pay/return` (success) | success Lottie, loaded only here | `LottieStage` | yes | yes | last frame, still |
| `/login`, `/signup`, reset | slow mesh behind the art panel, error shake, art text parallax | mesh CSS, `Parallax` | mesh + parallax | mesh | still |
| 404, 403 | digits bob over a Lottie orbit | `.not-found-code b`, `LottieStage` | yes | yes | still |
| `/events/:id` | date card flip, countdown digits roll | CSS | yes | yes | none |
| `/me/*`, profile | avatar glow ring, onboarding ring draws | CSS | yes | yes | none |
| `/admin/*` | 150 ms page fade, count-up on dashboard numbers, chart bars draw in, first 12 table rows stagger | `usePageFade`, `CountUp`, `usam-draw`, `useScrollReveal` | restrained | same | none |

Tests: `e2e/site-motion.spec.js` (each moment per tier, English and Arabic, RTL mirroring, route focus, axe on pricing, 404 and payment success), `e2e/motion*.spec.js`, `e2e/landing-tiers.spec.js`.
