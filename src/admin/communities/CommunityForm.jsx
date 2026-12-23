/* eslint-disable react/prop-types */
// /admin/communities/new and /admin/communities/:id: create or edit a
// community, and (when editing) manage its roles on a second tab.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Empty, TabPanel } from "../../ui.jsx";
import { BackLink, resizeToDataUrl, useKit } from "./kit.jsx";
import RolesPanel from "./RolesPanel.jsx";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BLANK = { slug: "", nameAr: "", nameEn: "", descriptionAr: "", descriptionEn: "", rulesAr: "", rulesEn: "", accent: "", visibility: "public", coverAssetId: "" };

function Form({ existing, colors }) {
  const { L, api, Tabs, fail, celebrate, setToast } = useKit();
  const navigate = useNavigate();
  const [f, setF] = useState(() => ({ ...BLANK, accent: colors[0], ...(existing || {}), coverAssetId: existing?.coverAssetId || "" }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [coverUrl, setCoverUrl] = useState("");
  const [tab, setTab] = useState("details");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  function validate() {
    const e = {};
    if (!existing && !SLUG_RE.test(f.slug) ) e.slug = L("حروف إنجليزية صغيرة وأرقام وشرطات فقط.", "Lowercase letters, digits and dashes only.");
    if (!existing && !e.slug && (f.slug.length < 2 || f.slug.length > 64)) e.slug = L("من 2 إلى 64 حرفًا.", "2 to 64 characters.");
    if (f.nameAr.trim().length < 2) e.nameAr = L("حرفان على الأقل.", "At least 2 characters.");
    if (f.nameEn.trim().length < 2) e.nameEn = L("حرفان على الأقل.", "At least 2 characters.");
    if (!colors.includes(f.accent) && f.accent !== existing?.accent) e.accent = L("اختر لونًا.", "Pick a colour.");
    return e;
  }

  async function pickCover(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      if (!file.type.startsWith("image/")) throw new Error("unsupported_file_type");
      const r = await api("/media/images", { method: "POST", body: JSON.stringify({ image: await resizeToDataUrl(file, 1600) }) });
      setF((x) => ({ ...x, coverAssetId: r.id }));
      setCoverUrl(r.url);
    } catch (err) {
      setToast(
        {
          unsupported_file_type: L("نوع الملف غير مدعوم", "Unsupported file type"),
          invalid_image: L("تعذّر قراءة الصورة", "Could not read the image"),
        }[err.message] || err.message,
      );
    } finally {
      setUploading(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    const v = validate();
    setErrors(v);
    if (Object.keys(v).length) {
      document.getElementById(`comm-f-${Object.keys(v)[0]}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const body = {
        nameAr: f.nameAr.trim(),
        nameEn: f.nameEn.trim(),
        descriptionAr: f.descriptionAr,
        descriptionEn: f.descriptionEn,
        rulesAr: f.rulesAr,
        rulesEn: f.rulesEn,
        accent: f.accent,
        visibility: f.visibility,
        coverAssetId: f.coverAssetId || null,
      };
      if (existing) {
        await api(`/admin/communities/${existing.id}`, { method: "PATCH", body: JSON.stringify(body) });
        celebrate(L("حُفظت التغييرات", "Changes saved"));
      } else {
        const r = await api("/admin/communities", { method: "POST", body: JSON.stringify({ ...body, slug: f.slug.trim().toLowerCase() }) });
        celebrate(L("أُنشئ المجتمع", "Community created"));
        navigate(`/admin/communities/${r.item.id}`);
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  const err = (k) => (errors[k] ? <small id={`comm-e-${k}`} className="comm-error" role="alert">{errors[k]}</small> : null);
  const aria = (k) => ({ id: `comm-f-${k}`, "aria-invalid": errors[k] ? "true" : undefined, "aria-describedby": errors[k] ? `comm-e-${k}` : undefined });

  const details = (
    <form className="settings-form comm-form" onSubmit={submit} noValidate>
      <label>
        {L("المعرّف (slug)", "Slug")}
        <input {...aria("slug")} dir="ltr" value={f.slug} onChange={set("slug")} disabled={!!existing} maxLength={64} required autoComplete="off" />
        <small className="muted">
          {existing ? L("لا يمكن تغيير المعرّف بعد الإنشاء.", "The slug cannot change after creation.") : L("يظهر في الرابط /communities/slug", "Used in the address /communities/slug")}
        </small>
        {err("slug")}
      </label>
      <div className="form-columns">
        <label>
          {L("الاسم بالعربية", "Name (Arabic)")}
          <input {...aria("nameAr")} dir="rtl" lang="ar" value={f.nameAr} onChange={set("nameAr")} maxLength={80} required />
          {err("nameAr")}
        </label>
        <label>
          {L("الاسم بالإنجليزية", "Name (English)")}
          <input {...aria("nameEn")} dir="ltr" lang="en" value={f.nameEn} onChange={set("nameEn")} maxLength={80} required />
          {err("nameEn")}
        </label>
      </div>
      <div className="form-columns">
        <label>
          {L("الوصف بالعربية", "Description (Arabic)")}
          <textarea dir="rtl" lang="ar" value={f.descriptionAr} onChange={set("descriptionAr")} maxLength={600} />
        </label>
        <label>
          {L("الوصف بالإنجليزية", "Description (English)")}
          <textarea dir="ltr" lang="en" value={f.descriptionEn} onChange={set("descriptionEn")} maxLength={600} />
        </label>
      </div>
      <div className="form-columns">
        <label>
          {L("القواعد بالعربية", "Rules (Arabic)")}
          <textarea dir="rtl" lang="ar" value={f.rulesAr} onChange={set("rulesAr")} maxLength={4000} />
        </label>
        <label>
          {L("القواعد بالإنجليزية", "Rules (English)")}
          <textarea dir="ltr" lang="en" value={f.rulesEn} onChange={set("rulesEn")} maxLength={4000} />
        </label>
      </div>
      <fieldset className="comm-palette" aria-describedby={errors.accent ? "comm-e-accent" : undefined}>
        <legend>{L("لون المجتمع", "Colour")}</legend>
        <div>
          {[...new Set([...colors, ...(existing?.accent && !colors.includes(existing.accent) ? [existing.accent] : [])])].map((c) => (
            <label key={c} className="comm-swatch">
              <input type="radio" name="accent" value={c} checked={f.accent === c} onChange={set("accent")} aria-label={c} />
              <span style={{ background: c }} aria-hidden="true" />
            </label>
          ))}
        </div>
        {err("accent")}
      </fieldset>
      <label>
        {L("الظهور", "Visibility")}
        <select value={f.visibility} onChange={set("visibility")}>
          <option value="public">{L("عام: يراه الجميع", "Public: everyone can see it")}</option>
          <option value="private">{L("خاص: يراه أعضاؤه فقط", "Private: only its members see it")}</option>
        </select>
      </label>
      <div className="comm-cover">
        <label>
          {L("صورة الغلاف", "Cover image")}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={pickCover} disabled={uploading} />
        </label>
        <p className="muted">
          {uploading
            ? L("جارٍ الرفع…", "Uploading…")
            : f.coverAssetId
              ? L("الغلاف محدد.", "A cover is set.")
              : L("لم تُحدد صورة. الرفع يستخدم نفس مسار رفع صور الأعضاء.", "No cover. Uploads use the same flow as member images.")}
        </p>
        {coverUrl && <img src={coverUrl} alt="" className="comm-cover-preview" />}
        {f.coverAssetId && (
          <>
            <small dir="ltr" className="muted">
              {L("معرّف الصورة", "Media asset id")}: {f.coverAssetId}
            </small>
            <button type="button" className="button button-outline" onClick={() => { setF((x) => ({ ...x, coverAssetId: "" })); setCoverUrl(""); }}>
              {L("إزالة الغلاف", "Remove cover")}
            </button>
          </>
        )}
      </div>
      <div className="comm-actions">
        <button type="submit" className="button" disabled={busy || uploading}>
          {busy ? L("جارٍ الحفظ…", "Saving…") : existing ? L("حفظ", "Save") : L("إنشاء", "Create")}
        </button>
      </div>
    </form>
  );

  if (!existing) return details;
  return (
    <>
      <Tabs
        id="commedit"
        label={L("أقسام المجتمع", "Community sections")}
        tabs={[["details", L("التفاصيل", "Details")], ["roles", L("الأدوار", "Roles")]]}
        value={tab}
        onChange={setTab}
      />
      <TabPanel id="commedit" value={tab}>
        {tab === "details" ? details : <RolesPanel communityId={existing.id} />}
      </TabPanel>
    </>
  );
}

export default function CommunityForm() {
  const { id } = useParams();
  const { L, useData, Loadable, stateOf } = useKit();
  const list = useData("/admin/communities");
  const existing = id ? (list.data?.items || []).find((c) => c.id === id) : null;
  return (
    <div className="comm-admin">
      <BackLink to="/admin/communities">{L("العودة إلى المجتمعات", "Back to communities")}</BackLink>
      <Loadable {...stateOf(list)}>
        {id && !existing ? (
          <Empty title={L("المجتمع غير موجود", "Community not found")} />
        ) : (
          <>
            <h2 className="comm-title" dir="auto">
              {existing ? L(existing.nameAr, existing.nameEn) : L("مجتمع جديد", "New community")}
            </h2>
            <Form key={existing?.id || "new"} existing={existing} colors={list.data?.colors || []} />
          </>
        )}
      </Loadable>
    </div>
  );
}
