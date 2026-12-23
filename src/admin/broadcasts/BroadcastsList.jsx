// /admin/growth/broadcasts: every broadcast with status and progress.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Megaphone, Plus } from "lucide-react";
import { Empty } from "../../ui.jsx";
import { useBc, StatusChip, channelName, fmtWhen, fmtNum, statusName, Pager, BASE } from "./kit.jsx";

export default function BroadcastsList() {
  const { L, lang, useData, Loadable, stateOf } = useBc();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const list = useData(`/admin/broadcasts?page=${page}${status ? `&status=${status}` : ""}`);
  const items = list.data?.items || [];
  return (
    <div className="bc-page comm-admin">
      <div className="comm-toolbar">
        <p className="muted">{L("رسائل جماعية لشرائح من الأعضاء النشطين، بنص عادي.", "Plain-text messages to a segment of active members.")}</p>
        <div className="bc-actions">
          <Link className="button button-outline" to={`${BASE}/templates`}>
            {L("القوالب", "Templates")}
          </Link>
          <Link className="button" to={`${BASE}/new`}>
            <Plus size={16} aria-hidden="true" /> {L("رسالة جماعية جديدة", "New broadcast")}
          </Link>
        </div>
      </div>
      <label>
        {L("الحالة", "Status")}{" "}
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{L("الكل", "All")}</option>
          {["draft", "scheduled", "sending", "sent", "canceled"].map((s) => (
            <option key={s} value={s}>
              {statusName(L, s)}
            </option>
          ))}
        </select>
      </label>
      <Loadable {...stateOf(list)}>
        {items.length === 0 ? (
          <Empty
            icon={Megaphone}
            title={L("لا توجد رسائل جماعية", "No broadcasts yet")}
            body={L("أنشئ أول رسالة وحدد من سيستلمها.", "Create the first one and choose who gets it.")}
            action={
              <Link className="button" to={`${BASE}/new`}>
                {L("رسالة جماعية جديدة", "New broadcast")}
              </Link>
            }
          />
        ) : (
          <div className="comm-table-wrap">
            <table className="comm-table">
              <caption className="sr-only">{L("الرسائل الجماعية", "Broadcasts")}</caption>
              <thead>
                <tr>
                  <th scope="col">{L("العنوان", "Subject")}</th>
                  <th scope="col">{L("القناة", "Channel")}</th>
                  <th scope="col">{L("الحالة", "Status")}</th>
                  <th scope="col">{L("المستلمون", "Recipients")}</th>
                  <th scope="col">{L("المرسل", "Sent")}</th>
                  <th scope="col">{L("الموعد", "When")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((b) => {
                  const title = L(b.subjectAr || b.subjectEn || b.bodyAr, b.subjectEn || b.subjectAr || b.bodyEn) || "—";
                  return (
                    <tr key={b.id} data-id={b.id}>
                      <th scope="row" dir="auto">
                        <Link to={`${BASE}/${b.id}`}>{title.slice(0, 80)}</Link>
                      </th>
                      <td>{channelName(L, b.channel)}</td>
                      <td>
                        <StatusChip status={b.status} />
                      </td>
                      <td>{b.status === "draft" ? "—" : fmtNum(b.recipientCount, lang)}</td>
                      <td>{b.status === "draft" ? "—" : fmtNum(b.sentCount, lang)}</td>
                      <td>{fmtWhen(b.scheduledAt || b.createdAt, lang)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Loadable>
      <Pager page={page} pageSize={list.data?.pageSize || 25} total={list.data?.total || 0} onPage={setPage} />
    </div>
  );
}
