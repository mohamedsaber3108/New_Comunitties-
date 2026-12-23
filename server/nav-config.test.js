// The single nav source (src/nav/navConfig.js): shape, limits and the
// landing shell that is built from it.
import test from "node:test";
import assert from "node:assert/strict";
import * as nav from "../src/nav/navConfig.js";
import { renderLandingShell } from "../scripts/landing-shell.mjs";

const all = [
  ...nav.GUEST_PRIMARY,
  ...nav.GUEST_MORE,
  ...nav.MEMBER_MENU,
  ...nav.SIDEBAR_MAIN,
  ...nav.SIDEBAR_ACCOUNT,
  ...nav.FOOTER_EXPLORE,
  ...nav.FOOTER_PLATFORM,
];

test("every link has a path, an Arabic and an English label", () => {
  for (const i of all) {
    assert.match(i.to, /^\/[a-z0-9\-/]*$/, i.to);
    assert.ok(i.ar && i.en, `labels for ${i.to}`);
  }
  for (const l of [nav.MORE_LABEL, nav.AUTH_LABELS.signin, nav.AUTH_LABELS.join, nav.SIGN_OUT_LABEL]) {
    assert.ok(l.ar && l.en);
  }
});

test("guest header has at most 5 top-level items, with More holding the rest", () => {
  assert.ok(nav.GUEST_PRIMARY.length + 1 <= 5);
  assert.deepEqual(
    nav.GUEST_PRIMARY.map((i) => i.en),
    ["Communities", "Explore", "How it works", "Pricing"],
  );
  assert.deepEqual(
    nav.GUEST_MORE.map((i) => i.en),
    ["Programs", "Rooms", "Partners", "Resources", "Help"],
  );
});

test("member menu has Profile, Settings, Plan & billing, Admin (staff only), and never Join", () => {
  assert.deepEqual(
    nav.MEMBER_MENU.map((i) => [i.en, !!i.staff]),
    [
      ["Profile", false],
      ["Settings", false],
      ["Plan & billing", false],
      ["Admin", true],
    ],
  );
  assert.ok(!all.some((i) => /join/i.test(i.en)));
});

test("orphan pages are linked from the footer", () => {
  const footer = nav.FOOTER_EXPLORE.map((i) => i.to);
  for (const to of ["/explore", "/partners", "/challenges", "/mentors", "/opportunities"]) {
    assert.ok(footer.includes(to), to);
  }
});

test("sidebar icons are named and the account group has no duplicate path", () => {
  for (const i of [...nav.SIDEBAR_MAIN, ...nav.SIDEBAR_ACCOUNT]) assert.ok(i.icon, i.to);
  const paths = [...nav.SIDEBAR_MAIN, ...nav.SIDEBAR_ACCOUNT].map((i) => i.to);
  assert.equal(new Set(paths).size, paths.length);
});

test("the landing shell header is built from the same config, in both languages", () => {
  const html = renderLandingShell();
  for (const lang of ["ar", "en"]) {
    for (const i of nav.GUEST_PRIMARY) assert.ok(html.includes(`<a href="${i.to}">${i[lang]}</a>`), `${lang} ${i.to}`);
    assert.ok(html.includes(`>${nav.AUTH_LABELS.signin[lang]}</a>`));
    assert.ok(html.includes(`>${nav.AUTH_LABELS.join[lang]}</a>`));
    assert.ok(html.includes(nav.MORE_LABEL[lang]));
  }
  assert.ok(!html.includes('<script'));
});
