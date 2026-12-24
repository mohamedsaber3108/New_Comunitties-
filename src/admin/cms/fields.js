// Field definitions of the content forms (programs, rooms, partners, offers, perks) and the
// plain words for the server's error codes. Plain data, no React. Mirrors server/cms.js and
// server/routes/admin-cms.js, which check every value again.
export const TYPES = ["programs", "rooms", "partners", "offers", "perks"];
export const CMS_TYPES = ["programs", "rooms", "partners"];
export const PERSONAS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// No angle brackets and no control characters (same rule as the server).
// eslint-disable-next-line no-control-regex
export const BAD_TEXT = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export const TYPE_LABEL = {
  programs: ["البرامج", "Programs"],
  rooms: ["الغرف", "Rooms"],
  partners: ["الشركاء", "Partners"],
  offers: ["العروض", "Offers"],
  perks: ["مزايا الأعضاء", "Member perks"],
};
export const TYPE_ONE = {
  programs: ["برنامج", "program"],
  rooms: ["غرفة", "room"],
  partners: ["شريك", "partner"],
  offers: ["عرض", "offer"],
  perks: ["ميزة", "perk"],
};

// kind: text | area | select | int | date | url. dir: ar | en (the input direction). max: characters.
// req: required. createOnly: the slug, which cannot change after creation.
const cms = (extra) => [
  { key: "slug", kind: "slug", ar: "المعرّف (slug)", en: "Slug", createOnly: true, req: true, max: 64 },
  { key: "titleAr", kind: "text", dir: "ar", ar: "العنوان بالعربية", en: "Title (Arabic)", req: true, max: 120 },
  { key: "titleEn", kind: "text", dir: "en", ar: "العنوان بالإنجليزية", en: "Title (English)", req: true, max: 120 },
  { key: "summaryAr", kind: "area", dir: "ar", ar: "الملخص بالعربية", en: "Summary (Arabic)", req: true, max: 400 },
  { key: "summaryEn", kind: "area", dir: "en", ar: "الملخص بالإنجليزية", en: "Summary (English)", req: true, max: 400 },
  { key: "descriptionAr", kind: "area", dir: "ar", ar: "الوصف التفصيلي بالعربية", en: "Long description (Arabic)", max: 4000, tall: true },
  { key: "descriptionEn", kind: "area", dir: "en", ar: "الوصف التفصيلي بالإنجليزية", en: "Long description (English)", max: 4000, tall: true },
  ...extra,
  { key: "sortOrder", kind: "int", ar: "الترتيب (الأصغر أولًا)", en: "Sort order (smallest first)", min: 0, max: 9999 },
];
export const FIELDS = {
  programs: cms([
    { key: "persona", kind: "select", ar: "المجتمع", en: "Community", options: ["", ...PERSONAS] },
    { key: "lengthAr", kind: "text", dir: "ar", ar: "المدة بالعربية", en: "Length (Arabic)", max: 80 },
    { key: "lengthEn", kind: "text", dir: "en", ar: "المدة بالإنجليزية", en: "Length (English)", max: 80 },
    { key: "status", kind: "select", ar: "حالة التسجيل", en: "Enrolment", options: ["open", "upcoming"] },
    { key: "startsAt", kind: "date", ar: "يبدأ", en: "Starts" },
    { key: "endsAt", kind: "date", ar: "ينتهي", en: "Ends" },
  ]),
  rooms: cms([
    { key: "persona", kind: "select", ar: "المجتمع", en: "Community", options: ["", ...PERSONAS] },
    { key: "formatAr", kind: "text", dir: "ar", ar: "الصيغة بالعربية", en: "Format (Arabic)", max: 80 },
    { key: "formatEn", kind: "text", dir: "en", ar: "الصيغة بالإنجليزية", en: "Format (English)", max: 80 },
    { key: "startsAt", kind: "date", ar: "الموعد", en: "Date" },
  ]),
  partners: cms([{ key: "websiteUrl", kind: "url", ar: "موقع الشريك (https)", en: "Partner website (https)", max: 300 }]),
  offers: [
    { key: "title", kind: "text", ar: "العنوان", en: "Title", req: true, min: 3, max: 160 },
    { key: "description", kind: "area", ar: "الوصف", en: "Description", max: 2000, tall: true },
    { key: "terms", kind: "area", ar: "الشروط", en: "Terms", max: 1000 },
    { key: "code", kind: "text", ar: "الكود (يظهر بعد المطالبة فقط)", en: "Code (shown only after a claim)", max: 100 },
    { key: "quantity", kind: "int", ar: "الكمية", en: "Quantity", req: true, min: 1, max: 100000 },
    { key: "expiresAt", kind: "date", ar: "ينتهي في", en: "Expires" },
    { key: "status", kind: "select", ar: "الحالة", en: "Status", options: ["draft", "published"] },
  ],
  perks: [
    { key: "slug", kind: "slug", ar: "المعرّف (slug)", en: "Slug", createOnly: true, req: true, max: 64 },
    { key: "provider", kind: "text", ar: "الجهة", en: "Provider", req: true, max: 120 },
    { key: "providerGroup", kind: "select", ar: "نوع الجهة", en: "Provider group", options: ["usam", "ecosystem"], req: true },
    { key: "product", kind: "text", ar: "المنتج", en: "Product", req: true, max: 160 },
    { key: "category", kind: "text", ar: "الفئة", en: "Category", req: true, max: 60 },
    { key: "titleAr", kind: "text", dir: "ar", ar: "العنوان بالعربية", en: "Title (Arabic)", req: true, max: 200 },
    { key: "titleEn", kind: "text", dir: "en", ar: "العنوان بالإنجليزية", en: "Title (English)", req: true, max: 200 },
    { key: "summaryAr", kind: "area", dir: "ar", ar: "الملخص بالعربية", en: "Summary (Arabic)", req: true, max: 2000 },
    { key: "summaryEn", kind: "area", dir: "en", ar: "الملخص بالإنجليزية", en: "Summary (English)", req: true, max: 2000 },
    { key: "termsAr", kind: "area", dir: "ar", ar: "الشروط بالعربية", en: "Terms (Arabic)", max: 2000 },
    { key: "termsEn", kind: "area", dir: "en", ar: "الشروط بالإنجليزية", en: "Terms (English)", max: 2000 },
    { key: "valueMinUsd", kind: "int", ar: "أقل قيمة (دولار)", en: "Minimum value (USD)", min: 0, max: 10000000 },
    { key: "valueMaxUsd", kind: "int", ar: "أعلى قيمة (دولار)", en: "Maximum value (USD)", min: 0, max: 10000000 },
    { key: "availability", kind: "select", ar: "التوفر", en: "Availability", options: ["available", "pilot", "assisted", "targeted", "paused"] },
    { key: "status", kind: "select", ar: "الحالة", en: "Status", options: ["draft", "published", "archived"] },
  ],
};
// Checkbox fields (kept apart so the loops above stay simple).
export const FLAGS = {
  perks: [
    { key: "featured", ar: "ميزة مميزة", en: "Featured" },
    { key: "requiresPaid", ar: "تتطلب عضوية مدفوعة", en: "Requires a paid membership" },
  ],
};

export const BLANK = {
  programs: { status: "open", sortOrder: "0" },
  rooms: { sortOrder: "0" },
  partners: { sortOrder: "0" },
  offers: { quantity: "10", status: "draft" },
  perks: { providerGroup: "usam", availability: "available", status: "draft", valueMinUsd: "0", valueMaxUsd: "0", featured: false, requiresPaid: true },
};

const pad = (n) => String(n).padStart(2, "0");
// ISO date -> the value of <input type="datetime-local"> (local time).
export const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Existing row -> form state (every value a string, as inputs hold them).
export function toForm(type, row) {
  const f = { ...BLANK[type] };
  for (const d of FIELDS[type]) {
    const v = row?.[d.key];
    if (v === undefined || v === null) continue;
    f[d.key] = d.kind === "date" ? toLocalInput(v) : String(v);
  }
  for (const d of FLAGS[type] || []) if (row && typeof row[d.key] === "boolean") f[d.key] = row[d.key];
  if (CMS_TYPES.includes(type)) {
    f.imageAssetId = row?.imageAssetId || "";
    f.imageAltAr = row?.imageAltAr || "";
    f.imageAltEn = row?.imageAltEn || "";
    f.published = !!row?.published;
  }
  return f;
}

// Form state -> request body. Empty optional dates become null.
export function toBody(type, f, creating) {
  const body = {};
  for (const d of FIELDS[type]) {
    if (d.key === "slug" && !creating) continue;
    const v = f[d.key] ?? "";
    if (d.kind === "int") body[d.key] = v === "" ? undefined : Number(v);
    else if (d.kind === "date") body[d.key] = v ? new Date(v).toISOString() : null;
    else if (d.kind === "select" && d.key === "persona") body[d.key] = v || null;
    else if (d.kind === "slug") body[d.key] = String(v).trim().toLowerCase();
    else body[d.key] = typeof v === "string" ? v.trim() : v;
  }
  for (const d of FLAGS[type] || []) body[d.key] = !!f[d.key];
  if (CMS_TYPES.includes(type)) {
    body.imageAssetId = f.imageAssetId || null;
    body.imageAltAr = f.imageAltAr || "";
    body.imageAltEn = f.imageAltEn || "";
    body.published = !!f.published;
  }
  return JSON.parse(JSON.stringify(body)); // drops undefined
}

// Client-side check, same rules as the server. Returns { key: message }.
export function validate(type, f, creating, L) {
  const e = {};
  for (const d of FIELDS[type]) {
    if (d.key === "slug" && !creating) continue;
    const v = String(f[d.key] ?? "").trim();
    if (d.kind === "slug") {
      if (!SLUG_RE.test(v) || v.length < 2 || v.length > 64) e.slug = L("حروف إنجليزية صغيرة وأرقام وشرطات (2 إلى 64).", "Lowercase letters, digits and dashes (2 to 64).");
      continue;
    }
    if (d.req && !v) {
      e[d.key] = L("هذا الحقل مطلوب.", "This field is required.");
      continue;
    }
    if (d.kind === "int" && v !== "") {
      const n = Number(v);
      if (!Number.isInteger(n) || n < (d.min ?? 0) || n > d.max) e[d.key] = L(`رقم صحيح من ${d.min ?? 0} إلى ${d.max}.`, `A whole number from ${d.min ?? 0} to ${d.max}.`);
      continue;
    }
    if (d.kind === "text" || d.kind === "area" || d.kind === "url") {
      if (d.min && v.length < d.min) e[d.key] = L(`${d.min} أحرف على الأقل.`, `At least ${d.min} characters.`);
      else if (Array.from(v).length > d.max) e[d.key] = L(`الحد الأقصى ${d.max} حرفًا.`, `At most ${d.max} characters.`);
      else if (BAD_TEXT.test(v)) e[d.key] = L("لا تستخدم الرموز < أو >.", "Do not use the characters < or >.");
      else if (d.kind === "url" && v && !/^https?:\/\/\S+$/i.test(v)) e[d.key] = L("رابط يبدأ بـ https://", "A link starting with https://");
    }
  }
  if (type === "programs" && f.startsAt && f.endsAt && new Date(f.endsAt) < new Date(f.startsAt)) e.endsAt = L("النهاية قبل البداية.", "The end is before the start.");
  if (type === "perks" && Number(f.valueMinUsd) > Number(f.valueMaxUsd)) e.valueMaxUsd = L("الأعلى أقل من الأدنى.", "The maximum is below the minimum.");
  if (CMS_TYPES.includes(type) && f.imageAssetId) {
    if (!String(f.imageAltAr).trim()) e.imageAltAr = L("أضف وصفًا للصورة.", "Describe the image.");
    if (!String(f.imageAltEn).trim()) e.imageAltEn = L("أضف وصفًا للصورة.", "Describe the image.");
  }
  for (const k of ["imageAltAr", "imageAltEn"]) if (f[k] && (BAD_TEXT.test(f[k]) || f[k].length > 200)) e[k] = L("نص غير صالح (حتى 200 حرف بلا < أو >).", "Not valid (up to 200 characters, no < or >).");
  return e;
}

export const ERRORS = {
  slug_taken: ["هذا المعرّف مستخدم.", "That slug is already used."],
  invalid_slug: ["المعرّف غير صالح.", "The slug is not valid."],
  invalid_cms_entity: ["تحقق من الحقول وحاول مرة أخرى.", "Check the fields and try again."],
  invalid_image: ["الصورة غير صالحة.", "The image is not valid."],
  invalid_date: ["التاريخ غير صالح.", "The date is not valid."],
  invalid_offer: ["تحقق من بيانات العرض (الكمية لا تقل عن عدد المطالبات).", "Check the offer fields (quantity cannot be below the claims already made)."],
  invalid_perk: ["تحقق من بيانات الميزة.", "Check the perk fields."],
  invalid_status: ["الحالة غير صالحة.", "The status is not valid."],
  offer_has_claims: ["لا يمكن حذف عرض له مطالبات. أوقف نشره بدلًا من ذلك.", "An offer with claims cannot be deleted. Unpublish it instead."],
  perk_has_applications: ["لا يمكن حذف ميزة لها طلبات. أرشفها بدلًا من ذلك.", "A perk with applications cannot be deleted. Archive it instead."],
  nothing_to_update: ["لا توجد تغييرات.", "Nothing changed."],
  not_found: ["غير موجود.", "Not found."],
};
export const errorText = (err, lang) => {
  const e = ERRORS[err?.message];
  return e ? e[lang === "ar" ? 0 : 1] : err?.message || "request_failed";
};
