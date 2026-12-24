// Builds the static first-paint shell of the landing page (header + hero),
// in both languages, as plain HTML. vite.config.js puts it inside #root at
// build time. The browser paints it as soon as the HTML and CSS arrive,
// without waiting for the app script, so the hero text is the first and
// largest paint (LCP). public/boot.js shows only the shell that matches the
// saved language, and only on "/". React replaces it when it starts.
//
// The markup uses the same classes as Header (src/main.jsx) and HeroScene
// (src/landing/HeroScene.jsx), and the text comes from heroCopy.js, so the
// swap is seamless. e2e/landing-shell.spec.js checks that they match.
import { HERO_COPY } from "../src/landing/heroCopy.js";
import { AUTH_LABELS, GUEST_PRIMARY, MORE_LABEL } from "../src/nav/navConfig.js";

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Same spots and curve as HeroScene.
const SPOTS = [
  { card: "pos-a", end: [26, 26] },
  { card: "pos-b", end: [74, 20] },
  { card: "pos-c", end: [24, 79] },
  { card: "pos-d", end: [73, 81] },
];
function threadPath([x, y]) {
  const cx = (50 + x) / 2 + (y < 50 ? -6 : 6);
  const cy = (50 + y) / 2 + (x < 50 ? 6 : -6);
  return `M50 50 Q${cx} ${cy} ${x} ${y}`;
}
const words = (t) => String(t).split(/\s+/).filter(Boolean);

// The header logo, with a small copy for the 76px slot.
export const LOGO_SRCSET = "/brand/usam-navigation-logo-240.webp 240w, /brand/usam-navigation-logo.webp 1000w";
export const LOGO_SIZES = "76px";

function header(lang) {
  // Same links as GuestNav (src/nav/navConfig.js). The "More" button is a
  // look-alike (no JS yet); React puts the working dropdown there.
  const nav =
    GUEST_PRIMARY.map((i) => `<a href="${i.to}">${esc(i[lang])}</a>`).join("") +
    `<div class="nav-more"><span class="nav-more-btn" aria-hidden="true">${esc(MORE_LABEL[lang])}<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span></div>`;
  return (
    `<header class="site-header"><div class="site-header-inner">` +
    `<a href="/" class="brand" aria-label="USAM Communities"><img class="usam-logo brand-logo" src="/brand/usam-navigation-logo.webp" srcset="${LOGO_SRCSET}" sizes="${LOGO_SIZES}" width="1000" height="559" alt="USAM" decoding="async"><span class="brand-type"><span>COMMUNITIES</span></span></a>` +
    `<nav class="desktop-nav" aria-label="${lang === "ar" ? "التنقل الرئيسي" : "Main navigation"}">${nav}</nav>` +
    // Look-alike controls (not buttons): they hold their place in the
    // header until React puts the working ones there.
    `<div class="header-actions">` +
    `<span class="icon-btn small" aria-hidden="true"><span>${lang === "ar" ? "EN" : "ع"}</span></span>` +
    `<span class="icon-btn small theme-button" aria-hidden="true"></span>` +
    `<a class="header-signin" href="/login">${esc(AUTH_LABELS.signin[lang])}</a>` +
    `<a class="button button-dark header-cta" href="/signup">${esc(AUTH_LABELS.join[lang])}</a>` +
    `<span class="icon-btn mobile-menu" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></span>` +
    `</div>` +
    `</div></header>`
  );
}

function hero(lang) {
  const c = HERO_COPY;
  let i = 0;
  const lines = c.lines
    .map((line) => {
      const w = words(line[lang])
        .map((word) => `<span class="split-word" aria-hidden="true"><span class="split-word-inner" style="--i:${i++}">${esc(word)}</span></span>`)
        .join(" ");
      return line.em ? `<em>${w}</em>` : w;
    })
    .join("<br>");
  const headline = c.lines.map((l) => l[lang]).join(" ");
  const threads = SPOTS.map(
    (s, n) => `<g style="--t:${n}"><path class="thread-line" d="${threadPath(s.end)}" pathLength="1"></path></g>`,
  ).join("");
  const cards = c.pathways
    .map(
      (p, n) =>
        `<li class="hero-card-slot ${SPOTS[n].card}" style="--t:${n};--depth:${1 - n * 0.18}"><a class="hero-card tone-${p.color}" href="/communities/${p.slug}"><span class="hero-card-icon" aria-hidden="true"></span><span class="hero-card-text"><span class="hero-card-name">${esc(p.name)}</span><small>${esc(p.tagline[lang])}</small></span></a></li>`,
    )
    .join("");
  return (
    `<section class="hero hero-scene" style="--hero-words:${i}">` +
    `<div class="hero-mesh" aria-hidden="true"><span class="mesh-blob mesh-a"></span><span class="mesh-blob mesh-b"></span><span class="mesh-blob mesh-c"></span><span class="mesh-grain"></span></div>` +
    `<div class="hero-grid wrap"><div class="hero-copy">` +
    `<span class="eyebrow hero-in" style="--d:0"><span class="eyebrow-line"></span>${esc(c.eyebrow[lang])}</span>` +
    `<h1 aria-label="${esc(headline)}">${lines}</h1>` +
    `<p class="hero-in hero-after-words" style="--d:0">${esc(c.body[lang])}</p>` +
    `<div class="hero-actions hero-in hero-after-words" style="--d:1"><a class="button button-accent" href="/signup">${esc(c.signup[lang])}</a><a class="button button-outline" href="/login">${esc(c.signin[lang])}</a><a class="hero-link" href="/communities">${esc(c.explore[lang])}</a></div>` +
    `<div class="hero-foot hero-in hero-after-words" style="--d:2"><span class="asterisk" aria-hidden="true">✳</span><span>${esc(c.foot[lang])}</span></div>` +
    `</div><div class="hero-stage">` +
    `<svg class="hero-threads" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${threads}</svg>` +
    `<div class="hero-core" aria-hidden="true"><span class="core-ring"></span><span class="core-ring core-ring-2"></span><div class="core-disc"><img class="usam-logo visual-logo on-dark" src="/brand/usam-logo.webp" srcset="/brand/usam-logo-320.webp 320w, /brand/usam-logo.webp 900w" sizes="108px" width="900" height="491" alt="" decoding="async"><strong>COMMUNITIES</strong></div></div>` +
    `<ul class="hero-cards" aria-label="${esc(c.cardsLabel[lang])}">${cards}</ul>` +
    `</div></div></section>`
  );
}

// One shell per language; boot.js + CSS show the right one.
export function renderLandingShell() {
  return ["ar", "en"]
    .map(
      (lang) =>
        `<div class="boot-shell" lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}" data-boot-shell="${lang}">${header(lang)}<main>${hero(lang)}</main></div>`,
    )
    .join("");
}
