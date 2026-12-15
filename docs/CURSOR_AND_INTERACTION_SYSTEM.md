# Cursor and interaction system

Files: `src/motion/CursorLayer.jsx`, `src/motion/cursor.css`, tokens in `src/styles/motion-tokens.css` (`--usam-cursor-*`) mirrored in `src/motion/motionTokens.js` (`motionTokens.cursor`). Mounted once in `src/main.jsx` inside `<AppProvider>`.

## What it is

A 28px ring that follows the mouse with a small lag. The native system cursor is never hidden. The ring is `position: fixed`, `pointer-events: none`, `user-select: none`, `aria-hidden="true"`, `z-index: 400` (above content, below dialogs at 500 and toasts at 600). It cannot block clicks or text selection.

## When it exists

The element is rendered only when all hold:

- `(hover: hover) and (pointer: fine)`
- `(prefers-reduced-motion: no-preference)`
- device tier is not `low` (`useDeviceTier`: 4 cores or fewer, or Save-Data, is low; `localStorage usam-motion-tier` can force it)

Otherwise nothing is rendered (no DOM node). A CSS media query also hides it if the conditions change. Touch pointers are ignored (`pointerType` must be `mouse`).

## Performance

One `requestAnimationFrame` loop, started on pointer movement and stopped when the ring reaches the pointer. It writes one `transform: translate3d`. State changes are class toggles. Press, grow, dim and fill animate only `transform` and `opacity`. Durations and easing come from `--usam-motion-duration-hover` and `--usam-motion-easing-standard`.

## States (event delegation on `pointerover`)

Checked in this order; the first match wins.

| Target | Class | Effect |
| --- | --- | --- |
| text input, textarea, contenteditable | `is-text` | ring hidden, native I-beam only |
| `[disabled]`, `[aria-disabled="true"]` | `is-disabled` | ring dimmed (`--usam-cursor-dim`) |
| `[data-cursor="view"]` | `is-view` | ring scales up, filled, shows `data-cursor-label` |
| links, buttons, `[role=button]`, `[role=tab]`, select, summary, checkbox, radio | `is-link` | ring grows (`--usam-cursor-grow`), teal fill at `--usam-cursor-fill-alpha` |
| anything else | none | base ring |

Also: `pointerdown` adds `is-press` (scale `--usam-cursor-press`), removed on `pointerup` or `pointercancel`. When the pointer leaves the window the ring fades out and reappears at the pointer on the next move.

## Marking cards

Add `data-cursor="view"` and `data-cursor-label="..."` (use the `L` helper: `L("افتح", "Open")`) to a link or card. Used on the landing hero cards (`HeroScene.jsx`) and pathway links (`PathwaysScroll.jsx`; that link covers its whole card).

## Tokens

| CSS | JS | Default |
| --- | --- | --- |
| `--usam-cursor-size` | `cursor.size` | 28px |
| `--usam-cursor-grow` | `cursor.grow` | 1.7 |
| `--usam-cursor-press` | `cursor.press` | 0.82 |
| `--usam-cursor-follow` | `cursor.follow` | 0.22 (lerp per frame; JS reads the JS mirror) |
| `--usam-cursor-dim` | `cursor.dim` | 0.35 |
| `--usam-cursor-fill-alpha` | `cursor.fillAlpha` | 14% |
| `--usam-cursor-z` | none | 400 |

## RTL and LTR

The ring is positioned with physical pixel coordinates and is symmetric, so direction does not matter. The label is centred.

## Focus visibility

`style.css` already styles `a`, `button`, `input`, `textarea`, `select` with `:focus-visible` (`--focus-ring`, `--focus-ring-width`). `cursor.css` adds the same ring for `[role="tab"]`, `.button` and `.icon-btn` on non-native elements.

## Fallbacks

Touch, reduced motion, low tier: no ring, native cursor only, everything else works unchanged.

## Tests

`e2e/cursor.spec.js`: ring exists and is `aria-hidden`, follows the mouse, grows over a link, hides over an input, text stays selectable, nav link click navigates, no ring under reduced motion or a 390px touch context.
