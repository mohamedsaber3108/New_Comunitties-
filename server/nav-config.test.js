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
  ...nav.SIDEBAR_ITEMS,
  ...nav.BOTTOM_NAV,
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

test("sidebar has the five groups, every item has its own icon and no path repeats", () => {
  assert.deepEqual(
    nav.SIDEBAR_GROUPS.map((g) => g.en),
    ["Home", "Discover", "People", "Me", "Admin"],
  );
  assert.ok(nav.SIDEBAR_GROUPS.find((g) => g.id === "admin").staff);
  for (const g of nav.SIDEBAR_GROUPS) assert.ok(g.ar && g.en && g.items.length, g.id);
  for (const i of nav.SIDEBAR_ITEMS) assert.ok(i.icon, i.to);
  const icons = nav.SIDEBAR_ITEMS.map((i) => i.icon);
  assert.equal(new Set(icons).size, icons.length, "an icon is used for two items");
  const paths = nav.SIDEBAR_ITEMS.map((i) => i.to);
  assert.equal(new Set(paths).size, paths.length);
  // The merged and redirected pages are not linked any more.
  for (const gone of ["/activity", "/participation", "/my-events", "/my-submissions", "/offers"]) assert.ok(!paths.includes(gone), gone);
});

test("mobile bottom bar: Home, Feed, Communities, Messages (with badge), Me", () => {
  assert.deepEqual(
    nav.BOTTOM_NAV.map((i) => i.en),
    ["Home", "Feed", "Communities", "Messages", "Me"],
  );
  assert.equal(nav.BOTTOM_NAV.find((i) => i.en === "Messages").badge, "messages");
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
