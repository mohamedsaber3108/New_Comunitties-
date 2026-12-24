/* eslint-disable react/prop-types */
// /admin/users/:id. Tabs: Profile, Sessions, Payments and plans, Reports and
// moderation, Audit trail, Notes, Tags. Actions come from actions.js.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { UserX } from "lucide-react";
import { adminDeps } from "../bridge.js";
import { TabPanel, useToast } from "../../ui.jsx";
import { UsersTrail } from "./UsersTrail.jsx";
import { ActionDialog } from "./ActionDialog.jsx";
import { USER_ACTIONS, isPendingApproval, needsApproval } from "./actions.js";
import { SessionsTab, BillingTab, ReportsTab, AuditTab, NotesTab, TagsTab } from "./UserTabs.jsx";
import { ROLES, STAFF_ROLES, PERSONAS, roleLabel, personaLabel, statusLabel, errMsg, fmtDate, APPROVALS_PATH } from "./text.js";
import "./users.css";

// Approval requests this browser asked for, so the requester can come back and finish.
const WAIT_KEY = "usam-user-approvals";
const APPROVAL_GONE = ["approval_not_found", "approval_expired", "approval_used", "approval_mismatch", "approval_not_approved"];
function loadWaiting() {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(WAIT_KEY) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
function saveWaiting(v) {
  try {
    window.sessionStorage.setItem(WAIT_KEY, JSON.stringify(v));
  } catch {
    /* storage blocked: the requester can ask again */
  }
}

const TAB_KEYS = ["profile", "sessions", "billing", "reports", "audit", "notes", "tags"];
const EDITABLE = ["name", "username", "email", "phone", "persona", "language", "bio", "location"];
const isStaffTarget = (p) => p.role === "admin" || p.role === "super_admin";

function ProfileTab({ profile, viewer, masked, reload }) {
  const { api } = adminDeps();
  const { useText, useApp } = adminDeps();
  const { lang } = useApp();
  const [, L] = useText();
  const toast = useToast();
  const isSuper = viewer.role === "super_admin";
  const locked = isStaffTarget(profile) && !isSuper;
  const self = profile.id === viewer.id;
  const start = Object.fromEntries(EDITABLE.map((k) => [k, profile[k] ?? ""]));
  const [f, setF] = useState(start);
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState(profile.role);
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleErr, setRoleErr] = useState("");
  const errField = { invalid_name: "name", invalid_email: "email", email_taken: "email", invalid_username: "username", username_taken: "username", invalid_phone: "phone" };
  const changed = EDITABLE.filter((k) => String(f[k]) !== String(start[k]));

  async function save(e) {
    e.preventDefault();
    if (busy || !changed.length) return;
    setBusy(true);
    setErrs({});
    try {
      const body = Object.fromEntries(changed.map((k) => [k, typeof f[k] === "string" ? f[k].trim() : f[k]]));
      const r = await api(`/admin/users/${profile.id}`, { method: "PATCH", body: JSON.stringify(body) });
      toast.show({
        kind: "success",
        text: r.verificationSent
          ? L("حُفظت التعديلات. أُرسل رابط توثيق إلى البريد الجديد.", "Changes saved. A verification link was sent to the new email.")
          : L("حُفظت التعديلات.", "Changes saved."),
      });
      reload();
    } catch (x) {
      const k = errField[x.message];
      if (k) setErrs({ [k]: errMsg(x.message, L, lang) });
      else toast.show({ kind: "error", text: errMsg(x.message, L, lang) });
    } finally {
      setBusy(false);
    }
  }
  async function changeRole(e) {
    e.preventDefault();
    if (roleBusy || role === profile.role) return;
    setRoleBusy(true);
    setRoleErr("");
    try {
      await api(`/admin/users/${profile.id}`, { method: "PATCH", body: JSON.stringify({ role }) });
      toast.show({ kind: "success", text: L("تغيّر الدور. أُنهيت جلسات المستخدم.", "Role changed. The user's sessions were ended.") });
      reload();
    } catch (x) {
      setRoleErr(errMsg(x.message, L, lang));
      setRole(profile.role);
    } finally {
      setRoleBusy(false);
    }
  }

  const input = (k, label, props = {}) => (
    <label>
      {label}
      <input
        value={f[k]}
        disabled={locked}
        aria-invalid={errs[k] ? "true" : undefined}
        aria-describedby={errs[k] ? `up-${k}-err` : undefined}
        onChange={(e) => setF({ ...f, [k]: e.target.value })}
        {...props}
      />
      {errs[k] && (
        <span id={`up-${k}-err`} className="au-fielderr" role="alert">
          {errs[k]}
        </span>
      )}
    </label>
  );
  const roleLocked = locked || self || roleBusy;

  return (
    <section className="au-panel" aria-label={L("الملف الشخصي", "Profile")}>
      {locked && <p className="au-notice">{L("حسابات المديرين يعدّلها المدير العام فقط.", "Only a super admin can edit admin accounts.")}</p>}
      {masked && !locked && (
        <p className="au-help">{L("البريد والهاتف مخفيان. اكتب قيمة جديدة فقط إذا أردت تغييرها.", "Email and phone are masked. Type a new value only to change it.")}</p>
      )}
      <form className="au-form" onSubmit={save} noValidate>
        <div className="au-grid">
          {input("name", L("الاسم", "Name"), { maxLength: 100 })}
          {input("username", L("اسم المستخدم", "Username"), { maxLength: 30, dir: "ltr" })}
          {input("email", L("البريد الإلكتروني", "Email"), { type: "text", dir: "ltr", maxLength: 254 })}
          {input("phone", L("الهاتف", "Phone"), { type: "tel", dir: "ltr", maxLength: 20 })}
          <label>
            {L("المسار", "Persona")}
            <select value={f.persona} disabled={locked} onChange={(e) => setF({ ...f, persona: e.target.value })}>
              {PERSONAS.map((p) => (
                <option key={p} value={p}>
                  {personaLabel(p, L)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("اللغة", "Language")}
            <select value={f.language} disabled={locked} onChange={(e) => setF({ ...f, language: e.target.value })}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </label>
          {input("location", L("الموقع", "Location"), { maxLength: 100 })}
          <label className="au-wide">
            {L("نبذة", "Bio")}
            <textarea value={f.bio} disabled={locked} maxLength={400} rows={3} onChange={(e) => setF({ ...f, bio: e.target.value })} />
          </label>
        </div>
        {f.email !== start.email && <p className="au-help">{L("تغيير البريد يتطلب توثيق العنوان الجديد وسنرسل رابط التوثيق.", "Changing the email makes it unverified and sends a verification link.")}</p>}
        <div className="au-actions">
          <button type="submit" className="button button-accent" disabled={locked || busy || !changed.length} aria-busy={busy}>
            {busy ? L("جارٍ الحفظ…", "Saving…") : L("حفظ التعديلات", "Save changes")}
          </button>
        </div>
      </form>

      <form className="au-form" onSubmit={changeRole} aria-label={L("تغيير الدور", "Change role")}>
        <h3>{L("الدور", "Role")}</h3>
        <label>
          {L("الدور", "Role")}
          <select value={role} disabled={roleLocked} onChange={(e) => setRole(e.target.value)} aria-describedby={roleErr ? "up-role-err" : undefined}>
            {ROLES.map((r) => (
              <option key={r} value={r} disabled={STAFF_ROLES.includes(r) && !isSuper}>
                {roleLabel(r, L)}
              </option>
            ))}
          </select>
        </label>
        {!isSuper && <p className="au-help">{L("أدوار الطاقم يمنحها المدير العام فقط.", "Only a super admin can grant staff roles.")}</p>}
        {self && <p className="au-help">{L("لا يمكنك تغيير دورك.", "You cannot change your own role.")}</p>}
        {roleErr && (
          <p id="up-role-err" className="au-notice" role="alert" data-testid="role-error">
            {roleErr}
          </p>
        )}
        <div className="au-actions">
          <button type="submit" className="button button-outline" disabled={roleLocked || role === profile.role}>
            {L("تغيير الدور", "Change role")}
          </button>
        </div>
      </form>
    </section>
  );
}

export default function UserDetail() {
  const { id } = useParams();
  const { useApp, useText, useData, Loadable, stateOf, Tabs, Empty, api } = adminDeps();
  const { user: viewer, lang } = useApp();
  const [, L] = useText();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(null);
  const detail = useData(`/admin/users/${encodeURIComponent(id)}`, refresh);
  const tab = TAB_KEYS.includes(params.get("tab")) ? params.get("tab") : "profile";
  const setTab = (k) => {
    const next = new URLSearchParams(params);
    if (k === "profile") next.delete("tab");
    else next.set("tab", k);
    setParams(next, { replace: true });
  };
  const reload = () => setRefresh((n) => n + 1);
  const data = detail.data;
  const profile = data?.profile;

  const [finishId, setFinishId] = useState(null);
  const [waiting, setWaiting] = useState(loadWaiting);
  const forget = (key) => {
    setWaiting((w) => {
      const next = { ...w };
      delete next[`${id}:${key}`];
      saveWaiting(next);
      return next;
    });
  };
  // Returns "" on success, or the error sentence. A dialog stays open on an error and shows it.
  async function execute(def, extra, fromDialog) {
    try {
      const r = await def.run(api, profile, extra);
      if (needsApproval(def, profile) && isPendingApproval(r)) {
        setWaiting((w) => {
          const next = { ...w, [`${id}:${def.key}`]: r.id };
          saveWaiting(next);
          return next;
        });
        toast.show({ kind: "info", text: L("أُرسل طلب الموافقة. ننتظر مديرًا عامًا ثانيًا.", "Approval request sent. Waiting for a second super admin.") });
        setPending(null);
        return "";
      }
      forget(def.key);
      setPending(null);
      setFinishId(null);
      if (def.after === "impersonate") {
        // A full load, so the red banner and the new session start clean.
        window.location.assign(profile.role === "member" ? "/home" : "/admin");
        return "";
      }
      toast.show({ kind: "success", text: L(def.doneAr, def.doneEn) });
      reload();
      return "";
    } catch (x) {
      if (APPROVAL_GONE.includes(x.message)) forget(def.key);
      const m = errMsg(x.message, L, lang);
      if (fromDialog) return m;
      toast.show({ kind: "error", text: m });
      setPending(null);
      return m;
    }
  }
  const start = (def) => {
    setFinishId(null);
    if (def.confirm) setPending(def);
    else execute(def, {});
  };
  const actions = profile ? USER_ACTIONS.filter((a) => a.visible(profile, viewer)) : [];
  const logoutDef = USER_ACTIONS.find((a) => a.key === "force-logout");
  const logoutBtn =
    profile && logoutDef.visible(profile, viewer) ? (
      <button type="button" className="button button-outline" data-testid="user-action-force-logout-sessions" onClick={() => start(logoutDef)}>
        {L(logoutDef.ar, logoutDef.en)}
      </button>
    ) : null;

  const tabs = [
    ["profile", L("الملف", "Profile")],
    ["sessions", L("الجلسات", "Sessions")],
    ["billing", L("المدفوعات والخطط", "Payments & plans")],
    ["reports", L("البلاغات والإشراف", "Reports & moderation")],
    ["audit", L("سجل التدقيق", "Audit trail")],
    ["notes", L("الملاحظات", "Notes")],
    ["tags", L("الوسوم", "Tags")],
  ];

  if (detail.error === "not_found" || detail.error === "invalid_id")
    return (
      <div className="au-panel">
        <UsersTrail current={L("غير موجود", "Not found")} />
        <Empty icon={UserX} title={L("لم نجد هذا المستخدم", "We could not find this user")} body={L("ربما حُذف أو الرابط غير صحيح.", "It may have been removed, or the link is wrong.")} />
      </div>
    );

  return (
    <div className="au-panel" style={{ maxInlineSize: "none" }} data-user-id={id}>
      <UsersTrail current={profile?.name || L("مستخدم", "User")} />
      <Loadable {...stateOf(detail)}>
        {profile && (
          <>
            <div className="au-head">
              <h2>{profile.name}</h2>
              <small dir="ltr">@{profile.username}</small>
              <span>
                <span className="au-pill">{roleLabel(profile.role, L)}</span>
                <span className={`au-pill${profile.status !== "active" ? " au-pill-warn" : ""}`}>{statusLabel(profile.status, L)}</span>
                {!profile.emailVerified && <span className="au-pill au-pill-warn">{L("غير موثّق", "Unverified")}</span>}
                {profile.bannedAt && <span className="au-pill au-pill-warn" data-testid="banned-pill">{L("محظور", "Banned")}</span>}
                {profile.purgedAt && <span className="au-pill au-pill-warn">{L("مُحي نهائيًا", "Erased")}</span>}
                {profile.lockedUntil && new Date(profile.lockedUntil) > new Date() && <span className="au-pill au-pill-warn">{L("مقفل", "Locked")}</span>}
              </span>
            </div>
            <p className="au-help">
              <span dir="ltr">{profile.email}</span> · {L("انضم", "Joined")} {fmtDate(profile.createdAt, lang, false)}
              {profile.lastLoginAt ? ` · ${L("آخر دخول", "Last sign-in")} ${fmtDate(profile.lastLoginAt, lang)}` : ""}
              {profile.suspensionReason ? ` · ${L("سبب الإيقاف:", "Suspension reason:")} ${profile.suspensionReason}` : ""}
            </p>
            {actions.length > 0 && (
              <div className="au-actions" role="group" aria-label={L("إجراءات", "Actions")}>
                {actions.map((a) => (
                  <button key={a.key} type="button" className="button button-outline" data-testid={`user-action-${a.key}`} onClick={() => start(a)}>
                    {L(a.ar, a.en)}
                  </button>
                ))}
              </div>
            )}
            {USER_ACTIONS.filter((a) => waiting[`${id}:${a.key}`] && a.visible(profile, viewer)).map((a) => (
              <div className="au-notice au-waiting" key={a.key} role="status" data-testid={`approval-waiting-${a.key}`}>
                <p>
                  {L(
                    `بانتظار مدير عام ثانٍ ليوافق على «${a.ar}». بعد موافقته اضغط «إكمال الآن».`,
                    `Waiting for a second super admin to approve “${a.en}”. After they approve it, press Finish now.`,
                  )}
                </p>
                <div className="au-actions">
                  <Link className="button button-outline" to={APPROVALS_PATH} data-testid="open-approvals">
                    {L("افتح صفحة الموافقات", "Open approvals")}
                  </Link>
                  <button
                    type="button"
                    className="button button-accent"
                    data-testid={`approval-finish-${a.key}`}
                    onClick={() => {
                      setFinishId(waiting[`${id}:${a.key}`]);
                      setPending(a);
                    }}
                  >
                    {L("إكمال الآن", "Finish now")}
                  </button>
                  <button type="button" className="button button-outline" onClick={() => forget(a.key)}>
                    {L("إلغاء الانتظار", "Stop waiting")}
                  </button>
                </div>
              </div>
            ))}
            <Tabs id="ud" label={L("أقسام المستخدم", "User sections")} tabs={tabs} value={tab} onChange={setTab} />
            <TabPanel id="ud" value={tab}>
              {tab === "profile" && (
                <ProfileTab
                  key={JSON.stringify([EDITABLE.map((k) => profile[k]), profile.role])}
                  profile={profile}
                  viewer={viewer}
                  masked={data.piiMasked}
                  reload={reload}
                />
              )}
              {tab === "sessions" && <SessionsTab data={data} forceLogout={logoutBtn} />}
              {tab === "billing" && <BillingTab data={data} />}
              {tab === "reports" && <ReportsTab data={data} />}
              {tab === "audit" && <AuditTab data={data} />}
              {tab === "notes" && <NotesTab data={data} userId={profile.id} reload={reload} />}
              {tab === "tags" && <TagsTab data={data} userId={profile.id} reload={reload} />}
            </TabPanel>
          </>
        )}
      </Loadable>
      {pending && (
        <ActionDialog
          title={L(pending.ar, pending.en)}
          body={L(pending.confirm.ar, pending.confirm.en)}
          askReason={!!pending.reason}
          reasonRequired={pending.reason === "required"}
          stepUp={!!pending.stepUp}
          danger={!!pending.danger}
          note={
            needsApproval(pending, profile)
              ? finishId
                ? L("تمت الموافقة على الطلب. أكّد هويتك لإكمال الإجراء.", "The request was approved. Confirm it is you to finish.")
                : L("هذا الإجراء يحتاج موافقة مدير عام ثانٍ. سيُرسل طلب الموافقة الآن.", "A second super admin must approve this. The approval request is sent now.")
              : null
          }
          confirmLabel={
            needsApproval(pending, profile) && !finishId ? L("إرسال طلب الموافقة", "Send approval request") : L(pending.ar, pending.en)
          }
          onConfirm={(extra) => execute(pending, finishId ? { ...extra, approvalId: finishId } : extra, true)}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
}
