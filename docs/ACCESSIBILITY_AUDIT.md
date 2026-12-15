# Accessibility audit

Source: main `ba74431`. This file states what the tests check and what is known open. It does not claim WCAG conformance: no screen-reader pass has been done (`docs/WEBSITE_COMPLETE_AUTONOMOUS_AUDIT.md:76`). Nothing here was re-run for this document; "not re-run" applies to every result quoted.

## 1. Automated checks

### `e2e/a11y.spec.js` (axe-core, runs inside the page so the CSP stays on)

| Test group | What it scans | Line |
|---|---|---|
| `accessibility baseline` | 3 groups, both languages, widths 360 and 1280 | `:281-` |
| group `public` | `/`, `/pricing`, `/help`, `/login`, `/signup`, `/privacy` | `:19` |
| group `member` | `/home`, `/feed`, `/events`, `/checkout/plus?cycle=monthly`, `/settings`, `/messages`, `/search`, `/members?...`, `/participation` | `:21-24` |
| group `admin` | `/admin`, `/admin?tab=hubcontent`, `/admin?tab=audit` | `:27` |
| `open first-run tour, ar/en` | the open tour dialog at 360 and 1280 | `:105-139` |
| `emoji picker accessibility` | picker open, light and dark | `:144` |
| `admin palette accessibility` | Cmd+K palette, light and dark | `:181` |
| `shared states accessibility` | Toast, Loading, Empty, ErrorState | `:221` |

A page fails when any of these is true:

1. Any axe violation with impact `critical`.
2. Any violation whose id is in `MUST_PASS` (`:30`): `color-contrast`, `label-content-name-mismatch`, `landmark-one-main`, `region`, `heading-order`, `landmark-unique`.
3. Sideways scroll at 360 px: `scrollWidth - clientWidth > 0` (`:68`); the test names the deepest overflowing elements (`:70-85`).
4. `<html lang/dir>` does not match the language under test (`:295-296`).

Every finding of every impact is written to `$E2E_DIR/a11y-<group>-<lang>.json`. Other `serious` or `moderate` rules are recorded but do not fail the run.

Before measuring, the spec waits for the static landing shell to go (`.boot-shell` count 0, `:42`), for skeletons to go (`:43`), and for every finite animation to finish (`:47-53`), so a fade in progress does not give a false contrast result. Fix a flaky contrast result by fixing that wait, not the colour token.

### `e2e/contrast.spec.js`

`axe` with `runOnly: ["color-contrast"]` at 320 px width. Four tests: dark and light theme, each in `ar` and `en` (`:46-47`). Public pages `/`, `/pricing`, `/communities`, `/events`, `/login`; member pages `/home`, `/feed`, `/settings`, `/participation` (`:13-14`). With `E2E_DIR` set, a full-page screenshot per page is saved for an eye check. `sessionStorage usam-intro-seen` is preset (`:54`).

### Lint

`eslint-plugin-jsx-a11y` recommended rules run on `src/**` (`eslint.config.js:26`). Five rules are downgraded to `warn` and counted in the cap of 228 warnings (`package.json:25`): `label-has-associated-control`, `no-autofocus`, `click-events-have-key-events`, `no-static-element-interactions` (`eslint.config.js:48-52`), plus react-hooks rules.

### Other specs with an a11y angle

| Spec | Checks |
|---|---|
| `shared-ui.spec.js` | Dialog focus trap, Esc, focus return; Tabs arrow, Home, End |
| `emoji.spec.js` | Picker by mouse and keyboard only |
| `motion-foundation.spec.js` | Landing works with `reducedMotion: "reduce"` and `"no-preference"`, in `ar` and `en`, no console errors |
| `brand.spec.js:90-96` | `prefers-reduced-transparency` rule exists |
| `fonts.spec.js` | No outside font request |

## 2. Focus rules (from the code)

| Rule | Where |
|---|---|
| Visible focus: 3 px solid accent outline, 3 px offset on links, buttons and form fields | `src/style.css:120-129`, token `--focus-ring-width` |
| Skip link "Skip to content" / "انتقل إلى المحتوى", first on public and app layouts | `main.jsx:534-543`, `:1571-1572`; CSS `style.css:160-170` |
| Dialog: focus in, trap Tab and Shift+Tab, Esc closes, focus returns to the opener, page behind is `inert` | `src/ui.jsx:10-17, 24-60, 84-96` |
| Tabs: only the open tab is in the Tab order; arrows mirror in RTL | `ui.jsx:112-116`, `:14` |
| Toast region is `aria-live` (`assertive` for errors, `polite` otherwise) | `ui.jsx:258` |
| `Loading` is `role="status"`; `ErrorState` is `role="alert"` | `ui.jsx:329`, `:372` |
| Menu button has `aria-expanded` and a bilingual `aria-label` | `main.jsx:589-593` |
| Pinned landing section: focusing a card before the cards arrive scrolls to where they are in place | `PathwaysScroll.jsx:86-91` |
| Hover effects also run on keyboard focus; marquee pauses on focus | `docs/DESIGN_SYSTEM.md:15, 50` |

## 3. Reduced motion

Details in `docs/ANIMATION_AND_MOTION_ARCHITECTURE.md` section 5. For accessibility: no pin, parallax, Lenis, marquee, particles or WebGL; every endless loop is `animation: none`; content shows at once. CountUp keeps a real number for assistive tech (hidden copy while counting) after the Lighthouse accessibility score dropped from 100 to 96 on an `aria-label` over a plain span (`docs/motion/LIGHTHOUSE.md:15-17`). Nothing flashes more than 3 times a second (rule, not tested).

## 4. Measured scores (not re-run)

Lighthouse accessibility on the landing, mobile: 100, 100 (PR 2), 96 (stack before PR 7 fixes), 100 (after) (`docs/motion/LIGHTHOUSE.md:7-10`). Measured 2026-12-12 on the build server. Lighthouse covers only the landing.

## 5. Known gaps

Taken from `docs/WEBSITE_COMPLETE_AUTONOMOUS_AUDIT.md:71-79` and re-read against the code:

| Gap | Evidence | Priority |
|---|---|---|
| No screen-reader pass (NVDA, VoiceOver) in Arabic or English, while `/accessibility` page claims support | audit `:76`, `REMAINING.md` O19-13c | P2 |
| Avatars and uploaded images use `alt=""`; upload has no description field | `main.jsx:2841`, `4188`, `:2715-2745` | P2 |
| Mixed Arabic and English posts rely on page direction in places (see `dir="auto"` counts in `docs/LOCALIZATION_AND_RTL.md`) | audit `:79` | P2 |
| `window.confirm` is not announced consistently | `main.jsx:2358` | P3 |
| No `document.title` change per route: screen readers hear the same title on every page (WCAG 2.4.2) | audit section 7; `index.html:1` | P1 |
| No React error boundary: a render error blanks the app | audit section 4 | P2 |
| Server error codes shown as English snake_case in the Arabic UI | audit section 3 | P1 |
| Minimum touch target size is not tested | none found | TODO |
| Only `critical` and six named rules fail CI; other axe impacts are recorded, not gated | `a11y.spec.js:132` | policy choice |
| No eye check at 320, 360, 390 px | audit section 5 | P2 |

## 6. Checklist for a UI change

1. Run `npm run lint`; no new warning beyond 228.
2. Run `npx playwright test e2e/a11y.spec.js e2e/contrast.spec.js` (needs `npm run build:ec2` first).
3. Check keyboard only: Tab order, visible focus, Esc on dialogs.
4. Check `prefers-reduced-motion: reduce` and the Arabic page.
5. Give every image an `alt` (empty only when decorative) and every decorative layer `aria-hidden`.
