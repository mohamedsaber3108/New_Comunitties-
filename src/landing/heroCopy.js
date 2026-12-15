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
  explore: { ar: "استكشف المجتمعات", en: "Explore communities" },
  cardsLabel: { ar: "المسارات الأربعة", en: "The four pathways" },
  // In personaData order (src/main.jsx).
  pathways: [
    { slug: "launchpad", name: "LaunchPad", color: "terracotta", tagline: { ar: "ابنِ فكرتك", en: "Build an idea" } },
    { slug: "freelancespace", name: "FreelanceSpace", color: "blue", tagline: { ar: "أظهر خبرتك", en: "Show your craft" } },
    { slug: "hrconnect", name: "HR Connect", color: "violet", tagline: { ar: "اكتشف المواهب", en: "Find talent" } },
    { slug: "studentzone", name: "StudentZone", color: "green", tagline: { ar: "ابدأ رحلتك", en: "Start your path" } },
  ],
  // The public header links, for the shell header (same order as Header).
  nav: [
    ["/communities", { ar: "المجتمعات", en: "Communities" }],
    ["/feed", { ar: "المنشورات", en: "Feed" }],
    ["/events", { ar: "الفعاليات", en: "Events" }],
    ["/programs", { ar: "البرامج", en: "Programs" }],
    ["/rooms", { ar: "الغرف", en: "Rooms" }],
    ["/pricing", { ar: "الاشتراكات", en: "Pricing" }],
    ["/perks", { ar: "المزايا", en: "Perks" }],
    ["/resources", { ar: "الموارد", en: "Resources" }],
    ["/help", { ar: "المساعدة", en: "Help" }],
  ],
};
