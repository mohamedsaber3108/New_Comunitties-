// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState } from "react";
import { CheckCircle2, Bell, ArrowUpLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { useText, useApp, api } from "../core.jsx";
import { useData, AppHeading, Loadable, Empty } from "./common.jsx";
import { usePullToRefresh, PullIndicator, RefreshButton } from "../pullRefresh.jsx";
import { dateTime } from "../dates.js";

export function Notifications() {
  const [t, L] = useText();
  const { setToast, liveTick } = useApp();
  const [refresh, setRefresh] = useState(0);
  const ptr = usePullToRefresh(async () => setRefresh((x) => x + 1));
  const { data, loading, error, stale, updatedAt, reload } = useData("/notifications", refresh + liveTick);
  const [older, setOlder] = useState([]),
    [olderCursor, setOlderCursor] = useState(undefined),
    [loadingOlder, setLoadingOlder] = useState(false);
  const cursor = olderCursor === undefined ? data?.nextBefore : olderCursor;
  async function loadMore() {
    setLoadingOlder(true);
    try {
      const p = await api(`/notifications?before=${encodeURIComponent(cursor)}`);
      setOlder((x) => [...x, ...p.items]);
      setOlderCursor(p.nextBefore || null);
    } catch (e) {
      setToast(e.message);
    } finally {
      setLoadingOlder(false);
    }
  }
  const unreadCount =
    data?.unreadCount ?? (data?.items?.filter((n) => !n.readAt).length || 0);
  async function markAllRead() {
    try {
      await api("/notifications/read-all", { method: "PATCH" });
      setRefresh((x) => x + 1);
      setToast(L("تم تعليم الكل كمقروء", "Marked all as read"));
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <>
      <PullIndicator ptr={ptr} />
      <AppHeading
        eyebrow={L("ابقَ على اطلاع", "STAY IN THE LOOP")}
        title={t.notifications}
      />
      <div className="narrow-content">
        <div className="notifications-toolbar">
          <span>{unreadCount > 0 ? L(`${unreadCount} غير مقروء`, `${unreadCount} unread`) : ""}</span>
          {unreadCount > 0 && (
            <button className="button button-outline" onClick={markAllRead}>
              <CheckCircle2 size={16} />
              {L("تعليم الكل كمقروء", "Mark all read")}
            </button>
          )}
          <RefreshButton ptr={ptr} />
        </div>
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          {data?.items?.length ? (
            <div className="notifications-list">
              {[...data.items, ...older.filter((o) => !data.items.some((n) => n.id === o.id))].map((n) => (
                <Link
                  key={n.id}
                  className={`notification ${n.readAt ? "" : "unread"}`}
                  to={n.href || "/home"}
                  onClick={async () => {
                    await api(`/notifications/${n.id}/read`, {
                      method: "PATCH",
                    });
                    setRefresh((x) => x + 1);
                  }}
                >
                  <span className="notification-icon">
                    <Bell size={19} />
                  </span>
                  <span>
                    <strong dir="auto">{L(n.textAr || n.text, n.textEn || n.text)}</strong>
                    <small>{dateTime(n.createdAt, L)}</small>
                  </span>
                  <ArrowUpLeft size={18} />
                </Link>
              ))}
              {cursor && (
                <button
                  type="button"
                  className="button button-outline load-older"
                  onClick={loadMore}
                  disabled={loadingOlder}
                >
                  {L("عرض المزيد", "Show more")}
                </button>
              )}
            </div>
          ) : (
            <Empty
              icon={Bell}
              title={L("كل شيء هادئ حاليًا", "All quiet for now")}
              body={L(
                "ستظهر هنا تحديثات أنشطتك وتفاعلاتك.",
                "Updates about your activity and interactions will appear here.",
              )}
            />
          )}
        </Loadable>
      </div>
    </>
  );
}
