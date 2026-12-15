# Component library

Source: main `ba74431`. Two shared sets exist: UI state components in `src/ui.jsx` (COM-SHC-02 to 04) and motion primitives in `src/motion/`. Both use plain React, with no component package. Props are not type-checked (`react/prop-types` is off per file with a comment), so the signatures below are read from the code.

## 1. `src/ui.jsx` exports

| Export | Signature | What it does | Used in `src/main.jsx` |
|---|---|---|---|
| `useDialogFocus` (`ui.jsx:18`) | `(isOpen, boxRef, firstRef, setClosed)` | Focus goes to `firstRef` or the box. Tab and Shift+Tab stay inside. Esc calls `setClosed(null)`. Focus returns to the opener. Page behind is `inert` and does not scroll. | Only inside `Dialog`. |
| `Dialog` (`ui.jsx:84`) | `{ onClose, initialFocusRef, boxRef, role="dialog", children, ...rest }` | Renders `role` + `aria-modal="true"` + `tabIndex=-1` (`ui.jsx:90`). A sibling that must stay clickable carries `data-dialog-keep` (scrims, the toast region). | About 15 call sites (tour, checkout, admin dialogs). |
| `useStagger` (`ui.jsx:101`) | `(items, scope="")` returns `(id, index) => { className, style }` | Staggers the first 8 cards of the first non-empty load. Load more and filter changes never stagger. | `main.jsx:1267`, `2693`, `3226` |
| `Tabs` (`ui.jsx:117`) | `{ id, label, tabs=[[key,label]], value, onChange, className }` | ARIA tabs. Arrows move focus and mirror in RTL (`isRtl`, `ui.jsx:14`). Home and End jump. Only the open tab is in the Tab order. | Participation (`main.jsx:5321`), Admin (`main.jsx:9602`) |
| `TabPanel` (`ui.jsx:183`) | `{ id, value, children }` | Wraps the open panel. | Same two screens. |
| `useToast` (`ui.jsx:207`) | returns `{ show, dismiss, ... }`; throws without a provider | Max 3 toasts, 5 s each (`ui.jsx:204-205`). Success toasts draw a ring and tick (`SuccessMark`, decorative). | `AppState` (`main.jsx:322`) |
| `ToastProvider` (`ui.jsx:291`) | `{ lang="en", children }` | Mounts `.toast-region` with `data-dialog-keep` (`ui.jsx:316`). Sits above Dialog layers (z-index 600, `style.css`). | `AppProvider` (`main.jsx:318`) |
| `Loading` (`ui.jsx:327`) | `{ label }` | `role="status"`, visible label, three grey skeleton blocks. | `main.jsx:1132` |
| `Empty` (`ui.jsx:340`) | `{ icon=Layers, title, body, action }` | Title, one line, one action node, plus a looping Lottie orbit. Imported as `StateEmpty`. | About 40 matches for `Empty` in `main.jsx` |
| `ErrorState` (`ui.jsx:360`) | `{ title, body, retryLabel, onRetry, stale }` | Message plus a retry button. | `main.jsx:1155`, `1166` |

Rules: dialogs, tabs and toasts are used from here and not hand-built. A screen that needs a modal calls `Dialog`. Tests: `e2e/shared-ui.spec.js`, `e2e/shared-states.spec.js`.

## 2. Motion primitives (`src/motion/index.js:1-16`)

| Name | Props | Library | Used in |
|---|---|---|---|
| `motionTokens` | object, see `motionTokens.js:2` | none | everywhere in `src/motion`, `src/landing` |
| `useMotionPrefs` | none, returns `{ reduced, rtl, dir, rise, slide }` (`useMotionPrefs.js:7`) | none (matchMedia) | `Reveal`, `CountUp`, `PathwaysScroll.jsx:57` |
| `useDeviceTier` / `readDeviceTier` / `useMedia` | `useMedia(query)` | none | `PathwaysScroll.jsx:56-59`, `HeroScene.jsx:33`, `useLenis.js` |
| `useScrollReveal` | `(ref, selector="", { live=false, key="" })` (`useScrollReveal.js:15`) | none (IntersectionObserver, CSS) | `main.jsx:767` (landing), `main.jsx:10889` (app) |
| `useTiltGroup` | `(ref, selector)` (`useTiltGroup.js:8`) | none | `main.jsx:10890` (public pages only) |
| `Reveal` | `{ children, delay=0, as="div", ...rest }` | Motion `m` | `Stagger.jsx:13` |
| `Stagger` | `{ children, as="div", ...rest }` | Motion | wrapper of `Reveal`, delay capped at `staggerCap` 12 |
| `Tilt` | `{ children, max=6, lift=6, className, ...rest }` | Motion | `PathwaysScroll.jsx:206` (Act 3 cards) |
| `MotionProvider` | `{ children }` | Motion `LazyMotion`, features loaded by `import("./features.js")` (`MotionProvider.jsx:7`) | `PathwaysScroll.jsx:160` only |
| `PageTransition` | `{ children }` | Motion | Exported; not imported by `main.jsx` (page fade is the `usePageFade` CSS class, `main.jsx:10873`). |
| `CountUp` | `{ value, locale, plain=false, duration=1.4, className }` | none | `LandingStats.jsx:50`, `main.jsx:2283` |
| `Magnetic` | `{ children, className }` | CSS + pointer events | `main.jsx:1058` (call-to-action card button) |
| `Marquee` | `{ items, label, className, speed="slow" }` | CSS | `main.jsx:818`, `LandingStats.jsx:55` |
| `Burst` | `{ fire, kind="spark" }` | CSS | `main.jsx:1345` (confetti on join), `2381` (spark on a post reaction) |
| `MorphIcon` | `{ done, idle, doneIcon }` | CSS | `main.jsx:1344` (join button) |
| `LottieStage` | `{ name, loop=false, size=96, className }` (`LottieStage.jsx:15`) | `lottie-web/build/player/lottie_light`, lazy | `main.jsx:1817` (success), `10575`, `10601` (not found); inside `Empty` |

Not in `index.js` (import by path):

| Name | Props | Used in |
|---|---|---|
| `ProgressRing` (`ProgressRing.jsx:7`) | `{ value, max, size=40 }` | `main.jsx:2122` (first-run steps, 3 of 3) |
| `Countdown` (`Countdown.jsx:16`) | `{ to, labels, locale, title }`, updates once a minute | `main.jsx:3599` (event page) |

## 3. Landing components (`src/landing/`)

| File | Export | Notes |
|---|---|---|
| `HeroScene.jsx` | `HeroScene` | Act 1. Props: `L`, `logo`, `pathways`, `primary`, `secondary` (`HeroScene.jsx:9-12`). |
| `HeroGL.jsx` | default, lazy | three + R3F layer. Desktop only (`HeroScene.jsx:29-40`). |
| `PathwaysScroll.jsx` | default, lazy | Acts 2 and 3 (`main.jsx:101`). |
| `LandingStats.jsx` | `LANDING_REVEAL`, stats band | Count-up numbers and marquees. |
| `SplitWords.jsx` | `SplitWords({ text, start=0 })`, `countWords` | Words, never letters. |
| `useLenis.js` | `useLenis`, `scrollToY(y)` | Smooth scroll, desktop only. |
| `usePointerParallax.js` | hook | Pointer parallax, max 12 px (`--usam-hero-parallax-max`). |

## 4. Selectors that drive app-wide motion

`src/motion/appMotion.js:25-35`: `APP_REVEAL` (list children, `.page-hero > *`, `.section-head`, admin table rows) and `APP_TILT` (`directory-grid`, `resource-grid`, `perks-grid`, `explore-grid`, `persona-grid`). A new grid joins the effect by adding its class to these lists. Admin pages get reveals but never tilt (`main.jsx:10890`).

## 5. Adding a component

1. State UI (modal, tabs, toast, empty, error): extend `src/ui.jsx`; add a case to `e2e/shared-ui.spec.js` or `shared-states.spec.js`.
2. Motion: build it in `src/motion/`, read timings from `motionTokens`, export from `index.js`, keep Motion/GSAP out of the main chunk (see `docs/ANIMATION_AND_MOTION_ARCHITECTURE.md`).
3. Decorative layers are `aria-hidden`; hover effects also run on focus.
