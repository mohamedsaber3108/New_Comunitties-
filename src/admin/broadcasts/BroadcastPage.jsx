/* eslint-disable react/prop-types */
// /admin/growth/broadcasts/new and /admin/growth/broadcasts/:id.
// A draft opens in the composer (text, segment builder with a live count and a
// 20-member anonymised preview, test to me, send now, schedule). Any other
// status opens the detail view with progress and the audit trail.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useBc, errorText, BackLink, ConfirmDialog, StatusChip, channelName, fmtWhen, fmtNum, BASE } from "./kit.jsx";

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
  const { L, lang, api, useData, setToast, celebrate, fail } = useBc();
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
  const [tick, setTick] = useState(0);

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

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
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
  const needsApproval = count !== null && count > threshold;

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
  async function confirm() {
    setDlgErr("");
    setBusy(true);
    try {
      const bid = await save({ quiet: true });
      const body = { confirmCount: Number(typed) };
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
      setDlgErr(e.message === "daily_cap_exceeded" && e.body ? L(`تجاوز الحد اليومي (${e.body.cap}، المستخدم ${e.body.used}).`, `This goes over the daily limit (${e.body.cap}; ${e.body.used} used).`) : errorText(L, e?.message));
    } finally {
      setBusy(false);
    }
  }

  const canSend = !!count && (form.bodyAr.trim() || form.bodyEn.trim());
  const typedOk = count !== null && typed.trim() === String(count);
  const reasonOk = !needsApproval || grant || reason.trim().length >= 10;
  const whenOk = dialog !== "schedule" || !!when; // the server checks the time is in the future
  const n = (v) => fmtNum(v, lang);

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
            {L("قناة البريد معطلة: لم يُختر مزود البريد بعد (BROADCAST_EMAIL_ENABLED).", "Email is disabled: the email provider has not been chosen yet (BROADCAST_EMAIL_ENABLED).")}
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
            <input value={form.subjectAr} onChange={set("subjectAr")} maxLength={200} dir="rtl" />
          </label>
          <label>
            {L("العنوان (إنجليزي)", "Subject (English)")}
            <input value={form.subjectEn} onChange={set("subjectEn")} maxLength={200} dir="ltr" />
          </label>
          <label>
            {L("النص (عربي)", "Body (Arabic)")}
            <textarea rows={5} value={form.bodyAr} onChange={set("bodyAr")} maxLength={2000} dir="rtl" />
          </label>
          <label>
            {L("النص (إنجليزي)", "Body (English)")}
            <textarea rows={5} value={form.bodyEn} onChange={set("bodyEn")} maxLength={2000} dir="ltr" />
          </label>
        </div>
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
                  {r}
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
                  {p}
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
            {L(`أكثر من ${n(threshold)} مستلم: يحتاج موافقة مدير آخر قبل الإرسال.`, `More than ${n(threshold)} recipients: a second admin must approve before sending.`)}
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
        {preview && (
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
                    <td>{p.role}</td>
                    <td>{p.persona}</td>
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

      <div className="bc-actions">
        <button type="button" className="button button-outline" onClick={onSave} disabled={busy}>
          {L("حفظ كمسودة", "Save draft")}
        </button>
        <button type="button" className="button button-outline" onClick={onTest} disabled={busy || !(form.bodyAr.trim() || form.bodyEn.trim()) || (form.channel === "email" && emailOff)}>
          {L("أرسل اختبارًا لي", "Send test to me")}
        </button>
        <button type="button" className="button" onClick={() => open("send")} disabled={busy || !canSend || (form.channel === "email" && emailOff)}>
          {L("إرسال الآن", "Send now")}
        </button>
        <button type="button" className="button button-outline" onClick={() => open("schedule")} disabled={busy || !canSend || (form.channel === "email" && emailOff)}>
          {L("جدولة", "Schedule")}
        </button>
      </div>

      {dialog && (
        <ConfirmDialog
          title={dialog === "send" ? L("تأكيد الإرسال", "Confirm sending") : L("تأكيد الجدولة", "Confirm scheduling")}
          lines={[
            L(`ستصل هذه الرسالة إلى ${n(count)} عضوًا عبر ${channelName(L, form.channel)}.`, `This broadcast goes to ${n(count)} members by ${channelName(L, form.channel)}.`),
            L("لا يمكن سحب الرسائل بعد وصولها.", "Delivered messages cannot be taken back."),
          ]}
          confirmLabel={dialog === "send" ? (needsApproval && !grant ? L("اطلب الموافقة", "Request approval") : L("أرسل الآن", "Send now")) : needsApproval && !grant ? L("اطلب الموافقة", "Request approval") : L("جدولة", "Schedule")}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy || !typedOk || !reasonOk || !whenOk}
          onCancel={() => setDialog(null)}
          onConfirm={confirm}
        >
          <label>
            {L(`اكتب عدد المستلمين (${n(count)}) للتأكيد`, `Type the recipient count (${n(count)}) to confirm`)}
            <input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
          {dialog === "schedule" && (
            <label>
              {L("وقت الإرسال · بتوقيتك المحلي", "Send at · your local time")}
              <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </label>
          )}
          {needsApproval && !grant && (
            <label>
              {L("سبب الإرسال (10 أحرف على الأقل)", "Reason (at least 10 characters)")}
              <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} dir="auto" />
            </label>
          )}
          {dlgErr && (
            <p role="alert" className="bc-error">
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
  const n = (v) => fmtNum(v, lang);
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
        <progress className="bc-progress" max={Math.max(1, p.total)} value={done} aria-label={L("نسبة المعالجة", "Share processed")} />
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
              <strong>{a.action}</strong> · {a.actorName || "—"} · {fmtWhen(a.createdAt, lang)}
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
