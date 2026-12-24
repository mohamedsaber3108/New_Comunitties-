/* eslint-disable react/prop-types */
// Bulk bar for the users list and its confirmation dialogs. The dialog names the
// exact number of users and asks the admin to type it; that number goes to the
// server as confirmCount, and the server refuses a number that does not match.
// Over 50 users the server asks for a second super admin's approval first
// (it answers "pending"); the requester repeats the call with approvalId.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { adminDeps } from "../bridge.js";
import { useToast } from "../../ui.jsx";
import { ActionDialog } from "./ActionDialog.jsx";
import { postForFile } from "./download.js";
import { isPendingApproval } from "./actions.js";
import { ROLES, STAFF_ROLES, roleLabel, errMsg, typedCount, APPROVALS_PATH } from "./text.js";

export const APPROVAL_OVER = 50;
export const TAG_BULK_MAX = 100;
const WAIT_KEY = "usam-bulk-approval";

export function loadBulkWait() {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(WAIT_KEY) || "null");
    return v && typeof v.id === "string" && Array.isArray(v.ids) && typeof v.action === "string" ? v : null;
  } catch {
    return null;
  }
}
export function saveBulkWait(v) {
  try {
    if (v) window.sessionStorage.setItem(WAIT_KEY, JSON.stringify(v));
    else window.sessionStorage.removeItem(WAIT_KEY);
  } catch {
    /* storage blocked: the requester can ask again */
  }
}

const ACTION_TEXT = {
  suspend: {
    ar: "إيقاف المحدَّدين",
    en: "Suspend selected",
    title: (n, L) => L(`إيقاف ${n} مستخدم`, `Suspend ${n} users`),
    body: (n, L) => L(`سيُوقف ${n} حسابًا وتُنهى جلساتهم ولن يستطيعوا الدخول حتى يُعاد تفعيلهم.`, `This suspends ${n} accounts. Their sessions end and they cannot sign in until reinstated.`),
    done: (r, L) => L(`أُوقف ${r.changed} من ${r.count}.`, `Suspended ${r.changed} of ${r.count}.`),
    stepUp: true,
  },
  role: {
    ar: "تغيير الدور",
    en: "Change role",
    title: (n, L) => L(`تغيير دور ${n} مستخدم`, `Change the role of ${n} users`),
    body: (n, L) => L(`سيتغير دور ${n} حسابًا وتُنهى جلساتهم.`, `This changes the role of ${n} accounts and ends their sessions.`),
    done: (r, L) => L(`تغيّر دور ${r.changed} من ${r.count}.`, `Changed the role of ${r.changed} of ${r.count}.`),
    stepUp: true,
  },
  plan: {
    ar: "منح خطة مجانية",
    en: "Give a free plan",
    title: (n, L) => L(`منح خطة مجانية لـ ${n} مستخدم`, `Give a free plan to ${n} users`),
    body: (n, L) => L(`سيحصل ${n} حسابًا على الخطة المجانية المختارة. الخطط المدفوعة لا تُمنح بالجملة.`, `${n} accounts get the chosen free plan. Paid plans cannot be given in bulk.`),
    done: (r, L) => L(`مُنحت الخطة لـ ${r.changed} من ${r.count}.`, `Plan given to ${r.changed} of ${r.count}.`),
    stepUp: true,
  },
  export: {
    ar: "تصدير المحدَّدين",
    en: "Export selected",
    title: (n, L) => L(`تصدير ${n} مستخدم`, `Export ${n} users`),
    body: (n, L) => L(`سيُنزَّل ملف CSV فيه ${n} مستخدمًا. البريد والهاتف مخفيان إلا للمدير العام. يُسجَّل التصدير مع السبب.`, `A CSV file with ${n} users is downloaded. Email and phone are masked unless you are a super admin. The export is logged with the reason.`),
    done: (r, L) => L("نُزِّل الملف.", "File downloaded."),
    stepUp: false,
  },
};

export function BulkBar({ count, offPage = 0, onClear, onChoose, tagTooMany }) {
  const [, L] = adminDeps().useText();
  return (
    <section className="au-bulkbar" aria-label={L("إجراءات جماعية", "Bulk actions")} data-testid="bulk-bar">
      <strong data-testid="bulk-count" role="status">
        {L(`${count} محدَّد`, `${count} selected`)}
        {offPage > 0 && L(` (${offPage} ليسوا في هذه الصفحة)`, ` (${offPage} not on this page)`)}
      </strong>
      <div className="au-actions">
        {["suspend", "role", "plan", "export"].map((k) => (
          <button key={k} type="button" className="button button-outline" data-testid={`bulk-${k}`} onClick={() => onChoose(k)}>
            {L(ACTION_TEXT[k].ar, ACTION_TEXT[k].en)}
          </button>
        ))}
        <button type="button" className="button button-outline" data-testid="bulk-tag" onClick={() => onChoose("tag")}>
          {L("إضافة وسم للمحدَّدين", "Add tag to selected")}
        </button>
        <button type="button" className="button button-outline" onClick={onClear} data-testid="bulk-clear">
          {L("إلغاء التحديد", "Clear selection")}
        </button>
      </div>
      {tagTooMany && <p className="au-help">{L(`الوسم يُضاف لـ ${TAG_BULK_MAX} مستخدمًا كحد أقصى في كل مرة.`, `A tag can be added to at most ${TAG_BULK_MAX} users at a time.`)}</p>}
    </section>
  );
}

// Waiting for a second super admin (a bulk request of more than 50).
export function BulkWaiting({ wait, onFinish, onStop }) {
  const [, L] = adminDeps().useText();
  const t = ACTION_TEXT[wait.action];
  return (
    <div className="au-notice au-waiting" role="status" data-testid="bulk-waiting">
      <p>
        {L(
          `بانتظار مدير عام ثانٍ ليوافق على «${t ? t.ar : wait.action}» لـ ${wait.ids.length} مستخدم. بعد موافقته اضغط «إكمال الآن».`,
          `Waiting for a second super admin to approve “${t ? t.en : wait.action}” for ${wait.ids.length} users. After they approve it, press Finish now.`,
        )}
      </p>
      <div className="au-actions">
        <Link className="button button-outline" to={APPROVALS_PATH}>
          {L("افتح صفحة الموافقات", "Open approvals")}
        </Link>
        <button type="button" className="button button-accent" onClick={onFinish} data-testid="bulk-finish">
          {L("إكمال الآن", "Finish now")}
        </button>
        <button type="button" className="button button-outline" onClick={onStop}>
          {L("إلغاء الانتظار", "Stop waiting")}
        </button>
      </div>
    </div>
  );
}

// action: suspend | role | plan | export. `wait` carries the saved selection and approvalId when finishing.
export function BulkDialog({ action, ids, plans, wait, onPending, onDone, onClose }) {
  const { useApp, useText, api } = adminDeps();
  const { user: viewer, lang } = useApp();
  const [, L] = useText();
  const toast = useToast();
  const t = ACTION_TEXT[action];
  const n = ids.length;
  const freePlans = (plans || []).filter((p) => p.monthlyEgp === 0 && p.active !== false);
  const [role, setRole] = useState(wait?.params?.role || "member");
  const [plan, setPlan] = useState(wait?.params?.plan || freePlans[0]?.code || "");
  const isSuper = viewer.role === "super_admin";
  const planName = (p) => (lang === "ar" ? p.nameAr : p.nameEn) || p.code;

  async function run(x) {
    const params = action === "role" ? { role } : action === "plan" ? { plan } : {};
    if (action === "plan" && !plan) return L("لا توجد خطة مجانية متاحة.", "No free plan is available.");
    const body = {
      action,
      ids,
      confirmCount: typedCount(x.typed),
      reason: x.reason,
      ...params,
      ...(x.password ? { password: x.password, code: x.code } : {}),
      ...(wait?.id ? { approvalId: wait.id } : {}),
    };
    try {
      let r;
      if (action === "export") {
        const out = await postForFile("/admin/users/bulk", body);
        r = out.json || { ok: true, count: n, changed: n };
      } else r = await api("/admin/users/bulk", { method: "POST", body: JSON.stringify(body) });
      if (isPendingApproval(r)) {
        onPending({ id: r.id, action, ids, params });
        toast.show({ kind: "info", text: L("أُرسل طلب الموافقة. ننتظر مديرًا عامًا ثانيًا.", "Approval request sent. Waiting for a second super admin.") });
        return "";
      }
      toast.show({ kind: "success", text: t.done(r, L) });
      onDone();
      return "";
    } catch (e) {
      if (e.message === "confirm_count_mismatch") {
        const typed = x.typed;
        return L(
          `العدد الذي كتبته (${typed}) لا يطابق عدد المحدَّدين (${n}). لم يتغير شيء.`,
          `The number you typed (${typed}) does not match the ${n} selected users. Nothing was changed.`,
        );
      }
      return errMsg(e.message, L, lang);
    }
  }

  const needsApproval = n > APPROVAL_OVER;
  return (
    <ActionDialog
      title={t.title(n, L)}
      body={t.body(n, L)}
      reasonRequired
      stepUp={t.stepUp}
      danger={action === "suspend"}
      note={
        needsApproval
          ? wait?.id
            ? L("تمت الموافقة على الطلب. أكّد لإكمال الإجراء.", "The request was approved. Confirm to finish.")
            : L(`أكثر من ${APPROVAL_OVER} مستخدمًا: يحتاج موافقة مدير عام ثانٍ. سيُرسل طلب الموافقة الآن.`, `More than ${APPROVAL_OVER} users: a second super admin must approve first. The approval request is sent now.`)
          : null
      }
      countLabel={
        <>
          {L("اكتب العدد ", "Type the number ")}
          <bdi dir="ltr" data-testid="count-to-type">
            {n}
          </bdi>
          {L(" للتأكيد", " to confirm")}
        </>
      }
      confirmLabel={needsApproval && !wait?.id ? L("إرسال طلب الموافقة", "Send approval request") : L(t.ar, t.en)}
      onConfirm={run}
      onClose={onClose}
    >
      {action === "role" && (
        <label>
          {L("الدور الجديد", "New role")}
          <select value={role} disabled={!!wait} onChange={(e) => setRole(e.target.value)} data-testid="bulk-role-select">
            {ROLES.map((r) => (
              <option key={r} value={r} disabled={STAFF_ROLES.includes(r) && !isSuper}>
                {roleLabel(r, L)}
              </option>
            ))}
          </select>
        </label>
      )}
      {action === "plan" && (
        <label>
          {L("الخطة المجانية", "Free plan")}
          <select value={plan} disabled={!!wait} onChange={(e) => setPlan(e.target.value)} data-testid="bulk-plan-select">
            {freePlans.map((p) => (
              <option key={p.code} value={p.code}>
                {planName(p)}
              </option>
            ))}
          </select>
        </label>
      )}
    </ActionDialog>
  );
}

// "Add tag to selected": the tags route, up to 100 users, no reason needed.
export function TagBulkDialog({ ids, tags, onDone, onClose }) {
  const { useApp, useText, api } = adminDeps();
  const { lang } = useApp();
  const [, L] = useText();
  const toast = useToast();
  const [tagId, setTagId] = useState(tags[0]?.id || "");
  const n = ids.length;
  async function run() {
    if (!tagId) return L("اختر وسمًا أولًا.", "Choose a tag first.");
    if (n > TAG_BULK_MAX) return errMsg("bulk_limit", L, lang);
    try {
      const r = await api(`/admin/tags/${encodeURIComponent(tagId)}/bulk`, { method: "POST", body: JSON.stringify({ userIds: ids }) });
      toast.show({
        kind: "success",
        text: L(
          `أُضيف الوسم لـ ${r.added} مستخدم. ${r.alreadyTagged} لديهم الوسم من قبل.`,
          `Tag added to ${r.added} users. ${r.alreadyTagged} already had it.`,
        ),
      });
      onDone();
      return "";
    } catch (e) {
      return errMsg(e.message, L, lang);
    }
  }
  return (
    <ActionDialog
      title={L(`إضافة وسم لـ ${n} مستخدم`, `Add a tag to ${n} users`)}
      body={L(`سيُضاف الوسم المختار إلى ${n} مستخدمًا. الوسوم داخلية ولا يراها الأعضاء.`, `The chosen tag is added to ${n} users. Tags are internal and members never see them.`)}
      confirmLabel={L("إضافة الوسم", "Add tag")}
      onConfirm={run}
      onClose={onClose}
    >
      {tags.length === 0 ? (
        <p className="au-help">{L("لا توجد وسوم. أنشئ وسمًا من إدارة الوسوم أولًا.", "There are no tags yet. Create one in the tag manager first.")}</p>
      ) : (
        <label>
          {L("الوسم", "Tag")}
          <select value={tagId} onChange={(e) => setTagId(e.target.value)} data-testid="bulk-tag-select">
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </ActionDialog>
  );
}
