# Brand and visual guidelines

Source: code on main `ba74431`. Companion to `docs/DESIGN_SYSTEM.md` (which has the token table and the first interpretation notes). Every row cites `file:line`.

## 1. Logo files

| File | Use | Notes |
|---|---|---|
| `public/brand/usam-logo.png`, `usam-logo-320.png` | Main logo and its 320 px copy | Official USAM PNG with a white background. The file is never edited (`src/style.css:3557-3559`). |
| `public/brand/usam-navigation-logo.png`, `usam-navigation-logo-240.png` | Header and sidebar logo | Smaller copies made for the landing shell (commit `17cb6fc`). |
| `public/usam-wordmark.png` | Wordmark | Downloaded from the public USAM site (`docs/DESIGN_SYSTEM.md:3`). |

Do not recolour, crop, stretch, outline or add shadows to these files. Do not add a copy of another project's logo (use `outputs/_shared/kit`, owner placed).

## 2. Logo blend rules (`src/style.css:3534-3571`)

The PNG has a white background, so the page hides it with a blend mode instead of editing the file.

| Surface | Rule | Line |
|---|---|---|
| Light theme | `.usam-logo { mix-blend-mode: multiply }` hides the white | 3560-3562 |
| Dark theme (`:root[data-theme="dark"] .brand-logo`) | `filter: invert(1); mix-blend-mode: screen` shows white letters, hides the black background | 3563-3568 |
| Footer (`.footer .brand-logo`) and `.visual-logo.on-dark` | same invert + screen, because the footer is always dark | 3563-3568 |
| Sidebar (`.sidebar .brand-logo`) | 66 x 39 px | 3569-3572 |
| Header `.brand-logo` | 76 x 45 px, `object-fit: contain` | 3534-3539 |
| `.visual-logo` | 108 x 60 px | 3552-3556 |

`e2e/logo.spec.js` checks the logo on every page; `e2e/brand.spec.js` checks tokens and brand surfaces.

## 3. Colour

Defined on `:root` in `src/style.css:1-77`. Dark values come from `:root[data-theme="dark"]` (`src/style.css:61-77`).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#f7f8f6` | `#081c1b` | page canvas, set on `html` |
| `--surface` | `#ffffff` | `#12302c` | cards |
| `--ink` | `#092522` | `#e9f5ef` | body text |
| `--muted` | `#455d57` | `#b8cbc2` | secondary text |
| `--line` | `#d9e1dc` | `#31524b` | borders |
| `--soft` | `#ebf2ed` | `#1b3e38` | soft fills |
| `--accent` / `--accent-dark` | `#16736d` / `#0e5752` | `#68c3b4` / `#3da395` | actions, emphasis |
| `--dark` | `#082f2c` | `#e9f5ef` | dark brand surface |
| `--brand-gold` | `#d9ad47` | same | selective highlight, both themes |
| `--brand-deep` | `#082f2c` | same | fixed deep green |
| `--success-on-deep` | `#7fe0b4` | same | success text on deep green |

Other fixed tokens: spacing `--space-1..8` (4 to 64 px), radii `--radius-xs..2xl` (4 to 32 px), shadows `--shadow`, `--shadow-sm`, `--shadow-lg`, focus ring `--focus-ring` (3 px, accent) (`src/style.css:21-47`).

Brand wash: `--page-wash` is a gold and a teal radial gradient at 8% and 6% (`src/style.css:48-51`), painted on a fixed `body::before` layer (`src/style.css:92-99`) and mirrored in Arabic with `scaleX(-1)` (`src/style.css:100-102`). Header glass is 93% of `--header` so nav text keeps 4.5:1 over dark bands (`src/style.css:53`).

Rule: new CSS uses these tokens. No new raw hex values for text or surfaces. Any tint over `--bg` stays at 8% or less so contrast does not change (`src/style.css:46-47`).

## 4. Fonts

Self-hosted, SIL OFL, no outside request (`src/styles/fonts.css:1-3`, `e2e/fonts.spec.js`).

| Language | Stack | Line |
|---|---|---|
| Arabic (default) | `"Tajawal", "DM Sans", sans-serif` | `src/style.css:2` |
| English | `"DM Sans", "Manrope", sans-serif` on `:root[lang="en"]` | `src/style.css:58-60` |
| Brand type label | `"Manrope"` | `src/style.css:3540` |

Files live in `src/assets/fonts/` (woff2, `font-display: swap`). The build preloads Tajawal 400 and 800 so the first paint uses them (`vite.config.js:28-31`). CSP allows `font-src 'self'` only (`server/index.js:224`).

## 5. What must not change

| Do not | Why |
|---|---|
| Edit the logo PNGs or drop the blend rules | The white background returns on dark surfaces. |
| Add Google Fonts or any outside font URL | CSP blocks it and `e2e/fonts.spec.js` fails. |
| Change `--bg`, `--ink`, `--accent` values without running `e2e/contrast.spec.js` and `e2e/a11y.spec.js` | `color-contrast` is a MUST_PASS axe rule. |
| Add letter-spacing to Arabic text | See `docs/LOCALIZATION_AND_RTL.md`. |
| Use gold as text colour on light surfaces | `#d9ad47` on `#f7f8f6` is far below 4.5:1 (INFERRED, not measured). Gold is a detail colour. |
| Change the four community treatments (pale gold, teal, grey, sage; `docs/DESIGN_SYSTEM.md:19`) | Part of the identity. |
| Remove `prefers-reduced-transparency` handling (`src/style.css:287`) | Checked by `e2e/brand.spec.js:90-96`. |

## 6. Theme and boot

Theme is saved in `localStorage` key `usam-theme`; with none saved it follows `prefers-color-scheme`. `public/boot.js:16-19` sets `data-theme` before first paint and `src/main.jsx:331-334, 379-382` keeps it in sync.
