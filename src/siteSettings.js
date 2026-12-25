// Small readers for the public site settings (GET /api/v1/site-settings).
// Every reader returns "" or null when a value is not saved, so the caller keeps
// today's built-in text. Plain functions, no React.

// { ar, en } -> the text for `lang`, else the other language, else "".
export function pickText(pair, lang) {
  if (!pair) return "";
  return pair[lang === "en" ? "en" : "ar"] || pair[lang === "en" ? "ar" : "en"] || "";
}

// The notice for the top of the page: the saved banner when it is live,
// otherwise the CMS announcement (the old way), otherwise null.
export function bannerFor(site, cmsText, lang) {
  const b = site?.banner;
  const text = b ? pickText(b.text, lang) : "";
  if (text) return { text, link: b.link || null, level: b.level || "info", key: b.key || null };
  return cmsText ? { text: cmsText, link: null, level: "info", key: null } : null;
}

// Plain text -> paragraphs (blank line = new paragraph). Rendered as text nodes, never HTML.
export function legalParagraphs(text) {
  return String(text || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

// Title and description for pages without their own meta (the tab title suffix too).
export function siteMetaFor(site, lang) {
  return {
    name: pickText(site?.siteName, lang),
    title: pickText(site?.seo?.title, lang),
    description: pickText(site?.seo?.description, lang),
  };
}
