// /admin/growth/content: programs, rooms and partners (database rows with a published flag),
// offers and member perks. List, publish and unpublish (programs, rooms, partners), edit, delete
// with a confirmation. New and edit forms are in ContentForm.jsx.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus, FileText } from "lucide-react";
import { Empty, TabPanel } from "../../ui.jsx";
import { ConfirmDialog, useKit } from "../communities/kit.jsx";
import { CMS_TYPES, TYPES, TYPE_LABEL, TYPE_ONE, errorText } from "./fields.js";

const BASE = "/admin/growth/content";

export default function EntitiesList() {
  const { L, api, lang, useData, Loadable, stateOf, Tabs, setToast, celebrate } = useKit();
  const [params, setParams] = useSearchParams();
  const asked = params.get("type");
  const type = TYPES.includes(asked) ? asked : "programs";
  const [refresh, setRefresh] = useState(0);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const url = CMS_TYPES.includes(type) ? `/admin/cms/${type}` : `/admin/${type}`;
  const list = useData(url, refresh);
  const items = list.data?.items || [];
  const isCms = CMS_TYPES.includes(type);
  const title = (r) => (type === "offers" ? r.title : L(r.titleAr, r.titleEn));

  async function toggle(r) {
    setBusy(true);
    try {
      await api(`/admin/cms/${type}/${r.id}/${r.published ? "unpublish" : "publish"}`, { method: "POST", body: "{}" });
      celebrate(r.published ? L("أُلغي النشر", "Unpublished") : L("تم النشر", "Published"));
      setRefresh((n) => n + 1);
    } catch (e) {
      setToast(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  async function remove(r) {
    setBusy(true);
    try {
      await api(`${url}/${r.id}`, { method: "DELETE" });
      celebrate(L("تم الحذف", "Deleted"));
      setRefresh((n) => n + 1);
    } catch (e) {
      setToast(errorText(e, lang));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }
  const one = L(...TYPE_ONE[type]);
  return (
    <div className="comm-admin" data-testid="admin-entities">
      <Tabs
        id="entities"
        label={L("أنواع المحتوى", "Content types")}
        tabs={TYPES.map((k) => [k, L(...TYPE_LABEL[k])])}
        value={type}
        onChange={(k) => setParams(k === "programs" ? {} : { type: k })}
      />
      <TabPanel id="entities" value={type}>
      <div className="comm-toolbar">
        <p className="muted">
          {isCms
            ? L("المنشور فقط يظهر في الموقع. يمكنك إلغاء النشر دون حذف.", "Only published items show on the site. You can unpublish without deleting.")
            : type === "offers"
              ? L("العروض المنشورة فقط تظهر للأعضاء. عرض له مطالبات لا يُحذف: أوقف نشره.", "Only published offers show to members. An offer with claims cannot be deleted: unpublish it.")
              : L("المزايا المنشورة فقط تظهر للأعضاء. ميزة لها طلبات لا تُحذف: أرشفها.", "Only published perks show to members. A perk with applications cannot be deleted: archive it.")}
        </p>
        {type !== "offers" && (
          <Link className="button" to={`${BASE}/${type}/new`}>
            <Plus size={16} aria-hidden="true" /> {L(`${one} جديد`, `New ${one}`)}
          </Link>
        )}
      </div>
      <Loadable {...stateOf(list)}>
        {items.length === 0 ? (
          <Empty
            icon={FileText}
            title={L("لا يوجد شيء بعد", "Nothing here yet")}
            body={type === "offers" ? L("أنشئ العروض من تبويب العروض.", "Create offers from the Offers tab.") : undefined}
            action={
              type !== "offers" ? (
                <Link className="button" to={`${BASE}/${type}/new`}>
                  {L(`${one} جديد`, `New ${one}`)}
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="comm-table-wrap">
            <table className="comm-table">
              <caption className="sr-only">{L(...TYPE_LABEL[type])}</caption>
              <thead>
                <tr>
                  <th scope="col">{L("العنوان", "Title")}</th>
                  <th scope="col">{type === "offers" ? L("المتبقي", "Remaining") : L("المعرّف", "Slug")}</th>
                  <th scope="col">{L("الحالة", "Status")}</th>
                  <th scope="col">{L("إجراءات", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => {
                  const name = title(r);
                  const on = isCms ? r.published : r.status === "published";
                  return (
                    <tr key={r.id} data-slug={r.slug || r.id}>
                      <th scope="row" dir="auto">
                        {name}
                      </th>
                      <td dir="ltr">{type === "offers" ? r.remaining : r.slug}</td>
                      <td>
                        <span className={`comm-badge${on ? "" : " is-off"}`}>
                          {isCms ? (on ? L("منشور", "Published") : L("مسودة", "Draft")) : r.status}
                        </span>
                      </td>
                      <td>
                        <div className="comm-actions">
                          <Link className="button button-outline" to={`${BASE}/${type}/${r.id}`} aria-label={`${L("تعديل", "Edit")} ${name}`}>
                            {L("تعديل", "Edit")}
                          </Link>
                          {isCms && (
                            <button type="button" className="button button-outline" disabled={busy} onClick={() => toggle(r)} aria-label={`${r.published ? L("إلغاء نشر", "Unpublish") : L("نشر", "Publish")} ${name}`}>
                              {r.published ? L("إلغاء النشر", "Unpublish") : L("نشر", "Publish")}
                            </button>
                          )}
                          <button type="button" className="button button-outline" disabled={busy} onClick={() => setConfirm(r)} aria-label={`${L("حذف", "Delete")} ${name}`}>
                            {L("حذف", "Delete")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Loadable>
      </TabPanel>
      {confirm && (
        <ConfirmDialog
          title={L("حذف نهائي؟", "Delete for good?")}
          lines={[title(confirm), L("لا يمكن التراجع عن الحذف. يُسجَّل الإجراء في سجل التدقيق.", "This cannot be undone. The action is written to the audit log.")]}
          confirmLabel={L("حذف", "Delete")}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => remove(confirm)}
        />
      )}
    </div>
  );
}
