// /admin/communities: every community (archived too) with members, status,
// visibility and owners; create, edit, archive and unarchive.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Users } from "lucide-react";
import { Empty } from "../../ui.jsx";
import { ConfirmDialog, useKit } from "./kit.jsx";

export default function CommunitiesList() {
  const { L, api, useData, Loadable, stateOf, setToast, celebrate } = useKit();
  const [refresh, setRefresh] = useState(0);
  const list = useData("/admin/communities", refresh);
  const [owners, setOwners] = useState({});
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const items = list.data?.items || [];

  // Owners come from each community's roles list (one small request each).
  const ids = items.map((c) => c.id).join(",");
  useEffect(() => {
    if (!ids) return undefined;
    let live = true;
    Promise.all(
      ids.split(",").map((id) =>
        api(`/admin/communities/${id}/roles`)
          .then((r) => [id, (r.items || []).filter((x) => x.role === "owner").map((x) => x.user?.name || x.user?.username || "?")])
          .catch(() => [id, null]),
      ),
    ).then((rows) => live && setOwners(Object.fromEntries(rows)));
    return () => {
      live = false;
    };
  }, [ids, refresh, api]);

  async function toggle(c) {
    setBusy(true);
    try {
      await api(`/admin/communities/${c.id}/${c.archivedAt ? "unarchive" : "archive"}`, { method: "POST", body: "{}" });
      celebrate(c.archivedAt ? L("أُعيد تفعيل المجتمع", "Community restored") : L("أُرشف المجتمع", "Community archived"));
      setRefresh((n) => n + 1);
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  return (
    <div className="comm-admin">
      <div className="comm-toolbar">
        <p className="muted">{L("المجتمعات المؤرشفة لا تظهر في القائمة العامة وتبقى بياناتها.", "Archived communities leave the public list; their data is kept.")}</p>
        <Link className="button" to="/admin/communities/new">
          <Plus size={16} aria-hidden="true" /> {L("مجتمع جديد", "New community")}
        </Link>
      </div>
      <Loadable {...stateOf(list)}>
        {items.length === 0 ? (
          <Empty
            icon={Users}
            title={L("لا توجد مجتمعات بعد", "No communities yet")}
            body={L("أنشئ أول مجتمع.", "Create the first community.")}
            action={
              <Link className="button" to="/admin/communities/new">
                {L("مجتمع جديد", "New community")}
              </Link>
            }
          />
        ) : (
          <div className="comm-table-wrap">
            <table className="comm-table">
              <caption className="sr-only">{L("المجتمعات", "Communities")}</caption>
              <thead>
                <tr>
                  <th scope="col">{L("الاسم", "Name")}</th>
                  <th scope="col">{L("المعرّف", "Slug")}</th>
                  <th scope="col">{L("الأعضاء", "Members")}</th>
                  <th scope="col">{L("الحالة", "Status")}</th>
                  <th scope="col">{L("الظهور", "Visibility")}</th>
                  <th scope="col">{L("المالكون", "Owners")}</th>
                  <th scope="col">{L("إجراءات", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => {
                  const name = L(c.nameAr, c.nameEn);
                  const o = owners[c.id];
                  return (
                    <tr key={c.id} data-slug={c.slug}>
                      <th scope="row">
                        <span className="comm-dot" style={{ background: c.accent }} aria-hidden="true" /> <span dir="auto">{name}</span>
                      </th>
                      <td dir="ltr">{c.slug}</td>
                      <td>{c.members}</td>
                      <td>
                        <span className={`comm-badge${c.archivedAt ? " is-off" : ""}`}>{c.archivedAt ? L("مؤرشف", "Archived") : L("نشط", "Active")}</span>
                      </td>
                      <td>{c.visibility === "private" ? L("خاص", "Private") : L("عام", "Public")}</td>
                      <td dir="auto">{o === undefined ? "…" : o?.length ? o.join(", ") : "—"}</td>
                      <td>
                        <div className="comm-actions">
                          <Link className="button button-outline" to={`/admin/communities/${c.id}`} aria-label={`${L("تعديل", "Edit")} ${name}`}>
                            {L("تعديل", "Edit")}
                          </Link>
                          <button
                            type="button"
                            className="button button-outline"
                            aria-label={`${c.archivedAt ? L("إلغاء أرشفة", "Unarchive") : L("أرشفة", "Archive")} ${name}`}
                            onClick={() => (c.archivedAt ? toggle(c) : setConfirm(c))}
                            disabled={busy}
                          >
                            {c.archivedAt ? L("إلغاء الأرشفة", "Unarchive") : L("أرشفة", "Archive")}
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
      {confirm && (
        <ConfirmDialog
          title={L("أرشفة المجتمع؟", "Archive this community?")}
          lines={[
            `${L(confirm.nameAr, confirm.nameEn)} (${confirm.slug})`,
            L("سيختفي من القائمة العامة ولن يقبل منشورات جديدة. البيانات تبقى ويمكن التراجع.", "It leaves the public list and stops taking new posts. Data is kept and you can undo this."),
          ]}
          confirmLabel={L("أرشفة", "Archive")}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => toggle(confirm)}
        />
      )}
    </div>
  );
}
