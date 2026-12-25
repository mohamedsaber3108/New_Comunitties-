// Unit test for the motion tier rules (src/motion/useDeviceTier.js).
// Full = more than 4 cores, width >= 1024, no reduced motion, no Save-Data.
// Reduced = prefers-reduced-motion (wins over a forced "full"). Lite = rest.
import test from "node:test";
import assert from "node:assert/strict";

const { readMotionTier, readDeviceTier } = await import("../src/motion/useDeviceTier.js");

function setup({ cores = 8, wide = true, reduced = false, saveData = false, forced = null } = {}) {
  globalThis.window = {
    matchMedia: (q) => ({ matches: q.includes("reduced-motion") ? reduced : q.includes("min-width") ? wide : false }),
  };
  Object.defineProperty(globalThis, "navigator", {
    value: { hardwareConcurrency: cores, connection: { saveData } },
    configurable: true,
    writable: true,
  });
  globalThis.localStorage = { getItem: () => forced };
}

test("full: many cores, wide screen", () => {
  setup();
  assert.equal(readMotionTier(), "full");
  assert.equal(readDeviceTier(), "full");
});
test("lite: few cores, narrow screen or Save-Data", () => {
  setup({ cores: 4 });
  assert.equal(readMotionTier(), "lite");
  setup({ wide: false });
  assert.equal(readMotionTier(), "lite");
  setup({ saveData: true });
  assert.equal(readMotionTier(), "lite");
  assert.equal(readDeviceTier(), "low");
});
test("reduced: browser setting wins over everything, including a forced full", () => {
  setup({ reduced: true });
  assert.equal(readMotionTier(), "reduced");
  setup({ reduced: true, forced: "full" });
  assert.equal(readMotionTier(), "reduced");
});
test("forced tiers; old name low means lite", () => {
  setup({ cores: 2, forced: "full" });
  assert.equal(readMotionTier(), "full");
  setup({ forced: "low" });
  assert.equal(readMotionTier(), "lite");
  setup({ forced: "reduced" });
  assert.equal(readMotionTier(), "reduced");
});
