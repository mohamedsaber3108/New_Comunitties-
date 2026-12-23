// Landing hero text, in one place. Used by the React hero (Home in
// src/main.jsx) and by the build-time first-paint shell
// (scripts/landing-shell.mjs, through vite.config.js), so the two always
// say the same thing. Plain data only: this file is read by Node at build
// time, so it must not import React or browser code.
export const HERO_COPY = {
  eyebrow: { ar: "الشبكة المهنية داخل منظومة USAM", en: "THE PROFESSIONAL NETWORK INSIDE USAM" },
  lines: [
    { ar: "المكان الذي", en: "The place where" },
    { ar: "تلتقي فيه", en: "people and", em: true },
    { ar: "الفرص.", en: "possibilities meet." },
  ],
  body: {
    ar: "أربع مجتمعات، هوية مهنية واحدة. تواصل مع أشخاص يشاركونك الطموح، وانقل فكرتك أو مهارتك إلى خطوتها التالية.",
    en: "Four communities, one professional identity. Meet people who share your ambition and take your idea or skill to its next step.",
  },
  foot: {
    ar: "مساحة مبنية لروّاد الأعمال، المستقلين، المؤسسات، والطلاب.",
    en: "Made for founders, independents, organizations, and students.",
  },
  signup: { ar: "انضم الآن", en: "Join now" },
  signin: { ar: "تسجيل الدخول", en: "Sign in" },
  explore: { ar: "استكشف المجتمعات", en: "Explore communities" },
  // Ticker words and feature labels of the landing, in both languages.
  ticker: [
    { ar: "أفكار", en: "IDEAS" },
    { ar: "أشخاص", en: "PEOPLE" },
    { ar: "مهارات", en: "SKILLS" },
    { ar: "فرص", en: "OPPORTUNITY" },
  ],
  features: {
    community: { ar: "٠١ / المجتمع", en: "01 / COMMUNITY" },
    gather: { ar: "٠٢ / اللقاءات", en: "02 / GATHER" },
    grow: { ar: "٠٣ / النمو", en: "03 / GROW" },
  },
  cardsLabel: { ar: "المسارات الأربعة", en: "The four pathways" },
  // In personaData order (src/main.jsx).
  pathways: [
    { slug: "launchpad", name: "LaunchPad", color: "terracotta", tagline: { ar: "ابنِ فكرتك", en: "Build an idea" } },
    { slug: "freelancespace", name: "FreelanceSpace", color: "blue", tagline: { ar: "أظهر خبرتك", en: "Show your craft" } },
    { slug: "hrconnect", name: "HR Connect", color: "violet", tagline: { ar: "اكتشف المواهب", en: "Find talent" } },
    { slug: "studentzone", name: "StudentZone", color: "green", tagline: { ar: "ابدأ رحلتك", en: "Start your path" } },
  ],
};
