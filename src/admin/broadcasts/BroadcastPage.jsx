/* eslint-disable react/prop-types */
// /admin/growth/broadcasts/new and /admin/growth/broadcasts/:id.
// A draft opens in the composer (text, segment builder with a live count and a
// 20-member anonymised preview, test to me, send now, schedule). Any other
// status opens the detail view with progress and the audit trail.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useBc, errorText, BackLink, ConfirmDialog, StatusChip, channelName, fmtWhen, fmtNum, normDigits, actionName, BASE } from "./kit.jsx";
import { roleLabel, personaLabel } from "../users/text.js";

// "1 member", "2 members" and the Arabic plural forms.
function members(L, n, fmt) {
  const c = Number(n) || 0;
  const ar = c === 1 ? "عضو واحد" : c === 2 ? "عضوين" : c >= 3 && c <= 10 ? `${fmt(c)} أعضاء` : `${fmt(c)} عضوًا`;
  return L(ar, c === 1 ? "1 member" : `${fmt(c)} members`);
}

const BLANK = {
  channel: "in_app", templateId: "", subjectAr: "", subjectEn: "", bodyAr: "", bodyEn: "",
  segment: { role: "", plan: "", persona: "", community: "", verified: "", joinFrom: "", joinTo: "", tags: [] },
};
const ROLES = ["member", "moderator", "admin", "super_admin"];
const PERSONAS = ["launchpad", "freelancespace", "hrconnect", "studentzone"];

// The segment as the API wants it: blank fields left out.
function cleanSegment(s) {
  const out = {};
  for (const k of ["role", "plan", "persona", "community", "joinFrom", "joinTo"]) if (s[k]) out[k] = s[k];
  if (s.verified !== "") out.verified = s.verified === "true";
  if (s.tags?.length) out.tags = s.tags;
  return out;
}
const fromRow = (b) => ({
  channel: b.channel, templateId: b.templateId || "", subjectAr: b.subjectAr, subjectEn: b.subjectEn, bodyAr: b.bodyAr, bodyEn: b.bodyEn,
  segment: {
    role: b.segment.role || "", plan: b.segment.plan || "", persona: b.segment.persona || "", community: b.segment.community || "",
    verified: b.segment.verified === undefined ? "" : String(b.segment.verified), joinFrom: b.segment.joinFrom || "", joinTo: b.segment.joinTo || "",
    tags: b.segment.tags || [],
  },
});

export default function BroadcastPage() {
  const { id } = useParams();
  const { L, useData, Loadable, stateOf } = useBc();
  const [refresh, setRefresh] = useState(0);
  const row = useData(id ? `/admin/broadcasts/${id}` : null, refresh, !!id);
  if (!id) return <Composer />;
  return (
    <div className="bc-page comm-admin">
      <BackLink to={BASE}>{L("العودة إلى الرسائل الجماعية", "Back to broadcasts")}</BackLink>
      <Loadable {...stateOf(row)}>
        {row.data && (row.data.status === "draft" ? <Composer existing={row.data} onDone={() => setRefresh((n) => n + 1)} /> : <Detail data={row.data} reload={() => setRefresh((n) => n + 1)} />)}
      </Loadable>
    </div>
  );
}

function Composer({ existing, onDone }) {
  const { L, api, useData, setToast, celebrate, fail } = useBc();
  const navigate = useNavigate();
  const [form, setForm] = useState(existing ? fromRow(existing) : BLANK);
  const [savedId, setSavedId] = useState(existing?.id || null);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(null);
  const [countErr, setCountErr] = useState(false);
  const [preview, setPreview] = useState(null);
  const [dialog, setDialog] = useState(null); // "send" | "schedule"
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const [when, setWhen] = useState("");
  const [dlgErr, setDlgErr] = useState("");
  const [dlgField, setDlgField] = useState(null); // "typed" | "when" | "reason": the input the dialog error is about
  const [fieldErr, setFieldErr] = useState(null); // { fields: [form keys], text } from the server
  const [tick, setTick] = useState(0);
  const focusLater = (id) => setTimeout(() => document.getElementById(id)?.focus(), 0);

  const cfg = useData("/admin/broadcasts/config", tick).data;
  const templates = useData("/admin/broadcast-templates").data?.items || [];
  const plans = useData("/admin/plans").data?.items || [];
  const communities = useData("/admin/communities").data?.items || [];
  const tags = useData("/admin/tags").data?.items || [];
  const pending = useData(savedId ? "/admin/approvals?status=pending" : null, tick, !!savedId).data?.items || [];
  const approved = useData(savedId ? "/admin/approvals?status=approved" : null, tick, !!savedId).data?.items || [];
  const mine = (list) => list.filter((a) => a.action === "send_broadcast" && a.targetId === savedId);
  const grant = mine(approved).find((a) => !a.payload?.usedAt);
  const waiting = mine(pending)[0];

  const set = (k) => (e) => {
    setFieldErr(null);
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };
  // Props that tie a text field to the server's complaint about it.
  const fieldProps = (k) => (fieldErr?.fields.includes(k) ? { "aria-invalid": true, "aria-describedby": "bc-field-err" } : {});
  const setSeg = (k) => (e) => setForm((f) => ({ ...f, segment: { ...f.segment, [k]: e.target.value } }));
  const seg = useMemo(() => JSON.stringify(cleanSegment(form.segment)), [form.segment]);

  // Live count: asks the server when the filters stop changing.
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api("/admin/broadcasts/segment/count", { method: "POST", body: JSON.stringify({ segment: JSON.parse(seg) }) })
        .then((r) => live && (setCountErr(false), setCount(r.count)))
        .catch(() => live && (setCount(null), setCountErr(true)));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [seg, api]);

  const emailOff = cfg && !cfg.emailEnabled;
  const threshold = cfg?.approvalThreshold || 500;
  // The threshold applies to the day's total (what is already counted today plus this one).
  const needsApproval = count !== null && count + (cfg?.usedToday || 0) > threshold;

  function applyTemplate(tid) {
    const t = templates.find((x) => x.id === tid);
    setForm((f) => (t ? { ...f, templateId: tid, subjectAr: t.subjectAr, subjectEn: t.subjectEn, bodyAr: t.bodyAr, bodyEn: t.bodyEn } : { ...f, templateId: "" }));
  }

  // Creates or updates the draft; returns its id.
  async function save({ quiet } = {}) {
    const payload = {
      channel: form.channel, subjectAr: form.subjectAr, subjectEn: form.subjectEn, bodyAr: form.bodyAr, bodyEn: form.bodyEn,
      segment: JSON.parse(seg),
    };
    if (savedId) {
      await api(`/admin/broadcasts/${savedId}`, { method: "PATCH", body: JSON.stringify(payload) });
      if (!quiet) celebrate(L("حُفظت المسودة", "Draft saved"));
      return savedId;
    }
    const made = await api("/admin/broadcasts", { method: "POST", body: JSON.stringify({ ...payload, templateId: form.templateId || undefined }) });
    setSavedId(made.id);
    if (!quiet) {
      celebrate(L("حُفظت المسودة", "Draft saved"));
      navigate(`${BASE}/${made.id}`, { replace: true });
    }
    return made.id;
  }
  const guard = (fn) => async () => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      const fields = e?.message === "invalid_body" ? ["bodyAr", "bodyEn"] : e?.message === "invalid_subject" ? ["subjectAr", "subjectEn"] : null;
      if (fields) {
        setFieldErr({ fields, text: errorText(L, e.message) });
        focusLater(fields[0] === "bodyAr" ? "bc-body-ar" : "bc-subject-ar");
      }
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const onSave = guard(() => save());
  const onTest = guard(async () => {
    const bid = await save({ quiet: true });
    await api(`/admin/broadcasts/${bid}/test`, { method: "POST", body: "{}" });
    celebrate(form.channel === "email" ? L("أُرسل اختبار إلى بريدك", "Test email sent to you") : L("أُرسل اختبار إلى إشعاراتك", "Test sent to your notifications"));
  });
  const onPreview = guard(async () => setPreview(await api("/admin/broadcasts/segment/preview", { method: "POST", body: JSON.stringify({ segment: JSON.parse(seg) }) })));

  function open(kind) {
    setDialog(kind);
    setTyped("");
    setReason("");
    setDlgErr("");
    setWhen("");
  }
  const FIELD_FOR = { confirm_count_mismatch: "typed", invalid_schedule: "when", reason_required: "reason" };
  function dlgFail(field, code, text) {
    setDlgField(field);
    setDlgErr(text || errorText(L, code));
    if (field) focusLater(`bc-${field}`);
  }
  async function confirm() {
    setDlgErr("");
    setDlgField(null);
    // Invalid input is not "busy": say what is missing and move focus to it.
    if (!typedOk) return dlgFail("typed", "typed_count_required");
    if (dialog === "schedule" && !when) return dlgFail("when", "schedule_time_required");
    if (!reasonOk) return dlgFail("reason", "reason_required");
    setBusy(true);
    try {
      const bid = await save({ quiet: true });
      const body = { confirmCount: Number(normDigits(typed)) };
      if (dialog === "schedule") body.scheduledAt = new Date(when).toISOString();
      if (grant) body.approvalId = grant.id;
      else if (needsApproval) body.reason = reason;
      const r = await api(`/admin/broadcasts/${bid}/${dialog}`, { method: "POST", body: JSON.stringify(body) });
      setDialog(null);
      if (!["scheduled", "sending", "sent"].includes(r.status)) {
        // Approval requested (the approvals module answers 201 "pending"): nothing sent yet.
        setToast(L("أُرسل طلب الموافقة. يحتاج مديرًا آخر ليوافق عليه في صفحة الموافقات.", "Approval requested. A second admin must approve it on the Approvals page."));
        setTick((n) => n + 1);
      } else {
        celebrate(dialog === "schedule" ? L("جُدولت الرسالة", "Broadcast scheduled") : L("بدأ الإرسال", "Broadcast sent"));
        if (existing && onDone) onDone();
        else navigate(`${BASE}/${bid}`, { replace: true });
      }
    } catch (e) {
      if (e.message === "confirm_count_mismatch" && e.body?.count !== undefined) setCount(e.body.count);
      dlgFail(FIELD_FOR[e?.message] || null, e?.message, e.message === "daily_cap_exceeded" && e.body ? L(`تجاوز الحد اليومي (${n(e.body.cap)}، المستخدم ${n(e.body.used)}).`, `This goes over the daily limit (${n(e.body.cap)}; ${n(e.body.used)} used).`) : undefined);
    } finally {
      setBusy(false);
    }
  }

  const hasBody = !!(form.bodyAr.trim() || form.bodyEn.trim());
  const emailBlocked = form.channel === "email" && emailOff;
  // Why the actions are off, in words (also read out through aria-describedby).
  const testWhy = !hasBody ? L("اكتب نص الرسالة أولًا.", "Write the message text first.") : emailBlocked ? L("إرسال البريد متوقف. اطلب من المالك تفعيل إرسال البريد.", "Email sending is off. Ask the owner to enable email sending.") : "";
  const sendWhy = testWhy || (count === null && !countErr ? L("جارٍ حساب المستلمين…", "Counting recipients…") : count === 0 ? L("لا يوجد أعضاء في هذه الشريحة.", "No members match this segment.") : countErr ? L("تعذر حساب المستلمين.", "Recipients could not be counted.") : "");
  const typedOk = count !== null && normDigits(typed) === String(count);
  const reasonOk = !needsApproval || grant || reason.trim().length >= 10;
  const n = (v) => fmtNum(v);

  return (
    <div className="bc-page comm-admin">
      {!existing && <BackLink to={BASE}>{L("العودة إلى الرسائل الجماعية", "Back to broadcasts")}</BackLink>}
      <form className="settings-form comm-form bc-card" onSubmit={(e) => e.preventDefault()} aria-label={L("محتوى الرسالة", "Message")}>
        <h2>{L("الرسالة", "Message")}</h2>
        <fieldset className="bc-tags">
          <legend>{L("القناة", "Channel")}</legend>
          <label>
            <input type="radio" name="bc-channel" checked={form.channel === "in_app"} onChange={() => setForm((f) => ({ ...f, channel: "in_app" }))} /> {L("داخل التطبيق", "In-app")}
          </label>
          <label>
            <input type="radio" name="bc-channel" disabled={emailOff} checked={form.channel === "email"} onChange={() => setForm((f) => ({ ...f, channel: "email" }))} /> {L("البريد الإلكتروني", "Email")}
          </label>
        </fieldset>
        {emailOff && (
          <p className="bc-note bc-warn" id="bc-email-off">
            {L("قناة البريد معطلة. اطلب من المالك تفعيل إرسال البريد.", "Email is disabled. Ask the owner to enable email sending.")}
          </p>
        )}
        <label>
          {L("القالب", "Template")}
          <select value={form.templateId} onChange={(e) => applyTemplate(e.target.value)}>
            <option value="">{L("بدون قالب (نص مباشر)", "No template (write below)")}</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <p className="bc-note">{L("نص عادي بلا HTML. العنصر النائب الوحيد: {{name}} (اسم العضو).", "Plain text, no HTML. The only placeholder is {{name}} (the member's name).")}</p>
        <div className="bc-grid">
          <label>
            {L("العنوان (عربي)", "Subject (Arabic)")}
            <input id="bc-subject-ar" value={form.subjectAr} onChange={set("subjectAr")} maxLength={200} dir="rtl" {...fieldProps("subjectAr")} />
          </label>
          <label>
            {L("العنوان (إنجليزي)", "Subject (English)")}
            <input id="bc-subject-en" value={form.subjectEn} onChange={set("subjectEn")} maxLength={200} dir="ltr" {...fieldProps("subjectEn")} />
          </label>
          <label>
            {L("النص (عربي)", "Body (Arabic)")}
            <textarea id="bc-body-ar" rows={5} value={form.bodyAr} onChange={set("bodyAr")} maxLength={2000} dir="rtl" {...fieldProps("bodyAr")} />
          </label>
          <label>
            {L("النص (إنجليزي)", "Body (English)")}
            <textarea id="bc-body-en" rows={5} value={form.bodyEn} onChange={set("bodyEn")} maxLength={2000} dir="ltr" {...fieldProps("bodyEn")} />
          </label>
        </div>
        {fieldErr && (
          <p role="alert" id="bc-field-err" className="bc-error">
            {fieldErr.text}
          </p>
        )}
      </form>

      <form className="settings-form comm-form bc-card" onSubmit={(e) => e.preventDefault()} aria-label={L("الشريحة", "Segment")}>
        <h2>{L("الشريحة", "Segment")}</h2>
        <p className="bc-note">{L("الأعضاء النشطون فقط (المعلّقون والمحظورون والمحذوفون خارج الشريحة).", "Active members only (suspended, banned and deleted accounts are never included).")}</p>
        <div className="bc-grid">
          <label>
            {L("الدور", "Role")}
            <select value={form.segment.role} onChange={setSeg("role")}>
              <option value="">{L("الكل", "Any")}</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r, L)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("الخطة", "Plan")}
            <select value={form.segment.plan} onChange={setSeg("plan")}>
              <option value="">{L("الكل", "Any")}</option>
              {plans.map((p) => (
                <option key={p.code} value={p.code}>
                  {L(p.nameAr, p.nameEn)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("الشخصية", "Persona")}
            <select value={form.segment.persona} onChange={setSeg("persona")}>
              <option value="">{L("الكل", "Any")}</option>
              {PERSONAS.map((p) => (
                <option key={p} value={p}>
                  {personaLabel(p, L)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("المجتمع", "Community")}
            <select value={form.segment.community} onChange={setSeg("community")}>
              <option value="">{L("الكل", "Any")}</option>
              {communities.map((c) => (
                <option key={c.id} value={c.slug}>
                  {L(c.nameAr, c.nameEn)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("البريد موثّق", "Email verified")}
            <select value={form.segment.verified} onChange={setSeg("verified")}>
              <option value="">{L("الكل", "Any")}</option>
              <option value="true">{L("نعم", "Yes")}</option>
              <option value="false">{L("لا", "No")}</option>
            </select>
          </label>
          <label>
            {L("انضم من", "Joined from")}
            <input type="date" value={form.segment.joinFrom} onChange={setSeg("joinFrom")} />
          </label>
          <label>
            {L("انضم حتى", "Joined until")}
            <input type="date" value={form.segment.joinTo} onChange={setSeg("joinTo")} />
          </label>
        </div>
        {tags.length > 0 && (
          <fieldset className="bc-tags">
            <legend>{L("الوسوم (أي منها)", "Tags (any of)")}</legend>
            {tags.map((t) => (
              <label key={t.id}>
                <input
                  type="checkbox"
                  checked={form.segment.tags.includes(t.id)}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, segment: { ...f.segment, tags: e.target.checked ? [...f.segment.tags, t.id] : f.segment.tags.filter((x) => x !== t.id) } }))
                  }
                />{" "}
                {t.name}
              </label>
            ))}
          </fieldset>
        )}
        <p className="bc-count" role="status" aria-live="polite" data-testid="bc-count">
          {countErr ? L("تعذر حساب العدد.", "Could not count.") : count === null ? L("جارٍ الحساب…", "Counting…") : L(`عدد المستلمين المطابقين: ${n(count)}`, `Matching recipients: ${n(count)}`)}
        </p>
        {needsApproval && (
          <p className="bc-note bc-warn">
            {L(
              `مع ما سبق احتسابه اليوم يتجاوز هذا ${n(threshold)} مستلم: يحتاج موافقة مدير آخر قبل الإرسال.`,
              `Together with what is already counted today this goes over ${n(threshold)} recipients: a second admin must approve before sending.`,
            )}
          </p>
        )}
        {cfg && (
          <p className="muted">
            {L(`الحد اليومي: ${n(cfg.maxPerDay)} مستلم (المستخدم اليوم ${n(cfg.usedToday)}).`, `Daily limit: ${n(cfg.maxPerDay)} recipients (${n(cfg.usedToday)} used today).`)}
          </p>
        )}
        <div className="bc-actions">
          <button type="button" className="button button-outline" onClick={onPreview} disabled={busy}>
            {L("معاينة 20 عضوًا", "Preview 20 members")}
          </button>
        </div>
        {preview?.tooFew && (
          <p className="bc-note" role="status" data-testid="bc-preview-few">
            {L(`عدد قليل جدًا للمعاينة (${n(preview.count)}، أقل من 5): العيّنة قد تكشف هوية عضو بعينه.`, `Too few to preview (${n(preview.count)}, under 5): a sample could point to one person.`)}
          </p>
        )}
        {preview && !preview.tooFew && (
          <div className="comm-table-wrap">
            <table className="comm-table" data-testid="bc-preview">
              <caption>{L(`عيّنة مجهولة الهوية (${n(preview.items.length)} من ${n(preview.count)})`, `Anonymised sample (${n(preview.items.length)} of ${n(preview.count)})`)}</caption>
              <thead>
                <tr>
                  <th scope="col">{L("مرجع", "Ref")}</th>
                  <th scope="col">{L("الدور", "Role")}</th>
                  <th scope="col">{L("الشخصية", "Persona")}</th>
                  <th scope="col">{L("اللغة", "Language")}</th>
                  <th scope="col">{L("شهر الانضمام", "Joined")}</th>
                </tr>
              </thead>
              <tbody>
                {preview.items.map((p) => (
                  <tr key={p.ref}>
                    <th scope="row">{p.ref}</th>
                    <td>{roleLabel(p.role, L)}</td>
                    <td>{personaLabel(p.persona, L)}</td>
                    <td>{p.language}</td>
                    <td>{p.joinedMonth}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </form>

      {waiting && <p className="bc-note bc-warn">{L("طلب الموافقة بانتظار مدير آخر.", "The approval request is waiting for a second admin.")}</p>}
      {grant && <p className="bc-note">{L("الموافقة جاهزة. اضغط إرسال الآن أو جدولة لاستخدامها.", "Approval granted. Press Send now or Schedule to use it.")}</p>}

      {sendWhy && (
        <p className="bc-note" id="bc-why" data-testid="bc-why">
          {sendWhy}
        </p>
      )}
      <div className="bc-actions" aria-busy={busy}>
        <button type="button" className="button button-outline" onClick={onSave} disabled={busy}>
          {L("حفظ كمسودة", "Save draft")}
        </button>
        <button type="button" className="button button-outline" onClick={onTest} disabled={busy || !!testWhy} aria-describedby={testWhy ? "bc-why" : undefined}>
          {L("أرسل اختبارًا لي", "Send test to me")}
        </button>
        <button type="button" className="button" onClick={() => open("send")} disabled={busy || !!sendWhy} aria-describedby={sendWhy ? "bc-why" : undefined}>
          {L("إرسال الآن", "Send now")}
        </button>
        <button type="button" className="button button-outline" onClick={() => open("schedule")} disabled={busy || !!sendWhy} aria-describedby={sendWhy ? "bc-why" : undefined}>
          {L("جدولة", "Schedule")}
        </button>
      </div>

      {dialog && (
        <ConfirmDialog
          title={dialog === "send" ? L("تأكيد الإرسال", "Confirm sending") : L("تأكيد الجدولة", "Confirm scheduling")}
          lines={[
            L(`ستصل هذه الرسالة إلى ${members(L, count, n)} عبر ${channelName(L, form.channel)}.`, `This broadcast goes to ${members(L, count, n)} by ${channelName(L, form.channel)}.`),
            L("لا يمكن سحب الرسائل بعد وصولها.", "Delivered messages cannot be taken back."),
          ]}
          confirmLabel={dialog === "send" ? (needsApproval && !grant ? L("اطلب الموافقة", "Request approval") : L("أرسل الآن", "Send now")) : needsApproval && !grant ? L("اطلب الموافقة", "Request approval") : L("جدولة", "Schedule")}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy}
          onCancel={() => setDialog(null)}
          onConfirm={confirm}
        >
          <label>
            {L("اكتب عدد المستلمين (", "Type the recipient count (")}
            <bdi dir="ltr" data-testid="bc-count-to-type">
              {count}
            </bdi>
            {L(") للتأكيد", ") to confirm")}
            <input
              id="bc-typed"
              inputMode="numeric"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              dir="ltr"
              {...(dlgField === "typed" ? { "aria-invalid": true, "aria-describedby": "bc-dlg-err" } : {})}
            />
          </label>
          {dialog === "schedule" && (
            <label>
              {L("وقت الإرسال · بتوقيتك المحلي", "Send at · your local time")}
              <input id="bc-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} {...(dlgField === "when" ? { "aria-invalid": true, "aria-describedby": "bc-dlg-err" } : {})} />
            </label>
          )}
          {needsApproval && !grant && (
            <label>
              {L("سبب الإرسال (10 أحرف على الأقل)", "Reason (at least 10 characters)")}
              <textarea id="bc-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} dir="auto" {...(dlgField === "reason" ? { "aria-invalid": true, "aria-describedby": "bc-dlg-err" } : {})} />
            </label>
          )}
          {dlgErr && (
            <p role="alert" id="bc-dlg-err" className="bc-error">
              {dlgErr}
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}

function Detail({ data, reload }) {
  const { L, lang, api, celebrate, fail } = useBc();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const active = ["scheduled", "sending"].includes(data.status);
  // Progress refreshes by itself while it is sending.
  useEffect(() => {
    if (data.status !== "sending") return undefined;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [data.status, reload]);
  const p = data.progress;
  const done = p.sent + p.skipped + p.failed;
  const n = (v) => fmtNum(v);
  const title = L(data.subjectAr || data.subjectEn, data.subjectEn || data.subjectAr) || L("بدون عنوان", "No subject");

  async function cancel() {
    setBusy(true);
    try {
      await api(`/admin/broadcasts/${data.id}/cancel`, { method: "POST", body: "{}" });
      celebrate(L("أُلغيت الرسالة", "Broadcast canceled"));
      reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }
  const reasonName = (r) => ({ preference: L("تفضيلات الإشعارات", "Notification preferences"), blocked: L("حظر", "Blocked"), inactive: L("حساب غير نشط", "Inactive account"), unverified: L("بريد غير موثّق", "Email not verified"), error: L("خطأ", "Error"), interrupted: L("انقطع الإرسال", "Interrupted") })[r] || r;

  return (
    <div className="bc-page">
      <section className="bc-card" aria-label={L("الرسالة", "Message")}>
        <h2 dir="auto">{title}</h2>
        <p>
          <StatusChip status={data.status} /> · {channelName(L, data.channel)} · {L("أنشأها", "By")} {data.createdByName || "—"}
        </p>
        {data.scheduledAt && (
          <p>
            {L("الموعد:", "Scheduled for:")} {fmtWhen(data.scheduledAt, lang)}
          </p>
        )}
        <p className="bc-text" dir="auto">
          {L(data.bodyAr || data.bodyEn, data.bodyEn || data.bodyAr)}
        </p>
      </section>
      <section className="bc-card" aria-label={L("التقدم", "Progress")}>
        <h2>{L("التقدم", "Progress")}</h2>
        <progress
          className="bc-progress"
          max={Math.max(1, p.total)}
          value={done}
          aria-label={L("نسبة المعالجة", "Share processed")}
          aria-valuetext={L(`تمت معالجة ${n(done)} من ${n(p.total)}`, `${n(done)} of ${n(p.total)} processed`)}
        />
        <p role="status" data-testid="bc-status-line">
          {data.status === "sending"
            ? L(`جارٍ الإرسال: ${n(done)} من ${n(p.total)}`, `Sending: ${n(done)} of ${n(p.total)} processed`)
            : data.status === "sent"
              ? L(`اكتمل الإرسال: ${n(p.sent)} من ${n(p.total)} وصلت`, `Sent: ${n(p.sent)} of ${n(p.total)} delivered`)
              : data.status === "canceled"
                ? L("أُلغيت الرسالة.", "This broadcast was canceled.")
                : L("بانتظار الموعد.", "Waiting for its time.")}
        </p>
        <ul className="bc-stats" data-testid="bc-progress">
          <li>{L(`المستلمون: ${n(p.total)}`, `Recipients: ${n(p.total)}`)}</li>
          <li>{L(`أُرسلت: ${n(p.sent)}`, `Sent: ${n(p.sent)}`)}</li>
          <li>{L(`تُخطّيت: ${n(p.skipped)}`, `Skipped: ${n(p.skipped)}`)}</li>
          <li>{L(`فشلت: ${n(p.failed)}`, `Failed: ${n(p.failed)}`)}</li>
          <li>{L(`قيد الانتظار: ${n(p.pending + p.working)}`, `Waiting: ${n(p.pending + p.working)}`)}</li>
        </ul>
        {Object.keys(data.skipReasons || {}).length > 0 && (
          <p className="muted">
            {Object.entries(data.skipReasons)
              .map(([r, c]) => `${reasonName(r)}: ${n(c)}`)
              .join(" · ")}
          </p>
        )}
        {active && (
          <div className="bc-actions">
            <button type="button" className="button button-outline" onClick={() => setConfirm(true)} disabled={busy}>
              {L("إلغاء الرسالة", "Cancel broadcast")}
            </button>
          </div>
        )}
      </section>
      <section className="bc-card" aria-label={L("سجل التدقيق", "Audit trail")}>
        <h2>{L("سجل التدقيق", "Audit trail")}</h2>
        <ul className="bc-trail">
          {data.trail.map((a) => (
            <li key={a.id}>
              <strong>{actionName(L, a.action)}</strong> · {a.actorName || "—"} · {fmtWhen(a.createdAt, lang)}
            </li>
          ))}
        </ul>
      </section>
      {confirm && (
        <ConfirmDialog
          title={L("إلغاء هذه الرسالة؟", "Cancel this broadcast?")}
          lines={[title, data.status === "sending" ? L("ما أُرسل بالفعل لا يُسحب.", "Messages already delivered are not taken back.") : L("لن تُرسل.", "It will not be sent.")]}
          confirmLabel={L("إلغاء الرسالة", "Cancel broadcast")}
          cancelLabel={L("رجوع", "Keep it")}
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={cancel}
        />
      )}
    </div>
  );
}
