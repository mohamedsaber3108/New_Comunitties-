# Localization and RTL

Source: main `ba74431`. Two languages: Arabic (`ar`, default, right to left) and English (`en`, left to right). There is no i18n library. Text lives in the code.

## 1. How text is chosen

| Mechanism | Where | Use |
|---|---|---|
| `labels` object | `src/main.jsx:245-312`; `labels.ar` at `:246`, `labels.en` at `:278` | Shared words (nav, buttons, `loading`, `retry`, `empty`, `error`, `profile`). Both languages must carry the same keys. |
| `useText()` | `src/main.jsx:312-315`; returns `[labels[lang], L]` | The standard entry. Used in about 32 components. |
| `L(ar, en)` | the second value from `useText()`, `(ar, en) => (lang === "ar" ? ar : en)` | Inline text for one-off strings. About 1,222 `L("` call sites in `main.jsx`. Arabic first, English second. |
| `tooManyText(L)` | `src/main.jsx:135-136` | One shared 429 message in both languages. |
| Landing hero copy | `src/landing/heroCopy.js:7-` (`HERO_COPY`, `{ ar, en }` pairs) | Plain data, read by React and by the build-time shell (`scripts/landing-shell.mjs`), so both always say the same. Must not import React. |
| Server content | `GET /api/v1/platform-config?locale=ar|en` (`server/index.js:3618`) | Published CMS entries per locale; locale outside `ar`/`en` falls back to `en` (`server/index.js:3625-3627`). |
| Hub content | `src/hub-content.js`, `src/perks-data.js`, `src/resources-data.js` | Objects with `ar`/`en` fields. |

New UI text: add both languages in the same change. A string with only one language shows English text inside the Arabic UI (the audit lists server codes that do this, `docs/WEBSITE_COMPLETE_AUTONOMOUS_AUDIT.md:37`).

## 2. `html lang` and `dir`

| Moment | Code |
|---|---|
| Static default | `index.html:1`: `<html lang="ar" dir="rtl">` |
| Before first paint | `public/boot.js:12-15`: reads `localStorage usam-lang` (default `ar`, only `ar`/`en` accepted), sets `d.lang` and `d.dir` |
| After the app starts | `src/main.jsx:374-378`: sets `lang`, `dir = lang === "ar" ? "rtl" : "ltr"`, saves `usam-lang` |
| Toggle | header button at `main.jsx:565-569` and app bar `main.jsx:1599` flip the language |

`e2e/a11y.spec.js:54,295-296` fails a page whose `<html lang/dir>` does not match the language under test.

## 3. Arabic typography rules

| Rule | Where |
|---|---|
| In Arabic, `letter-spacing: normal !important` on everything except `kbd`, including `::before`/`::after`. Arabic letters join; any spacing breaks the word. Latin brand words inside the Arabic UI lose tracking too. | `src/style.css:5771-5780` (rule T-15) |
| Arabic headings `line-height: 1.3` or more | `src/style.css:5782-5785` |
| Per-component copies of the rule where a heading sets negative spacing | `src/landing/pathways.css:35-38`, `src/landing/hero-scene.css:398`, `:419` |
| Font: Tajawal first | `src/style.css:2`, see `docs/BRAND_AND_VISUAL_GUIDELINES.md` |
| Search folds Arabic: drops tashkeel and tatweel, maps `أإآ` to `ا`, `ة` to `ه`, `ى` to `ي`, lower-cases | `src/normalizeAr.js:1-12`, used by the emoji picker and the admin palette |
| Dates and numbers use `ar-EG` or `en-GB`/`en-US` | `main.jsx:469`, `1158`, `2089`; `LandingStats.jsx:35` |

Known gap: `toLocaleDateString()` without a locale at `main.jsx:2223` and `2350` follows the browser, not the page language (READ).

## 4. Animation by word, never by letter

`src/landing/SplitWords.jsx:1-18`: `text.split(/\s+/)`, each word in a `.split-word` span with `--i` for the CSS stagger. Words are `aria-hidden`; the parent carries the full text in `aria-label`. Never split per character: it breaks Arabic joining (`docs/DESIGN_SYSTEM.md:19-20`).

## 5. Mirrored motion and layout

| Part | How it mirrors |
|---|---|
| Hook value | `useMotionPrefs()` returns `rtl` (read from `document.documentElement.dir`) and `dir` = -1 in RTL (`useMotionPrefs.js:9-14`) |
| Act 2 card travel | `dir = rtl ? -1 : 1` multiplies x and rotation (`PathwaysScroll.jsx:79`, `:86-100`) |
| Marquee | `[dir="rtl"] .usam-marquee-track` uses keyframes `usam-marquee-rtl` (`motion.css:40-45`) |
| Skeleton shimmer | `style.css:1083` |
| Drawer | slides in from the right (`style.css:2963-2968`) |
| Brand wash | `scaleX(-1)` in Arabic (`style.css:100-102`) |
| Message bubbles | `page-life.css:162-165` |
| Not-found orbit | `page-life.css:281` |
| Tabs | arrow keys swap in RTL (`ui.jsx:14`, `isRtl`) |
| Layout | use logical properties (`inset-inline-start`, `padding-inline`, `border-inline-start`; e.g. `style.css:3543`) so no RTL copy is needed |

## 6. Mixed-direction content

User text (names, posts, comments, bios) can be in either script. About 49 elements in `main.jsx` carry `dir="auto"` (for example `:2132`, `:2368`, `:3069`); about 32 carry `dir="ltr"` for codes and secrets (`:1862`, `:4542`, `:4587`). Reasons show as `<bdi dir="auto">` (`:478`, `:4745`). Audit item still open: some post inputs and bodies rely on page direction (`docs/WEBSITE_COMPLETE_AUTONOMOUS_AUDIT.md:79`, `docs/TOP_20_PLUS_ENHANCEMENT_OPPORTUNITIES.md` item 7).

## 7. Checklist for a change

1. Both languages written, Arabic first in `L(ar, en)`.
2. No `letter-spacing` rule needs an Arabic override; if you add one, `html[lang="ar"]` already resets it.
3. Test the page with `usam-lang` = `ar` and `en` (`e2e/a11y.spec.js` runs both, at 360 and 1280 px).
4. Horizontal motion is mirrored; icons that point (arrows) use a direction-aware icon or `L()`.
5. Screen-reader check in Arabic has not been done (`REMAINING.md` O19-13c).
