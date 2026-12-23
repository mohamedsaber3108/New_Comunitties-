/* eslint-disable react/prop-types */
// Per-community roles: current owners and moderators, and a member search to
// grant a role. Admins search all accounts; a community owner searches the
// public member directory.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { UserPlus } from "lucide-react";
import { ConfirmDialog, useKit } from "./kit.jsx";

export default function RolesPanel({ communityId }) {
  const { L, api, useData, Loadable, stateOf, user, fail, celebrate } = useKit();
  const [refresh, setRefresh] = useState(0);
  const roles = useData(`/admin/communities/${communityId}/roles`, refresh);
  const [q, setQ] = useState("");
  const [found, setFound] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [revoke, setRevoke] = useState(null);
  const [busy, setBusy] = useState(false);
  const isAdmin = user.role === "admin" || user.role === "super_admin";
  const items = roles.data?.items || [];
  const roleName = (r) => (r === "owner" ? L("مالك", "Owner") : L("مشرف", "Moderator"));
  const who = (u) => u?.name || u?.username || "?";

  async function search(e) {
    e.preventDefault();
    const text = q.trim();
    if (text.length < 2) return;
    setSearching(true);
    setSearchError(false);
    try {
      const r = isAdmin
        ? await api(`/admin/users?${new URLSearchParams({ q: text, pageSize: "8" })}`)
        : await api(`/members?${new URLSearchParams({ q: text, limit: "8" })}`);
      setFound((r.items || []).map((m) => ({ id: m.id, name: m.name, username: m.username })));
    } catch {
      setFound(null);
      setSearchError(true);
    } finally {
      setSearching(false);
    }
  }

  async function grant(m, role) {
    setBusy(true);
    try {
      await api(`/admin/communities/${communityId}/roles`, { method: "POST", body: JSON.stringify({ userId: m.id, role }) });
      celebrate(L(`تم تعيين ${who(m)}: ${roleName(role)}`, `${who(m)} is now ${roleName(role)}`));
      setRefresh((n) => n + 1);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function doRevoke() {
    const row = revoke;
    setBusy(true);
    try {
      await api(`/admin/communities/${communityId}/roles/${row.userId}`, { method: "DELETE" });
      celebrate(L("أُزيل الدور", "Role removed"));
      setRefresh((n) => n + 1);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      setRevoke(null);
    }
  }

  return (
    <div className="comm-roles">
      <h2>{L("أدوار المجتمع", "Community roles")}</h2>
      <Loadable {...stateOf(roles)}>
        {items.length === 0 ? (
          <p className="muted">{L("لا يوجد مالكون أو مشرفون بعد.", "No owners or moderators yet.")}</p>
        ) : (
          <ul className="comm-role-list" aria-label={L("الأدوار الحالية", "Current roles")}>
            {items.map((r) => (
              <li key={r.userId} data-role={r.role}>
                <span dir="auto">
                  <strong>{who(r.user)}</strong> {r.user?.username ? <small dir="ltr">@{r.user.username}</small> : null}
                </span>
                <span className="comm-badge">{roleName(r.role)}</span>
                <button type="button" className="button button-outline" disabled={busy} onClick={() => setRevoke(r)} aria-label={`${L("إزالة دور", "Revoke role of")} ${who(r.user)}`}>
                  {L("إزالة", "Revoke")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Loadable>

      <form className="comm-search" role="search" onSubmit={search} aria-label={L("البحث عن عضو", "Find a member")}>
        <label>
          {L("ابحث عن عضو بالاسم أو اسم المستخدم", "Search members by name or username")}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} />
        </label>
        <button type="submit" className="button button-outline" disabled={searching || q.trim().length < 2}>
          {searching ? L("جارٍ البحث…", "Searching…") : L("بحث", "Search")}
        </button>
      </form>
      {searchError && <p role="alert">{L("تعذّر البحث. حاول مرة أخرى.", "Search failed. Try again.")}</p>}
      {found && (
        <div role="status" aria-live="polite">
          {found.length === 0 ? (
            <p className="muted">{L("لا نتائج.", "No matches.")}</p>
          ) : (
            <ul className="comm-role-list" aria-label={L("نتائج البحث", "Search results")}>
              {found.map((m) => (
                <li key={m.id}>
                  <span dir="auto">
                    <strong>{who(m)}</strong> {m.username ? <small dir="ltr">@{m.username}</small> : null}
                  </span>
                  <span className="comm-actions">
                    <button type="button" className="button button-outline" disabled={busy} onClick={() => grant(m, "moderator")} aria-label={`${L("تعيين مشرف", "Make moderator")}: ${who(m)}`}>
                      <UserPlus size={14} aria-hidden="true" /> {L("مشرف", "Moderator")}
                    </button>
                    <button type="button" className="button button-outline" disabled={busy} onClick={() => grant(m, "owner")} aria-label={`${L("تعيين مالك", "Make owner")}: ${who(m)}`}>
                      <UserPlus size={14} aria-hidden="true" /> {L("مالك", "Owner")}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {revoke && (
        <ConfirmDialog
          title={L("إزالة الدور؟", "Remove this role?")}
          lines={[`${who(revoke.user)}: ${roleName(revoke.role)}`]}
          confirmLabel={L("إزالة", "Revoke")}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy}
          onCancel={() => setRevoke(null)}
          onConfirm={doRevoke}
        />
      )}
    </div>
  );
}
