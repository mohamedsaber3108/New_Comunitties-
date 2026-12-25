/* eslint-disable react/prop-types */
// /admin/settings (super admin only): site name, logo, accent, SEO text, social
// links, legal pages and the announcement banner. Tabs: General, SEO, Social,
// Legal, Banner. Each tab saves only its own fields; the server checks every
// value again and writes an audit row with before and after.
import React, { useState } from "react";
import { TabPanel } from "../../ui.jsx";
import { useKit } from "../communities/kit.jsx";

const TAB_FIELDS = {
  general: ["siteNameAr", "siteNameEn", "logoAssetId", "accent"],
  seo: ["seoTitleAr", "seoTitleEn", "seoDescriptionAr", "seoDescriptionEn"],
  social: ["socialLinkedin", "socialX", "socialFacebook", "socialInstagram", "socialYoutube", "socialTiktok"],
  legal: ["legalTermsAr", "legalTermsEn", "legalPrivacyAr", "legalPrivacyEn"],
  banner: ["bannerActive", "bannerTextAr", "bannerTextEn", "bannerLink", "bannerLevel", "bannerStart", "bannerEnd"],
  plans: ["trialDays"],
};
// Accent swatches (the colours themselves live in src/style.css as html[data-accent]).
const ACCENT_INFO = {
  teal: ["#16736d", "أخضر مزرق", "Teal"],
  ocean: ["#1f5f99", "أزرق", "Ocean blue"],
  indigo: ["#4b4fb3", "نيلي", "Indigo"],
  plum: ["#8a3a7a", "برقوقي", "Plum"],
  rust: ["#b4472a", "قرميدي", "Rust"],
};
const SOCIAL_LABEL = { socialLinkedin: "LinkedIn", socialX: "X (Twitter)", socialFacebook: "Facebook", socialInstagram: "Instagram", socialYoutube: "YouTube", socialTiktok: "TikTok" };

const errorText = (L, code) =>
  ({
    invalid_value: L("القيمة غير صالحة أو أطول من المسموح.", "That value is not valid or is too long."),
    html_not_allowed: L("لا يُسمح بوسوم HTML. اكتب نصًا عاديًا.", "HTML tags are not allowed. Write plain text."),
    invalid_accent: L("اختر لونًا من القائمة.", "Pick a colour from the list."),
    invalid_level: L("المستوى غير صالح.", "That level is not valid."),
    invalid_logo: L("الشعار يجب أن يكون صورة مرفوعة موجودة.", "The logo must be an uploaded image that exists."),
    invalid_url: L("الرابط غير صالح. استخدم https وعنوان الشبكة الصحيح.", "That link is not valid. Use https and the network's own address."),
    invalid_date: L("التاريخ غير صالح.", "That date is not valid."),
    invalid_window: L("تاريخ النهاية يجب أن يكون بعد البداية.", "The end must be after the start."),
    banner_text_required: L("اكتب نص الشريط قبل تفعيله.", "Write the banner text before switching it on."),
    super_admin_required: L("هذه الصفحة للمدير العام فقط.", "Only a super admin can change settings."),
  })[code] || L("تعذّر حفظ الإعدادات. حاول مرة أخرى.", "The settings could not be saved. Try again.");

// ISO <-> the value of <input type="datetime-local"> (browser local time).
const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error("invalid_image"));
    r.onload = () => resolve(r.result);
    r.readAsDataURL(file);
  });
}

function Field({ id, label, hint, error, children }) {
  // The control whose id is the field id points at its hint and its error (only the ids that exist).
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  const wire = (c) => (React.isValidElement(c) && c.props.id === id ? React.cloneElement(c, { "aria-describedby": describedBy, "aria-invalid": error ? "true" : undefined }) : c);
  return (
    <div className="settings-field">
      <label htmlFor={id}>{label}</label>
      {React.Children.map(children, wire)}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      {error && (
        <small className="field-error" role="alert" id={`${id}-error`}>
          {error}
        </small>
      )}
    </div>
  );
}

function SettingsForm({ initial, options, logoUrl: initialLogoUrl }) {
  const { L, lang, api, setToast, celebrate, Tabs } = useKit();
  const [tab, setTab] = useState("general");
  const [saved, setSaved] = useState(initial);
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // { field, text }
  const [logoUrl, setLogoUrl] = useState(initialLogoUrl);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const errFor = (k) => (error?.field === k ? error.text : "");

  async function save(e) {
    e.preventDefault();
    const keys = TAB_FIELDS[tab];
    const body = {};
    for (const k of keys) body[k] = k === "bannerActive" ? !!v[k] : v[k] === "" || v[k] === undefined ? null : v[k];
    setBusy(true);
    setError(null);
    try {
      const r = await api("/admin/settings", { method: "PATCH", body: JSON.stringify(body) });
      setSaved(r.values);
      setV((x) => ({ ...x, ...Object.fromEntries(keys.map((k) => [k, r.values[k] ?? (k === "bannerActive" ? false : "")])) }));
      window.dispatchEvent(new Event("usam:site-settings")); // header, footer and banner reload
      celebrate(r.changed.length ? L("تم حفظ الإعدادات", "Settings saved") : L("لا تغييرات للحفظ", "Nothing to save"));
    } catch (err) {
      const field = err.body?.field;
      const text = errorText(L, err.message);
      setError({ field: field || null, text });
      if (!field) setToast({ kind: "error", text });
      if (field) document.getElementById(`f-${field}`)?.focus();
    } finally {
      setBusy(false);
    }
  }

  async function uploadLogo(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const img = await api("/media/images", { method: "POST", body: JSON.stringify({ image: await readAsDataUrl(file), alt: "" }) });
      setV((x) => ({ ...x, logoAssetId: img.id }));
      setLogoUrl(img.url);
    } catch (err) {
      setError({ field: "logoAssetId", text: err.message === "invalid_image" ? L("تعذّر قراءة الصورة.", "Could not read that image.") : L("تعذّر رفع الصورة. جرّب PNG أو JPG أصغر.", "The upload failed. Try a smaller PNG or JPG.") });
    } finally {
      setBusy(false);
    }
  }

  const tabDirty = (t) => TAB_FIELDS[t].some((k) => (v[k] ?? "") !== (saved[k] ?? "") && !(k === "bannerActive" && !!v[k] === !!saved[k]));
  const dirty = tabDirty(tab);
  const names = { general: L("عام", "General"), seo: L("محركات البحث", "SEO"), social: L("التواصل", "Social"), legal: L("قانوني", "Legal"), banner: L("الشريط", "Banner"), plans: L("الخطط", "Plans") };
  const unsaved = Object.keys(TAB_FIELDS).filter(tabDirty);
  const tabs = Object.keys(TAB_FIELDS).map((k) => [k, unsaved.includes(k) ? `${names[k]} ${L("(غير محفوظ)", "(unsaved)")}` : names[k]]);
  const text = (k, label, props = {}) => (
    <Field id={`f-${k}`} label={label} error={errFor(k)} hint={props.hint}>
      <input id={`f-${k}`} dir="auto" value={v[k] ?? ""} onChange={set(k)} maxLength={props.max} {...props.input} />
    </Field>
  );
  const area = (k, label, rows, max) => (
    <Field id={`f-${k}`} label={label} error={errFor(k)} hint={`${(v[k] || "").length} / ${max}`}>
      <textarea id={`f-${k}`} dir="auto" rows={rows} value={v[k] ?? ""} onChange={set(k)} maxLength={max} />
    </Field>
  );

  return (
    <div className="comm-admin site-settings">
      <Tabs id="site-settings" label={L("أقسام الإعدادات", "Settings sections")} className="admin-tabs" tabs={tabs} value={tab} onChange={(k) => { setTab(k); setError(null); }} />
      {unsaved.length > 0 && (
        <p className="settings-hint settings-unsaved" role="status">
          {L("تغييرات غير محفوظة في: ", "Unsaved changes in: ")}
          {unsaved.map((k) => names[k]).join(L("، ", ", "))}
          {". "}
          {L("زر الحفظ يحفظ القسم المفتوح فقط، وتبقى التعديلات عند التنقل بين الأقسام.", "Save saves the open section only. Your edits stay when you switch sections.")}
        </p>
      )}
      <TabPanel id="site-settings" value={tab}>
        <form className="settings-form comm-form" onSubmit={save} noValidate aria-label={names[tab]}>
          {error && !error.field && (
            <p className="field-error" role="alert">
              {error.text}
            </p>
          )}
          {tab === "general" && (
            <>
              <div className="form-columns">
                {text("siteNameAr", L("اسم الموقع (عربي)", "Site name (Arabic)"), { max: 60 })}
                {text("siteNameEn", L("اسم الموقع (إنجليزي)", "Site name (English)"), { max: 60 })}
              </div>
              <p className="settings-hint">{L("اتركه فارغًا لاستخدام الاسم الحالي (USAM Communities).", "Leave empty to keep today's name (USAM Communities).")}</p>
              <Field id="f-logoAssetId" label={L("الشعار", "Logo")} error={errFor("logoAssetId")} hint={L("ارفع صورة، أو ألصق رقم صورة مرفوعة سابقًا.", "Upload an image, or paste the id of an image you uploaded before.")}>
                {v.logoAssetId && logoUrl && <img className="settings-logo-preview" src={logoUrl} alt={L("الشعار الحالي", "Current logo")} />}
                <input id="f-logoAssetId" type="file" accept="image/png,image/jpeg,image/webp" onChange={uploadLogo} disabled={busy} />
                <input aria-label={L("رقم صورة الشعار", "Logo image id")} dir="ltr" value={v.logoAssetId ?? ""} onChange={(e) => { setLogoUrl(""); set("logoAssetId")(e); }} placeholder="00000000-0000-4000-8000-000000000000" />
                {v.logoAssetId && (
                  <button type="button" className="button button-outline" onClick={() => setV((x) => ({ ...x, logoAssetId: "" }))}>
                    {L("إزالة الشعار (العودة للافتراضي)", "Remove logo (use the default)")}
                  </button>
                )}
              </Field>
              <fieldset className="settings-accents">
                <legend>{L("لون التمييز", "Accent colour")}</legend>
                <label className="toggle-row accent-option">
                  <input type="radio" name="accent" aria-describedby={errFor("accent") ? "f-accent-error" : undefined} checked={!v.accent} onChange={() => setV((x) => ({ ...x, accent: "" }))} />
                  <span>{L("الافتراضي", "Default")}</span>
                </label>
                {options.accents.map((a) => (
                  <label className="toggle-row accent-option" key={a}>
                    <input type="radio" name="accent" aria-describedby={errFor("accent") ? "f-accent-error" : undefined} checked={v.accent === a} onChange={() => setV((x) => ({ ...x, accent: a }))} />
                    <span>
                      <span className="accent-swatch" style={{ backgroundColor: ACCENT_INFO[a]?.[0] }} aria-hidden="true" />
                      {lang === "ar" ? ACCENT_INFO[a]?.[1] : ACCENT_INFO[a]?.[2]}
                    </span>
                  </label>
                ))}
                {errFor("accent") && <small className="field-error" role="alert" id="f-accent-error">{errFor("accent")}</small>}
              </fieldset>
            </>
          )}
          {tab === "seo" && (
            <>
              <p className="settings-hint">{L("النص الافتراضي لعنوان الصفحة ووصفها في محركات البحث. اتركه فارغًا للإبقاء على النص الحالي.", "Default page title and description for search engines. Leave empty to keep today's text.")}</p>
              <div className="form-columns">
                {text("seoTitleAr", L("العنوان (عربي)", "Title (Arabic)"), { max: 70, hint: `${(v.seoTitleAr || "").length} / 70` })}
                {text("seoTitleEn", L("العنوان (إنجليزي)", "Title (English)"), { max: 70, hint: `${(v.seoTitleEn || "").length} / 70` })}
              </div>
              <div className="form-columns">
                {area("seoDescriptionAr", L("الوصف (عربي)", "Description (Arabic)"), 3, 200)}
                {area("seoDescriptionEn", L("الوصف (إنجليزي)", "Description (English)"), 3, 200)}
              </div>
            </>
          )}
          {tab === "social" && (
            <>
              <p className="settings-hint">{L("روابط https فقط، وعلى عنوان كل شبكة. تظهر في أسفل الموقع.", "https links only, on each network's own address. They show in the site footer.")}</p>
              <div className="form-columns">
                {TAB_FIELDS.social.map((k) => (
                  <React.Fragment key={k}>{text(k, SOCIAL_LABEL[k], { max: 300, input: { dir: "ltr", type: "url", inputMode: "url", placeholder: "https://" } })}</React.Fragment>
                ))}
              </div>
            </>
          )}
          {tab === "legal" && (
            <>
              <p className="settings-hint">{L("نص عادي. اترك سطرًا فارغًا بين الفقرات. لا يُسمح بـ HTML. اتركه فارغًا لعرض النص الحالي.", "Plain text. Leave a blank line between paragraphs. No HTML. Leave empty to show today's text.")}</p>
              <div className="form-columns">
                {area("legalTermsAr", L("الشروط (عربي)", "Terms (Arabic)"), 10, options.legalMax)}
                {area("legalTermsEn", L("الشروط (إنجليزي)", "Terms (English)"), 10, options.legalMax)}
              </div>
              <div className="form-columns">
                {area("legalPrivacyAr", L("الخصوصية (عربي)", "Privacy (Arabic)"), 10, options.legalMax)}
                {area("legalPrivacyEn", L("الخصوصية (إنجليزي)", "Privacy (English)"), 10, options.legalMax)}
              </div>
            </>
          )}
          {tab === "plans" && (
            <>
              <p className="settings-hint">
                {L(
                  "طول التجربة المجانية بالأيام (1 إلى 60). تعمل التجربة فقط عند تفعيل مفتاح plans.trial في صفحة الميزات. اتركه فارغًا لاستخدام 7 أيام.",
                  "Length of the free trial in days (1 to 60). The trial only works while the plans.trial flag is on in Feature flags. Leave empty for 7 days.",
                )}
              </p>
              {text("trialDays", L("أيام التجربة", "Trial days"), { max: 2, input: { inputMode: "numeric", dir: "ltr" } })}
            </>
          )}
          {tab === "banner" && (
            <>
              <label className="toggle-row">
                <input type="checkbox" id="f-bannerActive" checked={!!v.bannerActive} onChange={set("bannerActive")} />
                <span>
                  <strong>{L("إظهار الشريط", "Show the banner")}</strong>
                  <small>{L("يظهر أعلى كل صفحة عامة ضمن التواريخ أدناه.", "Shows at the top of every public page, within the dates below.")}</small>
                </span>
              </label>
              <div className="form-columns">
                {text("bannerTextAr", L("النص (عربي)", "Text (Arabic)"), { max: 300 })}
                {text("bannerTextEn", L("النص (إنجليزي)", "Text (English)"), { max: 300 })}
              </div>
              <div className="form-columns">
                {text("bannerLink", L("الرابط (اختياري)", "Link (optional)"), { max: 300, hint: L("https أو مسار داخلي مثل /pricing", "https, or a site path such as /pricing"), input: { dir: "ltr" } })}
                <Field id="f-bannerLevel" label={L("المستوى", "Level")} error={errFor("bannerLevel")}>
                  <select id="f-bannerLevel" value={v.bannerLevel || "info"} onChange={set("bannerLevel")}>
                    {options.levels.map((l) => (
                      <option key={l} value={l}>
                        {{ info: L("معلومة", "Info"), warning: L("تنبيه", "Warning"), success: L("نجاح", "Success") }[l]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="form-columns">
                <Field id="f-bannerStart" label={L("يبدأ (اختياري) · بتوقيتك المحلي", "Starts (optional) · your local time")} error={errFor("bannerStart")}>
                  <input id="f-bannerStart" type="datetime-local" value={toLocalInput(v.bannerStart)} onChange={(e) => setV((x) => ({ ...x, bannerStart: fromLocalInput(e.target.value) }))} />
                </Field>
                <Field id="f-bannerEnd" label={L("ينتهي (اختياري) · بتوقيتك المحلي", "Ends (optional) · your local time")} error={errFor("bannerEnd")}>
                  <input id="f-bannerEnd" type="datetime-local" value={toLocalInput(v.bannerEnd)} onChange={(e) => setV((x) => ({ ...x, bannerEnd: fromLocalInput(e.target.value) }))} />
                </Field>
              </div>
            </>
          )}
          <div>
            <button type="submit" className="button button-accent" disabled={busy || !dirty}>
              {busy ? L("جارٍ الحفظ…", "Saving…") : L("حفظ", "Save")}
            </button>
          </div>
        </form>
      </TabPanel>
    </div>
  );
}

export default function SettingsSection() {
  const { L, useData, Loadable, stateOf, useApp } = useKit();
  const { site } = useApp();
  const load = useData("/admin/settings", 0);
  const values = load.data?.values;
  // Text fields hold "" when unset so inputs stay controlled.
  const initial = values && Object.fromEntries(Object.entries(values).map(([k, x]) => [k, x ?? (k === "bannerActive" ? false : "")]));
  return (
    <Loadable {...stateOf(load)}>
      {initial ? <SettingsForm initial={initial} options={load.data.options} logoUrl={site?.logoUrl || ""} /> : <p>{L("جارٍ التحميل…", "Loading…")}</p>}
    </Loadable>
  );
}
