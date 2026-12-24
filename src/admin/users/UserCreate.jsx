// /admin/users/new: create an account. The admin never types a password; the
// server mails a one-time set-password link (24 hours).
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { adminDeps } from "../bridge.js";
import { useToast } from "../../ui.jsx";
import { UsersTrail } from "./UsersTrail.jsx";
import { ROLES, STAFF_ROLES, PERSONAS, roleLabel, personaLabel, statusLabel, errMsg } from "./text.js";
import "./users.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9_]{3,30}$/;
const PHONE_RE = /^\+?[0-9 ()-]{6,20}$/;
const BLANK = { name: "", username: "", email: "", phone: "", role: "member", persona: "launchpad", language: "ar", plan: "", emailVerified: false, status: "active", note: "" };

export default function UserCreate() {
  const { useApp, useText, useData, api, Loadable, stateOf } = adminDeps();
  const { user: viewer, lang } = useApp();
  const [, L] = useText();
  const toast = useToast();
  const isSuper = viewer.role === "super_admin";
  const [f, setF] = useState(BLANK);
  const [communities, setCommunities] = useState([]);
  const [tags, setTags] = useState([]);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const firstError = useRef(null);
  // After a failed check, focus moves to the first field with a problem.
  useEffect(() => {
    if (Object.keys(errors).length) firstError.current?.querySelector("[aria-invalid='true']")?.focus();
  }, [errors]);
  const comm = useData("/admin/communities");
  const plans = useData("/admin/plans");
  const tagData = useData("/admin/tags");
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const toggle = (list, setList, v) => setList(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  function validate() {
    const e = {};
    if (f.name.trim().length < 2) e.name = L("اكتب اسمًا من حرفين على الأقل.", "Enter a name of at least 2 characters.");
    if (!EMAIL_RE.test(f.email.trim())) e.email = L("اكتب بريدًا إلكترونيًا صحيحًا.", "Enter a valid email address.");
    if (f.username.trim() && !USERNAME_RE.test(f.username.trim().toLowerCase())) e.username = L("3 إلى 30 حرفًا إنجليزيًا صغيرًا أو أرقامًا أو _.", "3 to 30 lowercase letters, digits or _.");
    if (f.phone.trim() && !PHONE_RE.test(f.phone.trim())) e.phone = L("رقم الهاتف غير صحيح.", "The phone number is not valid.");
    return e;
  }
  const errFields = { invalid_name: "name", invalid_email: "email", email_taken: "email", invalid_username: "username", username_taken: "username", invalid_phone: "phone" };

  async function submit(ev) {
    ev.preventDefault();
    if (busy) return;
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      return;
    }
    setBusy(true);
    const body = {
      name: f.name.trim(),
      email: f.email.trim(),
      role: f.role,
      persona: f.persona,
      language: f.language,
      status: f.status,
      emailVerified: f.emailVerified,
      communities,
      tags,
    };
    if (f.username.trim()) body.username = f.username.trim();
    if (f.phone.trim()) body.phone = f.phone.trim();
    if (f.plan) body.plan = f.plan;
    if (f.note.trim()) body.note = f.note.trim();
    try {
      const r = await api("/admin/users", { method: "POST", body: JSON.stringify(body) });
      setDone(r);
      toast.show({ kind: "success", text: L("أُنشئ الحساب.", "Account created.") });
    } catch (err) {
      const field = errFields[err.message];
      const text = errMsg(err.message, L, lang);
      if (field) {
        setErrors({ [field]: text });
      } else toast.show({ kind: "error", text });
    } finally {
      setBusy(false);
    }
  }

  const field = (key, label, props = {}) => (
    <label>
      {label}
      <input
        value={f[key]}
        onChange={set(key)}
        aria-invalid={errors[key] ? "true" : undefined}
        aria-describedby={errors[key] ? `uc-${key}-err` : undefined}
        {...props}
      />
      {errors[key] && (
        <span id={`uc-${key}-err`} className="au-fielderr" role="alert">
          {errors[key]}
        </span>
      )}
    </label>
  );

  if (done)
    return (
      <div className="au-panel">
        <UsersTrail current={L("تم الإنشاء", "Created")} />
        <div className="au-notice au-notice-ok" role="status" data-testid="create-result">
          <h2>{L("أُنشئ الحساب", "Account created")}</h2>
          <p>
            {done.inviteSent
              ? L("أُرسل إلى بريد المستخدم رابط لتعيين كلمة المرور. صالح 24 ساعة ويُستخدم مرة واحدة.", "A one-time set-password link was emailed to the user. It is valid for 24 hours and works once.")
              : L("لم يُرسل رابط لأن الحساب موقوف. أعد تفعيله ثم أرسل رابط إعادة كلمة المرور من صفحة المستخدم.", "No link was sent because the account is suspended. Reinstate it, then send a reset link from the user page.")}
          </p>
        </div>
        <div className="au-actions">
          <Link className="button button-accent" to={`/admin/users/${done.user.id}`}>
            {L("فتح صفحة المستخدم", "Open user page")}
          </Link>
          <button
            type="button"
            className="button button-outline"
            onClick={() => {
              setDone(null);
              setF(BLANK);
              setCommunities([]);
              setTags([]);
            }}
          >
            {L("إضافة مستخدم آخر", "Add another user")}
          </button>
          <Link className="button button-outline" to="/admin/users">
            {L("العودة إلى المستخدمين", "Back to users")}
          </Link>
        </div>
      </div>
    );

  return (
    <div className="au-panel">
      <UsersTrail current={L("إضافة مستخدم", "Add user")} />
      <h2>{L("إضافة مستخدم", "Add user")}</h2>
      <p className="au-notice">
        {L(
          "لا تكتب كلمة مرور. سنرسل إلى بريد المستخدم رابطًا لمرة واحدة لتعيين كلمة المرور (صالح 24 ساعة).",
          "You do not set a password. We email the user a one-time link to set it (valid for 24 hours).",
        )}
      </p>
      <form className="au-form" onSubmit={submit} noValidate ref={firstError}>
        <div className="au-grid">
          {field("name", L("الاسم الكامل", "Full name"), { required: true, maxLength: 100, autoComplete: "off" })}
          {field("username", L("اسم المستخدم (اختياري)", "Username (optional)"), { maxLength: 30, dir: "ltr", autoComplete: "off" })}
          {field("email", L("البريد الإلكتروني", "Email"), { type: "email", required: true, maxLength: 254, dir: "ltr", autoComplete: "off" })}
          {field("phone", L("الهاتف (اختياري)", "Phone (optional)"), { type: "tel", maxLength: 20, dir: "ltr", autoComplete: "off" })}
          <label>
            {L("الدور", "Role")}
            <select value={f.role} onChange={set("role")}>
              {ROLES.map((r) => (
                <option key={r} value={r} disabled={STAFF_ROLES.includes(r) && !isSuper}>
                  {roleLabel(r, L)}
                </option>
              ))}
            </select>
            {!isSuper && <small className="au-help">{L("أدوار الطاقم يمنحها المدير العام فقط.", "Only a super admin can grant staff roles.")}</small>}
          </label>
          <label>
            {L("المسار", "Persona")}
            <select value={f.persona} onChange={set("persona")}>
              {PERSONAS.map((p) => (
                <option key={p} value={p}>
                  {personaLabel(p, L)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("اللغة", "Language")}
            <select value={f.language} onChange={set("language")}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </label>
          <label>
            {L("الحالة", "Status")}
            <select value={f.status} onChange={set("status")}>
              <option value="active">{statusLabel("active", L)}</option>
              <option value="suspended">{statusLabel("suspended", L)}</option>
            </select>
          </label>
          <label>
            {L("الخطة", "Plan")}
            <select value={f.plan} onChange={set("plan")}>
              <option value="">{L("بدون خطة", "No plan")}</option>
              {(plans.data?.items || [])
                .filter((p) => p.active && p.priceSet)
                .map((p) => (
                  <option key={p.code} value={p.code}>
                    {(lang === "ar" ? p.nameAr : p.nameEn) || p.code}
                  </option>
                ))}
            </select>
          </label>
          <label className="au-check">
            <input type="checkbox" checked={f.emailVerified} onChange={set("emailVerified")} />
            {L("اعتبر البريد موثّقًا", "Mark the email as verified")}
          </label>
          <label className="au-wide">
            {L("ملاحظة داخلية (اختياري)", "Internal note (optional)")}
            <textarea value={f.note} onChange={set("note")} maxLength={2000} rows={3} />
          </label>
        </div>

        <fieldset className="au-wide">
          <legend>{L("المجتمعات للانضمام إليها", "Communities to join")}</legend>
          <Loadable {...stateOf(comm)}>
            {(comm.data?.items || []).filter((c) => !c.archivedAt).length === 0 ? (
              <p className="au-help">{L("لا توجد مجتمعات.", "There are no communities.")}</p>
            ) : (
              <div className="au-tags">
                {(comm.data?.items || [])
                  .filter((c) => !c.archivedAt)
                  .map((c) => (
                    <label className="au-check" key={c.id}>
                      <input type="checkbox" checked={communities.includes(c.slug)} onChange={() => toggle(communities, setCommunities, c.slug)} />
                      {lang === "ar" ? c.nameAr : c.nameEn}
                    </label>
                  ))}
              </div>
            )}
          </Loadable>
        </fieldset>

        <fieldset className="au-wide">
          <legend>{L("الوسوم", "Tags")}</legend>
          <Loadable {...stateOf(tagData)}>
            {(tagData.data?.items || []).length === 0 ? (
              <p className="au-help">{L("لا توجد وسوم بعد.", "There are no tags yet.")}</p>
            ) : (
              <div className="au-tags">
                {(tagData.data?.items || []).map((t) => (
                  <label className="au-check" key={t.id}>
                    <input type="checkbox" checked={tags.includes(t.id)} onChange={() => toggle(tags, setTags, t.id)} />
                    {t.name}
                  </label>
                ))}
              </div>
            )}
          </Loadable>
        </fieldset>

        <div className="au-actions">
          <button type="submit" className="button button-accent" disabled={busy} aria-busy={busy}>
            {busy ? L("جارٍ الإنشاء…", "Creating…") : L("إنشاء وإرسال الدعوة", "Create and send invite")}
          </button>
          <Link className="button button-outline" to="/admin/users">
            {L("إلغاء", "Cancel")}
          </Link>
        </div>
      </form>
    </div>
  );
}
