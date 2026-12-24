## What and why

Matrix row(s): <!-- e.g. COM-FE-01 -->

<!-- One or two lines: the problem and the change. Keep the PR small. -->

## Definition of Done

Tick each line, or write "n/a" with a reason.

- [ ] One matrix row (or one small slice of it), named above
- [ ] Tests that fail without the change: server (`node --test`) or e2e (Playwright)
- [ ] `npm test`, `npm run lint` (warnings at or under the cap set in `package.json`, 0 errors) and `npm run build` pass; output pasted below before merge
- [ ] `npm run docs:api` matches when a route is added or changed
- [ ] Real data only: no fake, sample or static numbers on screen
- [ ] No secrets in code, logs or the PR; new settings go in `.env.example` with no value
- [ ] Payments stay behind `PAYMENTS_ENABLED` (off by default)
- [ ] Admin or staff action: role checked on the server and written to the audit log
- [ ] Migration: has a down step, and is listed in `.usam-ops/plan/DEPLOY_BATCH.md` (ops plan, kept outside git) with the run order
- [ ] No runtime or framework version change (node, vite, react, sequelize); if one is needed, say so here
- [ ] Reviewed by someone who did not write it

## Component adoption checklist (UI changes)

- [ ] Arabic and English text through `useText()` / `L(ar, en)`; Arabic stays the default; checked in RTL and LTR
- [ ] Light and dark theme checked
- [ ] Colours, spacing, radius and shadow from the CSS tokens in `src/style.css` (`--space-*`, `--radius-*`, `--shadow-*`, brand colours); no new hard-coded values
- [ ] Loading, empty and error states shown (`Loadable`, `Empty`), never a blank screen or zeros
- [ ] Keyboard: every control reachable, visible focus ring, Esc closes dialogs
- [ ] Screen reader: labels on inputs and icon buttons; status messages use `role="status"` or `role="alert"`
- [ ] Text contrast 4.5:1 (3:1 for large text and controls); `e2e/a11y.spec.js` passes
- [ ] Motion uses the motion tokens and turns off under `prefers-reduced-motion`
- [ ] No horizontal scroll at 360 px wide

## Local CI

<!-- Paste the test, lint and build output for the exact head sha, and the e2e result when the UI changed. -->
