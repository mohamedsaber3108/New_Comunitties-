// Builds the small Lottie animations in src/motion/lottie/ (our own art, no
// third-party files). Run: node scripts/make-lottie.mjs
// Colours are the brand tokens: accent #16736d, gold #d9ad47,
// success-on-deep #7fe0b4. Only shape layers, no expressions (lottie_light).
import fs from "node:fs";
import path from "node:path";

const out = path.join(path.dirname(new URL(import.meta.url).pathname), "../src/motion/lottie");
fs.mkdirSync(out, { recursive: true });

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).concat(1);
const ease = { o: { x: [0.33], y: [0] }, i: { x: [0.2], y: [1] } };
// Animated value: frames [[t, v], ...]; v is a number or an array.
const anim = (frames) => ({
  a: 1,
  k: frames.map(([t, v], n) => {
    const s = Array.isArray(v) ? v : [v];
    return n < frames.length - 1 ? { t, s, ...ease } : { t, s };
  }),
});
const still = (v) => ({ a: 0, k: v });
const transform = (o = {}) => ({
  ty: "tr",
  p: o.p || still([0, 0]),
  a: still([0, 0]),
  s: o.s || still([100, 100]),
  r: o.r || still(0),
  o: o.o || still(100),
});
const stroke = (hex, w, extra = {}) => ({ ty: "st", c: still(rgb(hex)), o: still(100), w: still(w), lc: 2, lj: 2, ...extra });
const fill = (hex) => ({ ty: "fl", c: still(rgb(hex)), o: still(100), r: 1 });
const trim = (e) => ({ ty: "tm", s: still(0), e, o: still(0), m: 1 });
const layer = (nm, shapes, ks = {}, ip = 0, op = 120) => ({
  ddd: 0,
  ty: 4,
  nm,
  sr: 1,
  ks: {
    o: ks.o || still(100),
    r: ks.r || still(0),
    p: ks.p || still([60, 60, 0]),
    a: still([0, 0, 0]),
    s: ks.s || still([100, 100, 100]),
  },
  ao: 0,
  shapes,
  ip,
  op,
  st: 0,
  bm: 0,
});
const ellipse = (size, p = [0, 0]) => ({ ty: "el", p: still(p), s: still([size, size]) });
const pathShape = (pts) => ({
  ty: "sh",
  ks: still({ c: false, v: pts, i: pts.map(() => [0, 0]), o: pts.map(() => [0, 0]) }),
});
const group = (items, tr) => ({ ty: "gr", it: [...items, transform(tr)] });
const doc = (nm, op, layers) => ({ v: "5.7.4", fr: 30, ip: 0, op, w: 120, h: 120, nm, ddd: 0, assets: [], layers });

// success: a ring draws, a tick draws, then a small pop. Plays once (1.2 s).
const success = doc("usam-success", 36, [
  layer(
    "tick",
    [group([pathShape([[-17, 1], [-5, 13], [18, -12]]), stroke("#7fe0b4", 8), trim(anim([[12, 0], [26, 100]]))])],
    { s: anim([[24, [100, 100, 100]], [30, [112, 112, 100]], [36, [100, 100, 100]]]) },
    0,
    36,
  ),
  layer("ring", [group([ellipse(84), stroke("#16736d", 7), trim(anim([[0, 0], [16, 100]]))])], {
    r: still(-90),
    s: anim([[24, [100, 100, 100]], [30, [108, 108, 100]], [36, [100, 100, 100]]]),
  }, 0, 36),
  layer("glow", [group([ellipse(84), fill("#7fe0b4")])], {
    o: anim([[22, 0], [28, 25], [36, 0]]),
    s: anim([[22, [80, 80, 100]], [36, [135, 135, 100]]]),
  }, 0, 36),
]);

// empty: a dashed orbit turns slowly while three dots float. Loops (4 s).
const dot = (nm, hex, p, delay) =>
  layer(nm, [group([ellipse(10), fill(hex)])], {
    p: anim([[0 + delay, [p[0], p[1], 0]], [60 + delay, [p[0], p[1] - 8, 0]], [120 + delay, [p[0], p[1], 0]]]),
  });
const empty = doc("usam-empty", 120, [
  dot("dot-a", "#d9ad47", [28, 38], 0),
  dot("dot-b", "#16736d", [94, 48], 20),
  dot("dot-c", "#7fe0b4", [70, 96], 40),
  layer("orbit", [group([ellipse(92), stroke("#16736d", 3, { d: [{ n: "d", nm: "dash", v: still(10) }, { n: "g", nm: "gap", v: still(9) }] })])], {
    o: still(55),
    r: anim([[0, 0], [120, 90]]),
  }),
]);

for (const [name, data] of Object.entries({ success, empty })) {
  fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(data));
  console.log("wrote", name);
}
