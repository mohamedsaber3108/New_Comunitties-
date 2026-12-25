// /admin/users: search, filters, saved segments (server side, shared by all admins) and a paged list. The
// table turns into cards on a phone. Filters live in the address, so Back and
// shared links keep them.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, Upload, UserPlus, Users } from "lucide-react";
import { adminDeps } from "../bridge.js";
import { useToast } from "../../ui.jsx";
import { ROLES, PERSONAS, roleLabel, personaLabel, statusLabel, fmtDate, maskEmail, errMsg } from "./text.js";
import { BulkBar, BulkDialog, BulkWaiting, TagBulkDialog, TAG_BULK_MAX, loadBulkWait, saveBulkWait } from "./BulkBar.jsx";
import { ImportDialog } from "./ImportDialog.jsx";
import { ExportDialog } from "./ExportDialog.jsx";
import "./users.css";

const FILTER_KEYS = ["q", "role", "status", "plan", "persona", "emailVerified", "tag", "joinFrom", "joinTo", "activity"];
const PAGE_SIZE = 25;

// "12 members" next to a saved filter: one tiny request (pageSize=1) for its total.
// eslint-disable-next-line react/prop-types -- internal component
function PresetCount({ filters }) {
  const { useData, useText } = adminDeps();
  const [, L] = useText();
  const qs = new URLSearchParams({ page: "1", pageSize: "1" });
  for (const [k, v] of Object.entries(filters)) if (FILTER_KEYS.includes(k) && typeof v === "string") qs.set(k, v);
  const r = useData(`/admin/users?${qs}`);
  if (typeof r.data?.total !== "number") return <span className="au-pill" aria-hidden="true">…</span>;
  return (
    <span className="au-pill" data-testid="preset-count">
      {L(`${r.data.total} عضو`, `${r.data.total} members`)}
    </span>
  );
}

export default function UsersList() {
  const { useApp, useText, useData, api, Loadable, stateOf, Empty, AdminTagManager } = adminDeps();
  const { user: viewer, lang } = useApp();
  const [, L] = useText();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) || "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [q, setQ] = useState(get("q"));
  const segments = useData("/admin/user-segments");
  const presets = segments.data?.items || [];
  const [presetName, setPresetName] = useState("");
  // Selection survives paging: id -> name.
  const [selected, setSelected] = useState(() => new Map());
  const [dialog, setDialog] = useState(null); // { kind: "bulk"|"tag"|"import"|"export", action?, wait? }
  const [bulkWait, setBulkWait] = useState(loadBulkWait);
  // A selection made under one filter must not be acted on under another (the admin
  // would not see who is selected): clear it whenever the filters change. Paging keeps it.
  const filterKey = FILTER_KEYS.map((k) => params.get(k) || "").join("\u0001");
  const [seenFilter, setSeenFilter] = useState(filterKey);
  if (seenFilter !== filterKey) {
    setSeenFilter(filterKey);
    setSelected(new Map());
  }

  const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  for (const k of FILTER_KEYS) if (get(k)) qs.set(k, get(k));
  const list = useData(`/admin/users?${qs}`);
  const plans = useData("/admin/plans");
  const tags = useData("/admin/tags");
  async function tagAction(path, method, body, okText) {
    try {
      await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      tags.reload();
      list.reload();
      toast.show({ kind: "success", text: okText || L("تم الحفظ", "Saved") });
    } catch (e) {
      toast.show({ kind: "error", text: errMsg(e.message, L, lang) });
    }
  }
  const planItems = plans.data?.items || [];
  const tagItems = tags.data?.items || [];
  const activeCount = FILTER_KEYS.filter((k) => get(k)).length;
  const pii = viewer.role === "super_admin";

  function setFilter(patch) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    setParams(next);
  }
  const setPage = (n) => {
    const next = new URLSearchParams(params);
    if (n > 1) next.set("page", String(n));
    else next.delete("page");
    setParams(next);
  };
  const clear = () => {
    setQ("");
    setParams(new URLSearchParams());
  };
  async function savePreset(e) {
    e.preventDefault();
    const name = presetName.trim().slice(0, 60);
    if (!name || !activeCount) return;
    const filters = Object.fromEntries(FILTER_KEYS.filter((k) => get(k)).map((k) => [k, get(k)]));
    try {
      await api("/admin/user-segments", { method: "POST", body: JSON.stringify({ name, filters }) });
      setPresetName("");
      segments.reload();
      toast.show({ kind: "success", text: L("حُفظ الفلتر لكل المديرين.", "Segment saved for all admins.") });
    } catch (err) {
      toast.show({ kind: "error", text: errMsg(err.message, L, lang) });
    }
  }
  function applyPreset(p) {
    setQ(p.filters.q || "");
    setParams(new URLSearchParams(Object.entries(p.filters).filter(([k, v]) => FILTER_KEYS.includes(k) && typeof v === "string")));
  }
  async function removePreset(p) {
    try {
      await api(`/admin/user-segments/${p.id}`, { method: "DELETE" });
      segments.reload();
    } catch (err) {
      toast.show({ kind: "error", text: errMsg(err.message, L, lang) });
    }
  }

  const items = list.data?.items || [];
  const toggle = (u, on) =>
    setSelected((m) => {
      const next = new Map(m);
      if (on) next.set(u.id, u.name);
      else next.delete(u.id);
      return next;
    });
  const allOnPage = items.length > 0 && items.every((u) => selected.has(u.id));
  const someOnPage = !allOnPage && items.some((u) => selected.has(u.id));
  const offPage = selected.size - items.filter((u) => selected.has(u.id)).length;
  const togglePage = (on) =>
    setSelected((m) => {
      const next = new Map(m);
      for (const u of items) {
        if (on) next.set(u.id, u.name);
        else next.delete(u.id);
      }
      return next;
    });
  const selectedIds = [...selected.keys()];
  const setWait = (w) => {
    setBulkWait(w);
    saveBulkWait(w);
  };
  const bulkDone = () => {
    setDialog(null);
    setWait(null);
    setSelected(new Map());
    list.reload();
  };
  const filtersNow = Object.fromEntries(FILTER_KEYS.filter((k) => get(k)).map((k) => [k, get(k)]));
  const totalPages = list.data?.totalPages || 1;
  const emailOf = (u) => (pii ? u.email : maskEmail(u.email));
  const planName = (p) => (lang === "ar" ? p.nameAr : p.nameEn) || p.code;
  const flags = (u) => (
    <>
      <span className="au-pill">{roleLabel(u.role, L)}</span>
      <span className={`au-pill${u.status !== "active" ? " au-pill-warn" : ""}`}>{statusLabel(u.status, L)}</span>
      {!u.emailVerified && <span className="au-pill au-pill-warn">{L("غير موثّق", "Unverified")}</span>}
    </>
  );
  const tagPills = (u) => (u.tags || []).map((t) => (
    <span className="au-pill" key={t.id}>
      {t.name}
    </span>
  ));

  return (
    <div className="au-panel" style={{ maxInlineSize: "none" }}>
      <div className="au-bar">
        <h2 style={{ margin: 0 }}>{L("المستخدمون", "Users")}</h2>
        <div className="au-actions">
          <button type="button" className="button button-outline" data-testid="open-import" onClick={() => setDialog({ kind: "import" })}>
            <Upload size={16} aria-hidden="true" /> {L("استيراد CSV", "Import CSV")}
          </button>
          <button type="button" className="button button-outline" data-testid="open-export" onClick={() => setDialog({ kind: "export" })}>
            <Download size={16} aria-hidden="true" /> {L("تصدير CSV", "Export CSV")}
          </button>
          <Link className="button button-accent" to="/admin/users/new" data-testid="add-user">
            <UserPlus size={16} aria-hidden="true" /> {L("إضافة مستخدم", "Add user")}
          </Link>
        </div>
      </div>

      <form
        className="au-filters"
        role="search"
        aria-label={L("بحث وتصفية المستخدمين", "Search and filter users")}
        onSubmit={(e) => {
          e.preventDefault();
          setFilter({ q: q.trim() });
        }}
      >
        <label className="au-search">
          {L("بحث بالاسم أو البريد أو اسم المستخدم", "Search name, email or username")}
          <input type="search" value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label>
          {L("الدور", "Role")}
          <select value={get("role")} onChange={(e) => setFilter({ role: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, L)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {L("الحالة", "Status")}
          <select value={get("status")} onChange={(e) => setFilter({ status: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            <option value="active">{statusLabel("active", L)}</option>
            <option value="suspended">{statusLabel("suspended", L)}</option>
            <option value="deleted">{statusLabel("deleted", L)}</option>
          </select>
        </label>
        <label>
          {L("الخطة", "Plan")}
          <select value={get("plan")} onChange={(e) => setFilter({ plan: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            {planItems.map((p) => (
              <option key={p.code} value={p.code}>
                {planName(p)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {L("المسار", "Persona")}
          <select value={get("persona")} onChange={(e) => setFilter({ persona: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            {PERSONAS.map((p) => (
              <option key={p} value={p}>
                {personaLabel(p, L)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {L("توثيق البريد", "Email verified")}
          <select value={get("emailVerified")} onChange={(e) => setFilter({ emailVerified: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            <option value="true">{L("موثّق", "Verified")}</option>
            <option value="false">{L("غير موثّق", "Not verified")}</option>
          </select>
        </label>
        <label>
          {L("الوسم", "Tag")}
          <select value={get("tag")} onChange={(e) => setFilter({ tag: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            {tagItems.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {L("النشاط", "Activity")}
          <select value={get("activity")} onChange={(e) => setFilter({ activity: e.target.value })}>
            <option value="">{L("الكل", "All")}</option>
            <option value="active_7d">{L("نشط خلال 7 أيام", "Active in the last 7 days")}</option>
            <option value="active_30d">{L("نشط خلال 30 يومًا", "Active in the last 30 days")}</option>
            <option value="inactive_30d">{L("غير نشط منذ 30 يومًا", "Inactive for 30 days")}</option>
            <option value="inactive_90d">{L("غير نشط منذ 90 يومًا", "Inactive for 90 days")}</option>
          </select>
        </label>
        <label>
          {L("انضم من", "Joined from")}
          <input type="date" value={get("joinFrom")} max={get("joinTo") || undefined} onChange={(e) => setFilter({ joinFrom: e.target.value })} />
        </label>
        <label>
          {L("انضم حتى", "Joined to")}
          <input type="date" value={get("joinTo")} min={get("joinFrom") || undefined} onChange={(e) => setFilter({ joinTo: e.target.value })} />
        </label>
        <div className="au-actions">
          <button type="submit" className="button button-accent">
            {L("بحث", "Search")}
          </button>
          {activeCount > 0 && (
            <button type="button" className="button button-outline" onClick={clear}>
              {L("مسح التصفية", "Clear filters")}
            </button>
          )}
        </div>
      </form>

      <AdminTagManager tags={tagItems} colors={tags.data?.colors || []} onAction={tagAction} />

      <section className="au-presets" aria-label={L("فلاتر محفوظة", "Saved filters")}>
        <strong>{L("فلاتر محفوظة:", "Saved filters:")}</strong>
        {presets.length === 0 && <span className="au-help">{L("لا توجد فلاتر محفوظة بعد. تُحفظ على الخادم ويراها كل المديرين.", "None yet. They are saved on the server and shared by all admins.")}</span>}
        {presets.map((p) => (
          <span className="au-actions" key={p.name}>
            <button type="button" className="button button-outline" onClick={() => applyPreset(p)}>
              {p.name}
            </button>
            <PresetCount filters={p.filters} />
            <button type="button" className="button button-outline" aria-label={L(`حذف الفلتر ${p.name}`, `Delete saved filter ${p.name}`)} onClick={() => removePreset(p)}>
              ×
            </button>
          </span>
        ))}
        {activeCount > 0 && (
          <form className="au-actions" onSubmit={savePreset}>
            <input
              aria-label={L("اسم الفلتر", "Filter name")}
              placeholder={L("اسم الفلتر", "Filter name")}
              value={presetName}
              maxLength={60}
              onChange={(e) => setPresetName(e.target.value)}
              style={{ minHeight: 44 }}
            />
            <button type="submit" className="button button-outline" disabled={!presetName.trim()}>
              {L("حفظ الفلتر الحالي", "Save current filter")}
            </button>
          </form>
        )}
      </section>

      {bulkWait && (
        <BulkWaiting
          wait={bulkWait}
          onFinish={() => setDialog({ kind: "bulk", action: bulkWait.action, wait: bulkWait })}
          onStop={() => setWait(null)}
        />
      )}
      {selected.size > 0 && (
        <BulkBar
          count={selected.size}
          offPage={offPage}
          tagTooMany={selected.size > TAG_BULK_MAX}
          onClear={() => setSelected(new Map())}
          onChoose={(k) => setDialog(k === "tag" ? { kind: "tag" } : { kind: "bulk", action: k })}
        />
      )}

      <Loadable {...stateOf(list)}>
        {items.length === 0 ? (
          <Empty
            icon={Users}
            title={activeCount ? L("لا نتائج تطابق التصفية", "No users match these filters") : L("لا يوجد مستخدمون بعد", "No users yet")}
            body={activeCount ? L("جرّب تغيير التصفية أو مسحها.", "Try changing or clearing the filters.") : L("أضف أول مستخدم من الزر أعلاه.", "Add the first user with the button above.")}
          />
        ) : (
          <>
            <table className="au-table" data-testid="users-table">
              <caption className="sr-only">{L("قائمة المستخدمين", "Users list")}</caption>
              <thead>
                <tr>
                  <th scope="col" className="au-selcol">
                    <input
                      type="checkbox"
                      checked={allOnPage}
                      ref={(el) => {
                        if (el) el.indeterminate = someOnPage;
                      }}
                      aria-label={L("تحديد كل مستخدمي هذه الصفحة", "Select all users on this page")}
                      onChange={(e) => togglePage(e.target.checked)}
                      data-testid="select-page"
                    />
                  </th>
                  <th scope="col">{L("المستخدم", "User")}</th>
                  <th scope="col">{L("البريد", "Email")}</th>
                  <th scope="col">{L("الحالة", "Status")}</th>
                  <th scope="col">{L("المسار", "Persona")}</th>
                  <th scope="col">{L("الوسوم", "Tags")}</th>
                  <th scope="col">{L("تاريخ الانضمام", "Joined")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => (
                  <tr key={u.id} data-testid="user-row">
                    <td className="au-selcol">
                      <input
                        type="checkbox"
                        checked={selected.has(u.id)}
                        aria-label={L(`تحديد ${u.name}`, `Select ${u.name}`)}
                        onChange={(e) => toggle(u, e.target.checked)}
                        data-testid="select-user"
                      />
                    </td>
                    <td>
                      <Link to={`/admin/users/${u.id}`}>
                        <strong>{u.name}</strong>
                      </Link>
                      <br />
                      <small dir="ltr">@{u.username}</small>
                    </td>
                    <td dir="ltr" style={{ textAlign: "start" }}>
                      {emailOf(u)}
                    </td>
                    <td>{flags(u)}</td>
                    <td>{u.persona ? personaLabel(u.persona, L) : ""}</td>
                    <td>{tagPills(u)}</td>
                    <td>{fmtDate(u.createdAt, lang, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="au-cards" aria-label={L("قائمة المستخدمين", "Users list")}>
              {items.map((u) => (
                <li className="au-card" key={u.id}>
                  <label className="au-check">
                    <input
                      type="checkbox"
                      checked={selected.has(u.id)}
                      onChange={(e) => toggle(u, e.target.checked)}
                      data-testid="select-user-card"
                    />
                    {L(`تحديد ${u.name}`, `Select ${u.name}`)}
                  </label>
                  <Link to={`/admin/users/${u.id}`}>
                    <strong>{u.name}</strong> <small dir="ltr">@{u.username}</small>
                  </Link>
                  <span dir="ltr" style={{ textAlign: "start" }}>
                    {emailOf(u)}
                  </span>
                  <span>{flags(u)}</span>
                  <span>{tagPills(u)}</span>
                  <small>
                    {u.persona ? `${personaLabel(u.persona, L)} · ` : ""}
                    {fmtDate(u.createdAt, lang, false)}
                  </small>
                </li>
              ))}
            </ul>
            <nav className="au-pager" aria-label={L("التنقل بين الصفحات", "Pagination")}>
              <button type="button" className="button button-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                {L("السابق", "Previous")}
              </button>
              <span role="status" aria-live="polite">
                {L(`صفحة ${page} من ${totalPages} · ${list.data?.total ?? 0} مستخدم`, `Page ${page} of ${totalPages} · ${list.data?.total ?? 0} users`)}
              </span>
              <button type="button" className="button button-outline" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                {L("التالي", "Next")}
              </button>
            </nav>
          </>
        )}
      </Loadable>
      {dialog?.kind === "bulk" && (
        <BulkDialog
          action={dialog.action}
          ids={dialog.wait ? dialog.wait.ids : selectedIds}
          plans={planItems}
          wait={dialog.wait}
          onPending={(w) => {
            setDialog(null);
            setWait(w);
          }}
          onDone={bulkDone}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "tag" && <TagBulkDialog ids={selectedIds} tags={tagItems} onDone={bulkDone} onClose={() => setDialog(null)} />}
      {dialog?.kind === "import" && <ImportDialog onDone={() => list.reload()} onClose={() => setDialog(null)} />}
      {dialog?.kind === "export" && <ExportDialog filters={filtersNow} onClose={() => setDialog(null)} />}
    </div>
  );
}
