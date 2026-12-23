// /admin/content: the global queue of posts and comments with filters, paging,
// per-row hide / unhide / delete and bulk actions (at most 50 per request).
// Filters live in the address, so Back and reload keep them.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Inbox } from "lucide-react";
import { Empty } from "../../ui.jsx";
import { ConfirmDialog, Pager, codeText, fmtDate, useKit } from "./kit.jsx";

const PAGE_SIZE = 20;
const BULK_MAX = 50;
const FILTERS = ["type", "status", "community", "author", "q", "from", "to", "reported"];

export default function ContentQueue() {
  const { L, lang, api, useData, Loadable, stateOf, fail, celebrate } = useKit();
  const [params, setParams] = useSearchParams();
  const applied = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) || ""]));
  const page = Math.max(1, Number.parseInt(params.get("page"), 10) || 1);
  const [draft, setDraft] = useState(applied);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState(() => new Map());
  const [confirm, setConfirm] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState(null);

  const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  for (const k of FILTERS) {
    if (!applied[k]) continue;
    if (k === "from") qs.set(k, new Date(`${applied[k]}T00:00:00`).toISOString());
    else if (k === "to") qs.set(k, new Date(`${applied[k]}T23:59:59.999`).toISOString());
    else qs.set(k, applied[k]);
  }
  const list = useData(`/admin/content?${qs}`, refresh);
  const items = list.data?.items || [];
  const total = list.data?.total || 0;
  const key = (it) => `${it.type}:${it.id}`;
  const statusName = (s) => ({ published: L("منشور", "Published"), hidden: L("مخفي", "Hidden"), held: L("معلّق", "Held"), deleted: L("محذوف", "Deleted") })[s] || s;
  const typeName = (x) => (x === "post" ? L("منشور", "Post") : L("تعليق", "Comment"));

  function apply(e) {
    e.preventDefault();
    const next = new URLSearchParams();
    for (const k of FILTERS) if (draft[k]) next.set(k, draft[k]);
    setParams(next);
    setSelected(new Map());
  }
  function clear() {
    setDraft(Object.fromEntries(FILTERS.map((k) => [k, ""])));
    setParams(new URLSearchParams());
    setSelected(new Map());
  }
  function goPage(p) {
    const next = new URLSearchParams(params);
    next.set("page", String(p));
    setParams(next);
  }

  function toggle(it) {
    setSelected((m) => {
      const n = new Map(m);
      if (n.has(key(it))) n.delete(key(it));
      else if (n.size < BULK_MAX) n.set(key(it), it);
      return n;
    });
  }
  const pageAll = items.length > 0 && items.every((it) => selected.has(key(it)));
  function togglePage() {
    setSelected((m) => {
      const n = new Map(m);
      if (pageAll) items.forEach((it) => n.delete(key(it)));
      else for (const it of items) if (n.size < BULK_MAX) n.set(key(it), it);
      return n;
    });
  }

  const verb = (a) => ({ hide: L("إخفاء", "Hide"), unhide: L("إظهار", "Unhide"), delete: L("حذف", "Delete") })[a];
  function ask(action, rows) {
    setCode("");
    setConfirm({ action, rows });
  }

  const run1 = (action, it) => run(action, [it]);
  async function run(action, rows) {
    setBusy(true);
    try {
      const r = await api("/admin/content/bulk", {
        method: "POST",
        body: JSON.stringify({ action, items: rows.map((x) => ({ type: x.type, id: x.id })), ...(action === "delete" && code.trim() ? { mfaCode: code.trim() } : {}) }),
      });
      const byKey = new Map(rows.map((x) => [key(x), x]));
      setOutcome({
        action,
        okCount: r.okCount,
        failed: r.results.filter((x) => !x.ok).map((x) => ({ ...x, row: byKey.get(`${x.type}:${x.id}`) })),
      });
      if (r.okCount) celebrate(L(`تم: ${r.okCount} من ${r.results.length}`, `Done: ${r.okCount} of ${r.results.length}`));
      setSelected(new Map());
      setConfirm(null);
      setRefresh((n) => n + 1);
    } catch (e) {
      // A missing or wrong code keeps the dialog open so it can be retried.
      fail(e);
      if (!["mfa_code_required", "invalid_mfa_code"].includes(e.message)) setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  const setD = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const nSel = selected.size;

  return (
    <div className="comm-admin">
      <form className="comm-filters" role="search" aria-label={L("فلاتر المحتوى", "Content filters")} onSubmit={apply}>
        <label>
          {L("النوع", "Type")}
          <select value={draft.type} onChange={setD("type")}>
            <option value="">{L("الكل", "All")}</option>
            <option value="post">{L("منشورات", "Posts")}</option>
            <option value="comment">{L("تعليقات", "Comments")}</option>
          </select>
        </label>
        <label>
          {L("الحالة", "Status")}
          <select value={draft.status} onChange={setD("status")}>
            <option value="">{L("الكل", "All")}</option>
            {["published", "hidden", "held", "deleted"].map((s) => (
              <option key={s} value={s}>
                {statusName(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {L("المجتمع (المعرّف)", "Community (slug)")}
          <input dir="ltr" value={draft.community} onChange={setD("community")} maxLength={64} />
        </label>
        <label>
          {L("الكاتب (اسم المستخدم)", "Author (username)")}
          <input dir="ltr" value={draft.author} onChange={setD("author")} maxLength={50} />
        </label>
        <label>
          {L("نص", "Text")}
          <input dir="auto" value={draft.q} onChange={setD("q")} maxLength={100} />
        </label>
        <label>
          {L("من تاريخ", "From")}
          <input type="date" value={draft.from} onChange={setD("from")} />
        </label>
        <label>
          {L("إلى تاريخ", "To")}
          <input type="date" value={draft.to} onChange={setD("to")} />
        </label>
        <label className="comm-check">
          <input type="checkbox" checked={draft.reported === "true"} onChange={(e) => setDraft((d) => ({ ...d, reported: e.target.checked ? "true" : "" }))} />
          {L("المبلّغ عنه أو الموسوم فقط", "Reported or flagged only")}
        </label>
        <div className="comm-actions">
          <button type="submit" className="button">
            {L("تطبيق", "Apply")}
          </button>
          <button type="button" className="button button-outline" onClick={clear}>
            {L("مسح", "Clear")}
          </button>
        </div>
      </form>

      {outcome && (
        <div className="comm-outcome" role="status" aria-live="polite">
          <strong>
            {verb(outcome.action)}: {L(`نجح ${outcome.okCount}، وفشل ${outcome.failed.length}`, `${outcome.okCount} done, ${outcome.failed.length} failed`)}
          </strong>
          {outcome.failed.length > 0 && (
            <ul aria-label={L("العناصر التي فشلت", "Items that failed")}>
              {outcome.failed.map((f) => (
                <li key={`${f.type}:${f.id}`}>
                  <span dir="auto">
                    {typeName(f.type)}: {f.row ? f.row.body.slice(0, 60) : f.id}
                  </span>{" "}
                  <em>{codeText(f.error, lang)}</em>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="button button-outline" onClick={() => setOutcome(null)}>
            {L("إغلاق", "Dismiss")}
          </button>
        </div>
      )}

      <div className="comm-bulkbar" role="group" aria-label={L("إجراءات جماعية", "Bulk actions")}>
        <span role="status" aria-live="polite">
          {L(`المحدد: ${nSel} من ${BULK_MAX}`, `${nSel} selected (max ${BULK_MAX})`)}
        </span>
        {["hide", "unhide", "delete"].map((a) => (
          <button key={a} type="button" className="button button-outline" disabled={nSel === 0 || busy} onClick={() => ask(a, [...selected.values()])}>
            {verb(a)}
          </button>
        ))}
        {nSel > 0 && (
          <button type="button" className="button button-outline" onClick={() => setSelected(new Map())}>
            {L("إلغاء التحديد", "Clear selection")}
          </button>
        )}
      </div>

      <Loadable {...stateOf(list)}>
        {items.length === 0 ? (
          <Empty
            icon={Inbox}
            title={L("لا يوجد محتوى بهذه الفلاتر", "Nothing matches these filters")}
            action={
              <button type="button" className="button button-outline" onClick={clear}>
                {L("مسح الفلاتر", "Clear filters")}
              </button>
            }
          />
        ) : (
          <div className="comm-table-wrap">
            <table className="comm-table">
              <caption className="sr-only">{L("قائمة المحتوى", "Content queue")}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <input type="checkbox" checked={pageAll} onChange={togglePage} aria-label={L("تحديد كل الصفحة", "Select the whole page")} />
                  </th>
                  <th scope="col">{L("المحتوى", "Content")}</th>
                  <th scope="col">{L("المجتمع", "Community")}</th>
                  <th scope="col">{L("الكاتب", "Author")}</th>
                  <th scope="col">{L("الحالة", "Status")}</th>
                  <th scope="col">{L("التاريخ", "Date")}</th>
                  <th scope="col">{L("إجراءات", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={key(it)} data-id={it.id} data-status={it.status}>
                    <td>
                      <input type="checkbox" checked={selected.has(key(it))} onChange={() => toggle(it)} aria-label={`${L("تحديد", "Select")} ${typeName(it.type)}: ${it.body.slice(0, 40)}`} />
                    </td>
                    <td className="comm-body">
                      <span className="comm-badge">{typeName(it.type)}</span>
                      {it.reported && <span className="comm-badge is-warn">{L("مبلّغ عنه", "Reported")}</span>}
                      {it.flagged && <span className="comm-badge is-warn">{L("موسوم", "Flagged")}</span>}
                      <span dir="auto" className="comm-excerpt">
                        {it.body}
                      </span>
                    </td>
                    <td dir="auto">{it.community ? L(it.community.nameAr, it.community.nameEn) : "—"}</td>
                    <td dir="auto">{it.author?.name || it.author?.username || "—"}</td>
                    <td>
                      <span className={`comm-badge${it.status === "published" ? "" : " is-off"}`}>{statusName(it.status)}</span>
                    </td>
                    <td>{fmtDate(it.createdAt, lang)}</td>
                    <td>
                      <div className="comm-actions">
                        {["published", "held"].includes(it.status) && (
                          <button type="button" className="button button-outline" onClick={() => run1("hide", it)} disabled={busy} aria-label={`${verb("hide")}: ${it.body.slice(0, 40)}`}>
                            {verb("hide")}
                          </button>
                        )}
                        {["hidden", "held"].includes(it.status) && (
                          <button type="button" className="button button-outline" onClick={() => run1("unhide", it)} disabled={busy} aria-label={`${verb("unhide")}: ${it.body.slice(0, 40)}`}>
                            {verb("unhide")}
                          </button>
                        )}
                        {it.status !== "deleted" && (
                          <button type="button" className="button button-outline" onClick={() => ask("delete", [it])} disabled={busy} aria-label={`${verb("delete")}: ${it.body.slice(0, 40)}`}>
                            {verb("delete")}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={goPage} />
        <p className="muted">
          {L(`الإجمالي: ${total}`, `Total: ${total}`)} · <Link to="/admin/content/rules">{L("قواعد المحتوى", "Content rules")}</Link>
        </p>
      </Loadable>

      {confirm && (
        <ConfirmDialog
          title={`${verb(confirm.action)}: ${L(`${confirm.rows.length} عنصر`, `${confirm.rows.length} item${confirm.rows.length === 1 ? "" : "s"}`)}`}
          lines={[
            L(`سيتم ${verb(confirm.action)} ${confirm.rows.length} عنصر.`, `This will ${verb(confirm.action).toLowerCase()} ${confirm.rows.length} item${confirm.rows.length === 1 ? "" : "s"}.`),
            confirm.action === "delete" ? L("الحذف لا يمكن التراجع عنه من هنا.", "Deleting cannot be undone from here.") : L("يمكن التراجع لاحقًا.", "You can undo this later."),
          ]}
          confirmLabel={verb(confirm.action)}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run(confirm.action, confirm.rows)}
        >
          {confirm.action === "delete" && (
            <label>
              {L("رمز التحقق بخطوتين (إن كان مفعّلًا)", "Two-step code (if two-step sign-in is on)")}
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={32} dir="ltr" />
            </label>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
