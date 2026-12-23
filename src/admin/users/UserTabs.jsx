/* eslint-disable react/prop-types */
// Tab bodies of the user detail page, except Profile.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { adminDeps } from "../bridge.js";
import { useToast } from "../../ui.jsx";
import { fmtDate, errMsg } from "./text.js";
import "./users.css";

const useCtx = () => {
  const { useApp, useText } = adminDeps();
  const { lang } = useApp();
  const [, L] = useText();
  return { lang, L };
};
const Empty0 = ({ children }) => <p className="au-help">{children}</p>;

export function SessionsTab({ data, forceLogout }) {
  const { lang, L } = useCtx();
  const items = data.sessions || [];
  return (
    <section className="au-panel" aria-label={L("الجلسات", "Sessions")}>
      <div className="au-actions">{forceLogout}</div>
      {items.length === 0 ? (
        <Empty0>{L("لا توجد جلسات نشطة.", "No active sessions.")}</Empty0>
      ) : (
        <ul className="au-list">
          {items.map((s) => (
            <li key={s.id}>
              <strong dir="auto">{s.userAgent || L("جهاز غير معروف", "Unknown device")}</strong>
              <small dir="ltr">{s.ip}</small>
              <small>
                {L("بدأت:", "Started:")} {fmtDate(s.createdAt, lang)}
                {s.lastSeenAt ? ` · ${L("آخر نشاط:", "Last seen:")} ${fmtDate(s.lastSeenAt, lang)}` : ""} · {L("تنتهي:", "Expires:")} {fmtDate(s.expiresAt, lang)}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function BillingTab({ data }) {
  const { lang, L } = useCtx();
  const subs = data.subscriptions || [];
  const pays = data.payments || [];
  return (
    <section className="au-panel" aria-label={L("المدفوعات والخطط", "Payments and plans")}>
      <h3>{L("الاشتراكات", "Subscriptions")}</h3>
      {subs.length === 0 ? (
        <Empty0>{L("لا توجد اشتراكات.", "No subscriptions.")}</Empty0>
      ) : (
        <ul className="au-list">
          {subs.map((s) => (
            <li key={s.id}>
              <strong>
                {s.plan || "-"} · {s.status}
              </strong>
              <small>
                {s.billingCycle} · {s.amountEgp} EGP · {s.provider}
              </small>
              <small>
                {fmtDate(s.startsAt, lang)}
                {s.endsAt ? ` → ${fmtDate(s.endsAt, lang)}` : ""}
              </small>
            </li>
          ))}
        </ul>
      )}
      <h3>{L("المدفوعات", "Payments")}</h3>
      {pays.length === 0 ? (
        <Empty0>{L("لا توجد مدفوعات.", "No payments.")}</Empty0>
      ) : (
        <ul className="au-list">
          {pays.map((p) => (
            <li key={p.id}>
              <strong>
                {p.amountEgp} {p.currency || "EGP"} · {p.status}
              </strong>
              <small>
                {p.provider} · {fmtDate(p.createdAt, lang)}
                {p.refundedAmountEgp ? ` · ${L("مسترد:", "Refunded:")} ${p.refundedAmountEgp}` : ""}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ReportsTab({ data }) {
  const { lang, L } = useCtx();
  const about = data.reports?.about || [];
  const by = data.reports?.by || [];
  const mod = data.moderation || [];
  const rep = (r) => (
    <li key={r.id}>
      <strong dir="auto">{r.reason}</strong>
      <small>
        {r.status} · {fmtDate(r.createdAt, lang)}
      </small>
    </li>
  );
  return (
    <section className="au-panel" aria-label={L("البلاغات والإشراف", "Reports and moderation")}>
      <h3>{L("بلاغات عن محتوى المستخدم", "Reports about this user's posts")}</h3>
      {about.length === 0 ? <Empty0>{L("لا توجد بلاغات.", "No reports.")}</Empty0> : <ul className="au-list">{about.map(rep)}</ul>}
      <h3>{L("بلاغات قدّمها المستخدم", "Reports this user filed")}</h3>
      {by.length === 0 ? <Empty0>{L("لا توجد بلاغات.", "No reports.")}</Empty0> : <ul className="au-list">{by.map(rep)}</ul>}
      <h3>{L("سجل الإشراف", "Moderation history")}</h3>
      {mod.length === 0 ? (
        <Empty0>{L("لا توجد إجراءات إشراف.", "No moderation actions.")}</Empty0>
      ) : (
        <ul className="au-list">
          {mod.map((m) => (
            <li key={m.id}>
              <strong>
                {m.kind} · {m.scope}
              </strong>
              <span dir="auto">{m.reason}</span>
              <small>
                {fmtDate(m.createdAt, lang)}
                {m.endsAt ? ` → ${fmtDate(m.endsAt, lang)}` : ""}
                {m.liftedAt ? ` · ${L("رُفع", "Lifted")} ${fmtDate(m.liftedAt, lang)}` : ""}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Audit details are JSON ({ diff, ... }) or plain text. A diff is shown as
// "field: from -> to"; anything else is shown as it is.
function Details({ raw }) {
  let o = null;
  try {
    o = typeof raw === "string" && raw.startsWith("{") ? JSON.parse(raw) : null;
  } catch {
    o = null;
  }
  if (!o) return raw ? <span className="au-mono">{String(raw)}</span> : null;
  const rows = Object.entries(o.diff || {}).map(([k, v]) => `${k}: ${JSON.stringify(v?.from ?? null)} → ${JSON.stringify(v?.to ?? null)}`);
  const rest = Object.entries(o).filter(([k]) => k !== "diff" && k !== "ip" && k !== "requestId").map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
  return <span className="au-mono">{[...rows, ...rest].join("\n")}</span>;
}

export function AuditTab({ data }) {
  const { lang, L } = useCtx();
  const items = data.auditTrail || [];
  return (
    <section className="au-panel" aria-label={L("سجل التدقيق", "Audit trail")}>
      {items.length === 0 ? (
        <Empty0>{L("لا توجد سجلات.", "No audit entries.")}</Empty0>
      ) : (
        <ul className="au-list">
          {items.map((a) => (
            <li key={a.id}>
              <strong dir="ltr">{a.action}</strong>
              <small>{fmtDate(a.createdAt, lang)}</small>
              <Details raw={a.details} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function NotesTab({ data, userId, reload }) {
  const { api } = adminDeps();
  const { lang, L } = useCtx();
  const toast = useToast();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const items = data.notes || [];
  async function add(e) {
    e.preventDefault();
    if (busy) return;
    if (!body.trim()) {
      setErr(L("اكتب نص الملاحظة.", "Write the note text."));
      return;
    }
    setErr("");
    setBusy(true);
    try {
      await api(`/admin/users/${userId}/notes`, { method: "POST", body: JSON.stringify({ body: body.trim() }) });
      setBody("");
      toast.show({ kind: "success", text: L("أُضيفت الملاحظة.", "Note added.") });
      reload();
    } catch (x) {
      toast.show({ kind: "error", text: errMsg(x.message, L, lang) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="au-panel" aria-label={L("الملاحظات", "Notes")}>
      <form className="au-note-form" onSubmit={add} noValidate>
        <label>
          {L("ملاحظة داخلية جديدة", "New internal note")}
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={3} aria-invalid={err ? "true" : undefined} aria-describedby={err ? "note-err" : undefined} />
        </label>
        {err && (
          <span id="note-err" className="au-fielderr" role="alert">
            {err}
          </span>
        )}
        <div className="au-actions">
          <button type="submit" className="button button-accent" disabled={busy} aria-busy={busy}>
            {L("إضافة ملاحظة", "Add note")}
          </button>
        </div>
      </form>
      {items.length === 0 ? (
        <Empty0>{L("لا توجد ملاحظات بعد.", "No notes yet.")}</Empty0>
      ) : (
        <ul className="au-list" data-testid="notes-list">
          {items.map((n) => (
            <li key={n.id}>
              <span dir="auto">{n.body}</span>
              <small>
                {n.authorName || "-"} · {fmtDate(n.createdAt, lang)}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TagsTab({ data, userId, reload }) {
  const { api, useData, Loadable, stateOf } = adminDeps();
  const { lang, L } = useCtx();
  const toast = useToast();
  const all = useData("/admin/tags");
  const mine = data.tags || [];
  const free = (all.data?.items || []).filter((t) => !mine.some((m) => m.id === t.id));
  async function run(path, method, body, okText) {
    try {
      await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      toast.show({ kind: "success", text: okText });
      reload();
    } catch (x) {
      toast.show({ kind: "error", text: errMsg(x.message, L, lang) });
    }
  }
  return (
    <section className="au-panel" aria-label={L("الوسوم", "Tags")}>
      {mine.length === 0 ? (
        <Empty0>{L("لا توجد وسوم على هذا المستخدم.", "This user has no tags.")}</Empty0>
      ) : (
        <ul className="au-tags" style={{ listStyle: "none", padding: 0 }}>
          {mine.map((t) => (
            <li key={t.id} className="au-pill">
              {t.name}{" "}
              <button
                type="button"
                aria-label={L(`إزالة الوسم ${t.name}`, `Remove tag ${t.name}`)}
                onClick={() => run(`/admin/users/${userId}/tags/${t.id}`, "DELETE", null, L("أُزيل الوسم.", "Tag removed."))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <Loadable {...stateOf(all)}>
        {free.length > 0 && (
          <label>
            {L("إضافة وسم", "Add a tag")}
            <select
              value=""
              onChange={(e) => e.target.value && run(`/admin/users/${userId}/tags`, "POST", { tagId: e.target.value }, L("أُضيف الوسم.", "Tag added."))}
            >
              <option value="">{L("اختر وسمًا", "Choose a tag")}</option>
              {free.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </Loadable>
    </section>
  );
}
