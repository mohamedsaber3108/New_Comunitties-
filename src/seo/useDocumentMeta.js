import { useEffect } from "react";
import { siteMetaFor } from "../siteSettings.js";

const SUFFIX = "USAM Communities";

function setMeta(selector, create, value) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement(create.tag);
    for (const [k, v] of Object.entries(create.attrs)) el.setAttribute(k, v);
    document.head.appendChild(el);
  }
  el.setAttribute(create.valueAttr, value);
}

// Sets the tab title, description, canonical URL and Open Graph text.
// Pass a falsy title to leave the page defaults from index.html.
let defaults = null;
const grab = () => ({
  title: document.title,
  description: document.head.querySelector('meta[name="description"]')?.getAttribute("content") || "",
  ogTitle: document.head.querySelector('meta[property="og:title"]')?.getAttribute("content") || "",
});

// `site` (public site settings) and `lang` are optional: a saved site name or
// SEO text replaces the built-in default for that language; unsaved = as before.
export function useDocumentMeta({ title, description, pathname, site, lang }) {
  useEffect(() => {
    if (!defaults) defaults = grab();
    const saved = siteMetaFor(site, lang);
    const suffix = saved.name || SUFFIX;
    if (!title) {
      const pageTitle = saved.title || saved.name || defaults.title;
      const pageDescription = saved.description || defaults.description;
      document.title = pageTitle;
      setMeta('meta[name="description"]', { tag: "meta", attrs: { name: "description" }, valueAttr: "content" }, pageDescription);
      setMeta('meta[property="og:title"]', { tag: "meta", attrs: { property: "og:title" }, valueAttr: "content" }, saved.title || saved.name || defaults.ogTitle);
      setMeta('meta[property="og:description"]', { tag: "meta", attrs: { property: "og:description" }, valueAttr: "content" }, pageDescription);
      const home = window.location.origin + (pathname || window.location.pathname);
      setMeta('link[rel="canonical"]', { tag: "link", attrs: { rel: "canonical" }, valueAttr: "href" }, home);
      setMeta('meta[property="og:url"]', { tag: "meta", attrs: { property: "og:url" }, valueAttr: "content" }, home);
      return;
    }
    const full = `${title} · ${suffix}`;
    document.title = full;
    setMeta('meta[name="description"]', { tag: "meta", attrs: { name: "description" }, valueAttr: "content" }, description || "");
    setMeta('meta[property="og:title"]', { tag: "meta", attrs: { property: "og:title" }, valueAttr: "content" }, full);
    setMeta('meta[property="og:description"]', { tag: "meta", attrs: { property: "og:description" }, valueAttr: "content" }, description || "");
    const url = window.location.origin + (pathname || window.location.pathname);
    setMeta('link[rel="canonical"]', { tag: "link", attrs: { rel: "canonical" }, valueAttr: "href" }, url);
    setMeta('meta[property="og:url"]', { tag: "meta", attrs: { property: "og:url" }, valueAttr: "content" }, url);
  }, [title, description, pathname, site, lang]);
}

const PAGES = {
  "/": null,
  "/communities": {
    ar: ["المجتمعات", "أربعة مجتمعات مهنية للمؤسسين والمستقلين والموارد البشرية والطلاب."],
    en: ["Communities", "Four professional communities for founders, freelancers, HR teams and students."],
  },
  "/communities/launchpad": {
    ar: ["لانش باد", "مجتمع المؤسسين: من الفكرة إلى أول عميل."],
    en: ["LaunchPad", "The founders community: from idea to first customer."],
  },
  "/communities/freelancespace": {
    ar: ["فريلانس سبيس", "مجتمع المستقلين: أعمال، عملاء وتعاون."],
    en: ["FreelanceSpace", "The freelancers community: portfolio, clients and collaboration."],
  },
  "/communities/hrconnect": {
    ar: ["إتش آر كونكت", "مجتمع الموارد البشرية والمؤسسات: استقطاب وتطوير المواهب."],
    en: ["HRConnect", "The HR and organizations community: hiring and developing talent."],
  },
  "/communities/studentzone": {
    ar: ["ستودنت زون", "مجتمع الطلاب: تعلم، إرشاد وفرص أولى."],
    en: ["StudentZone", "The students community: learning, mentorship and first opportunities."],
  },
  "/explore": {
    ar: ["استكشف", "تصفح المجتمعات والبرامج والفعاليات في مكان واحد."],
    en: ["Explore", "Browse communities, programs and events in one place."],
  },
  "/programs": {
    ar: ["البرامج", "برامج عملية تبني مهاراتك وشبكتك المهنية."],
    en: ["Programs", "Practical programs that build your skills and professional network."],
  },
  "/rooms": {
    ar: ["الغرف", "غرف نقاش ولقاءات حية مع أعضاء المجتمع."],
    en: ["Rooms", "Discussion rooms and live sessions with community members."],
  },
  "/partners": {
    ar: ["الشركاء", "المؤسسات التي تدعم مجتمعات USAM."],
    en: ["Partners", "The organizations that support USAM communities."],
  },
  "/pricing": {
    ar: ["الأسعار", "خطط اشتراك مرنة تناسب كل عضو ومؤسسة."],
    en: ["Pricing", "Flexible membership plans for every member and organization."],
  },
  "/resources": {
    ar: ["الموارد", "أدلة وقوالب عملية للمؤسسين والمستقلين والموارد البشرية والطلاب."],
    en: ["Resources", "Practical guides and templates for founders, freelancers, HR teams and students."],
  },
  "/faq": {
    ar: ["الأسئلة الشائعة", "إجابات عن أكثر الأسئلة شيوعاً حول USAM Communities."],
    en: ["FAQ", "Answers to the most common questions about USAM Communities."],
  },
  "/help": {
    ar: ["المساعدة", "مركز المساعدة: ابدأ واحصل على الدعم."],
    en: ["Help", "Help center: get started and find support."],
  },
  "/contact": {
    ar: ["اتصل بنا", "تواصل مع فريق USAM Communities."],
    en: ["Contact", "Get in touch with the USAM Communities team."],
  },
  "/about": {
    ar: ["من نحن", "تعرف على رسالة USAM Communities وفريقها."],
    en: ["About", "Learn about the USAM Communities mission and team."],
  },
  "/how-it-works": {
    ar: ["كيف يعمل", "كيف تنضم وتبني هويتك المهنية داخل المجتمعات."],
    en: ["How it works", "How to join and build your professional identity in the communities."],
  },
  "/guidelines": {
    ar: ["إرشادات المجتمع", "القواعد التي تحافظ على مجتمع محترم ومفيد."],
    en: ["Community guidelines", "The rules that keep the community respectful and useful."],
  },
  "/privacy": {
    ar: ["سياسة الخصوصية", "كيف نجمع بياناتك ونحميها."],
    en: ["Privacy policy", "How we collect and protect your data."],
  },
  "/terms": {
    ar: ["الشروط والأحكام", "شروط استخدام USAM Communities."],
    en: ["Terms of use", "The terms for using USAM Communities."],
  },
  "/refund-policy": {
    ar: ["سياسة الاسترداد", "متى وكيف يمكنك استرداد اشتراكك."],
    en: ["Refund policy", "When and how you can get a refund."],
  },
  "/accessibility": {
    ar: ["إمكانية الوصول", "التزامنا بتجربة متاحة للجميع."],
    en: ["Accessibility", "Our commitment to an experience everyone can use."],
  },
  "/events": {
    ar: ["الفعاليات", "فعاليات ولقاءات قادمة للمجتمع."],
    en: ["Events", "Upcoming community events and meetups."],
  },
  "/status": {
    ar: ["حالة الخدمة", "هل المنصة تعمل الآن؟ الحالة الحالية وآخر الحوادث."],
    en: ["Service status", "Is the platform working right now? Current status and recent incidents."],
  },
  "/500": {
    ar: ["حدث خطأ", "حدث خطأ غير متوقع في الخادم."],
    en: ["Something went wrong", "An unexpected server error happened."],
  },
};

// Maps a pathname to {title, description} for the language, or null (keep defaults).
export function metaFor(pathname, lang) {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const page = PAGES[clean];
  if (!page) return null;
  const [title, description] = page[lang === "en" ? "en" : "ar"];
  return { title, description };
}
