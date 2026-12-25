/* eslint-disable react/prop-types */
// /admin/growth/content/:type/new and /admin/growth/content/:type/:id: create or edit a program,
// room, partner, offer or perk. Programs, rooms and partners also have an image (uploaded through
// the existing member-image flow, with alt text in both languages) and a published switch.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Empty } from "../../ui.jsx";
import { BackLink, resizeToDataUrl, useKit } from "../communities/kit.jsx";
import { BLANK, CMS_TYPES, FIELDS, FLAGS, TYPES, TYPE_LABEL, TYPE_ONE, errorText, toBody, toForm, validate } from "./fields.js";

const LIST = "/admin/growth/content";

function Form({ type, existing }) {
  const { L, api, lang, fail, celebrate, setToast } = useKit();
  const navigate = useNavigate();
  const creating = !existing;
  const isCms = CMS_TYPES.includes(type);
  const [f, setF] = useState(() => (existing ? toForm(type, existing) : { ...BLANK[type], ...(isCms ? { imageAssetId: "", imageAltAr: "", imageAltEn: "", published: false } : {}) }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [imageUrl, setImageUrl] = useState(existing?.image?.url || "");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const fid = (k) => `cms-f-${k}`;

  async function pickImage(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      if (!file.type.startsWith("image/")) throw new Error("unsupported_file_type");
      const r = await api("/media/images", { method: "POST", body: JSON.stringify({ image: await resizeToDataUrl(file, 1600) }) });
      setF((x) => ({ ...x, imageAssetId: r.id }));
      setImageUrl(r.url);
    } catch (err) {
      setToast({ unsupported_file_type: L("نوع الملف غير مدعوم", "Unsupported file type"), invalid_image: L("تعذّر قراءة الصورة", "Could not read the image") }[err.message] || err.message);
    } finally {
      setUploading(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    const v = validate(type, f, creating, L);
    setErrors(v);
    if (Object.keys(v).length) {
      document.getElementById(fid(Object.keys(v)[0]))?.focus();
      return;
    }
    setBusy(true);
    try {
      const body = toBody(type, f, creating);
      const base = isCms ? `/admin/cms/${type}` : `/admin/${type}`;
      if (creating) {
        await api(base, { method: "POST", body: JSON.stringify(body) });
        celebrate(L("تم الإنشاء", "Created"));
      } else {
        // Perks are edited with PUT (PATCH keeps its quick toggles); the others with PATCH.
        await api(`${base}/${existing.id}`, { method: type === "perks" ? "PUT" : "PATCH", body: JSON.stringify(body) });
        celebrate(L("حُفظت التغييرات", "Changes saved"));
      }
      navigate(type === "programs" ? LIST : `${LIST}?type=${type}`);
    } catch (err) {
      if (err.message === "slug_taken") setErrors({ slug: errorText(err, lang) });
      else fail(Object.assign(err, { message: errorText(err, lang) }));
    } finally {
      setBusy(false);
    }
  }

  const err = (k) => (errors[k] ? <small id={`cms-e-${k}`} className="comm-error" role="alert">{errors[k]}</small> : null);
  const aria = (k) => ({ id: fid(k), "aria-invalid": errors[k] ? "true" : undefined, "aria-describedby": errors[k] ? `cms-e-${k}` : undefined });
  const dirOf = (d) => (d.dir === "ar" ? { dir: "rtl", lang: "ar" } : d.dir === "en" ? { dir: "ltr", lang: "en" } : {});

  function field(d) {
    if (d.key === "slug" && !creating) return null;
    const label = L(d.ar, d.en);
    const common = { ...aria(d.key), ...dirOf(d), value: f[d.key] ?? "", onChange: set(d.key) };
    let input;
    if (d.kind === "area") input = <textarea {...common} maxLength={d.max} rows={d.tall ? 8 : 4} />;
    else if (d.kind === "select")
      input = (
        <select {...common}>
          {d.options.map((o) => (
            <option key={o} value={o}>
              {o || L("بدون", "None")}
            </option>
          ))}
        </select>
      );
    else if (d.kind === "int") input = <input {...common} type="number" inputMode="numeric" min={d.min ?? 0} max={d.max} dir="ltr" />;
    else if (d.kind === "date") input = <input {...common} type="datetime-local" dir="ltr" />;
    else if (d.kind === "slug") input = <input {...common} dir="ltr" maxLength={64} autoComplete="off" required />;
    else if (d.kind === "url") input = <input {...common} type="url" dir="ltr" maxLength={d.max} placeholder="https://" />;
    else input = <input {...common} maxLength={d.max} required={!!d.req} />;
    return (
      <label key={d.key} className={d.kind === "area" && d.tall ? "cms-wide" : undefined}>
        {label}
        {input}
        {d.kind === "slug" && <small className="muted">{L("لا يمكن تغيير المعرّف بعد الإنشاء. يظهر في الرابط.", "The slug cannot change after creation. It appears in the address.")}</small>}
        {err(d.key)}
      </label>
    );
  }

  return (
    <form className="settings-form comm-form" onSubmit={submit} noValidate data-testid="content-form">
      <div className="form-columns">{FIELDS[type].map(field)}</div>
      {(FLAGS[type] || []).map((d) => (
        <label key={d.key} className="toggle-inline">
          <input type="checkbox" checked={!!f[d.key]} onChange={set(d.key)} /> {L(d.ar, d.en)}
        </label>
      ))}
      {isCms && (
        <fieldset className="comm-cover">
          <legend>{L("الصورة", "Image")}</legend>
          <label>
            {L("رفع صورة", "Upload an image")}
            <input id={fid("imageFile")} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={pickImage} disabled={uploading} />
          </label>
          <p className="muted">{uploading ? L("جارٍ الرفع…", "Uploading…") : f.imageAssetId ? L("الصورة محددة.", "An image is set.") : L("لا توجد صورة. الرفع يستخدم نفس مسار رفع صور الأعضاء.", "No image. Uploads use the same flow as member images.")}</p>
          {imageUrl && <img src={imageUrl} alt="" className="comm-cover-preview" />}
          <div className="form-columns">
            <label>
              {L("وصف الصورة بالعربية", "Image description (Arabic)")}
              <input {...aria("imageAltAr")} dir="rtl" lang="ar" maxLength={200} value={f.imageAltAr} onChange={set("imageAltAr")} />
              {err("imageAltAr")}
            </label>
            <label>
              {L("وصف الصورة بالإنجليزية", "Image description (English)")}
              <input {...aria("imageAltEn")} dir="ltr" lang="en" maxLength={200} value={f.imageAltEn} onChange={set("imageAltEn")} />
              {err("imageAltEn")}
            </label>
          </div>
          {f.imageAssetId && (
            <button type="button" className="button button-outline" onClick={() => { setF((x) => ({ ...x, imageAssetId: "", imageAltAr: "", imageAltEn: "" })); setImageUrl(""); }}>
              {L("إزالة الصورة", "Remove image")}
            </button>
          )}
        </fieldset>
      )}
      {isCms && (
        <label className="toggle-inline">
          <input id={fid("published")} type="checkbox" checked={!!f.published} onChange={set("published")} /> {L("منشور (يراه الزوار)", "Published (visitors can see it)")}
        </label>
      )}
      <div className="comm-actions">
        <button type="submit" className="button" disabled={busy || uploading}>
          {busy ? L("جارٍ الحفظ…", "Saving…") : creating ? L("إنشاء", "Create") : L("حفظ", "Save")}
        </button>
      </div>
    </form>
  );
}

export default function ContentForm() {
  const { type: raw, id } = useParams();
  const type = TYPES.includes(raw) ? raw : null;
  const { L, useData, Loadable, stateOf } = useKit();
  const isCms = CMS_TYPES.includes(type);
  // Offers and perks have a list endpoint only; the one row is picked from it.
  const url = !type || !id ? null : isCms ? `/admin/cms/${type}/${id}` : `/admin/${type}`;
  const q = useData(url || "", 0, !!url);
  const existing = !id ? null : isCms ? q.data?.item : (q.data?.items || []).find((x) => x.id === id);
  if (!type || (type === "offers" && !id)) return <Empty title={L("غير موجود", "Not found")} />;
  return (
    <div className="comm-admin">
      <BackLink to={type === "programs" ? LIST : `${LIST}?type=${type}`}>{L("العودة إلى القائمة", "Back to the list")}</BackLink>
      <Loadable {...(id ? stateOf(q) : { loading: false, error: "" })}>
        {id && !existing ? (
          <Empty title={L("غير موجود", "Not found")} />
        ) : (
          <>
            <h2 className="comm-title" dir="auto">
              {existing ? (type === "offers" ? existing.title : L(existing.titleAr || "", existing.titleEn || "")) : L(`${TYPE_ONE[type][0]} جديد`, `New ${TYPE_ONE[type][1]}`)}
            </h2>
            <Form key={existing?.id || "new"} type={type} existing={existing} />
          </>
        )}
      </Loadable>
      <span className="sr-only">{L(...TYPE_LABEL[type])}</span>
    </div>
  );
}
