// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState, useEffect } from "react";
import { Users, Layers, Building2, Plus, MessageCircle, UserRound, CalendarDays, BadgeCheck, ChartNoAxesCombined, ArrowUpLeft, FileText, Gift, Info } from "lucide-react";
import { Link } from "react-router-dom";
import { Tabs, TabPanel } from "../ui.jsx";
import { useText, useApp, api, personaData } from "../core.jsx";
import { useData, Loadable, stateOf, Empty, Num, useTabParam, AppHeading } from "./common.jsx";
import { ask } from "../ask.jsx";
import { day, eventTime } from "../dates.js";
import { statusLabel } from "../statusLabels.js";

// Tab list of the participation panels (some depend on a feature flag).
// They are tabs of /me/activity (MeActivityPage).
function participationTabs(L, flag) {
  return [
    ["groups", L("المجموعات والفروع", "Groups & chapters")],
    ["rooms", L("طلبات الغرف", "Room applications"), "rooms_applications"],
    ["searches", L("البحث المحفوظ", "Saved searches"), "saved_searches"],
    ["preferences", L("تفضيلات الإشعارات", "Notification preferences")],
    ["partnerships", L("الشراكات", "Partnerships"), "partnership_requests"],
    ["teams", L("فرق المؤسسات", "Organization teams")],
  ].filter(([, , flagKey]) => !flagKey || flag(flagKey));
}
function ParticipationPanels({ tab }) {
  const [t, L] = useText();
  const { user, setToast } = useApp();
  const [refresh, setRefresh] = useState(0);
  const [roomText, setRoomText] = useState({}),
    [searchForm, setSearchForm] = useState({ label: "", query: "" });
  const [partnerForm, setPartnerForm] = useState({
    organizationName: "",
    contactEmail: user?.email || "",
    objective: "",
  });
  const groups = useData("/groups", refresh),
    roomList = useData("/curated-rooms", refresh),
    saved = useData("/saved-searches", refresh),
    preferences = useData("/notification-preferences", refresh),
    partnerships = useData("/partnerships/mine", refresh),
    organizations = useData("/organizations/mine", refresh);
  const [prefs, setPrefs] = useState(null);
  useEffect(() => {
    if (preferences.data?.item) setPrefs(preferences.data.item);
  }, [preferences.data]);
  async function run(url, options, message) {
    try {
      await api(url, options);
      setRefresh((x) => x + 1);
      setToast(message);
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <>
      {tab === "groups" && (
        <Loadable {...stateOf(groups)}>
          <div className="directory-grid">
            {groups.data?.items?.map((g) => (
              <article className="directory-card" key={g.id}>
                <div className="directory-card-top">
                  <span className="directory-icon">
                    <Users size={22} />
                  </span>
                  <span className="directory-index">
                    {g.type?.toUpperCase()}
                  </span>
                </div>
                <h2>{L(g.nameAr, g.nameEn)}</h2>
                <p dir="auto">{g.description}</p>
                <div className="directory-meta">
                  <span>
                    {g.Community?.nameEn} · {g.visibility}
                  </span>
                </div>
                <button
                  className="button button-accent small-button"
                  onClick={() =>
                    run(
                      `/groups/${g.id}/join`,
                      {
                        method:
                          g.membership && g.membership.status !== "left"
                            ? "DELETE"
                            : "POST",
                      },
                      g.membership
                        ? L("تم تحديث العضوية", "Membership updated")
                        : L("تم إرسال طلب الانضمام", "Join request sent"),
                    )
                  }
                >
                  {g.membership && g.membership.status !== "left"
                    ? L("مغادرة", "Leave")
                    : L("انضم", "Join")}
                </button>
                {g.membership && (
                  <small>
                    {L("الحالة", "Status")}: {statusLabel(g.membership.status, L)}
                  </small>
                )}
              </article>
            ))}
          </div>
        </Loadable>
      )}
      {tab === "rooms" && (
        <Loadable {...stateOf(roomList)}>
          <div className="directory-grid">
            {roomList.data?.items?.map((room) => (
              <article className="directory-card" key={room.id}>
                <div className="directory-card-top">
                  <span className="directory-icon">
                    <Layers size={22} />
                  </span>
                  <span className="directory-index">CURATED ROOM</span>
                </div>
                <h2 dir="auto">{room.title}</h2>
                <p dir="auto">{room.description}</p>
                <div className="directory-meta">
                  <span>
                    {room.Community?.nameEn} · {room.capacity}{" "}
                    {L("مقعد", "seats")}
                  </span>
                </div>
                {room.application ? (
                  <RoomApplicationStatus
                    application={room.application}
                    onChanged={() => setRefresh((x) => x + 1)}
                  />
                ) : (
                  <>
                    <textarea
                      value={roomText[room.id] || ""}
                      onChange={(e) =>
                        setRoomText({ ...roomText, [room.id]: e.target.value })
                      }
                      placeholder={L(
                        "اشرح لماذا تريد المشاركة (20 حرفًا على الأقل)",
                        "Why do you want to join? (20 characters minimum)",
                      )}
                    />
                    <button
                      className="button button-accent small-button"
                      onClick={() =>
                        run(
                          `/curated-rooms/${room.id}/applications`,
                          {
                            method: "POST",
                            body: JSON.stringify({
                              motivation: roomText[room.id] || "",
                            }),
                          },
                          L("تم إرسال الطلب للمراجعة", "Application submitted"),
                        )
                      }
                    >
                      {L("قدّم طلبًا", "Apply")}
                    </button>
                  </>
                )}
              </article>
            ))}
          </div>
        </Loadable>
      )}
      {tab === "searches" && (
        <div className="settings-form">
          <h2>{L("احفظ بحثًا للعودة إليه", "Save a search for later")}</h2>
          <div className="form-columns">
            <label>
              {L("اسم البحث", "Label")}
              <input
                value={searchForm.label}
                onChange={(e) =>
                  setSearchForm({ ...searchForm, label: e.target.value })
                }
              />
            </label>
            <label>
              {L("عبارة البحث", "Query")}
              <input
                value={searchForm.query}
                onChange={(e) =>
                  setSearchForm({ ...searchForm, query: e.target.value })
                }
              />
            </label>
          </div>
          <button
            className="button button-accent"
            onClick={() =>
              run(
                "/saved-searches",
                { method: "POST", body: JSON.stringify(searchForm) },
                L("تم حفظ البحث", "Search saved"),
              )
            }
          >
            {L("حفظ البحث", "Save search")}
          </button>
          {saved.data?.items?.map((x) => (
            <div className="admin-row" key={x.id}>
              <Link to={`/search?q=${encodeURIComponent(x.query)}`}>
                <strong>{x.label}</strong>
                <p>{x.query}</p>
              </Link>
              <button
                onClick={() =>
                  run(
                    `/saved-searches/${x.id}`,
                    { method: "DELETE" },
                    L("تم الحذف", "Deleted"),
                  )
                }
              >
                {L("حذف", "Delete")}
              </button>
            </div>
          ))}
        </div>
      )}
      {tab === "preferences" && prefs && (
        <form
          className="settings-form"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              "/notification-preferences",
              { method: "PUT", body: JSON.stringify(prefs) },
              L("تم حفظ التفضيلات", "Preferences saved"),
            );
          }}
        >
          <h2>
            {L("كيف تريد استقبال التحديثات؟", "How should updates reach you?")}
          </h2>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={!!prefs.inApp}
              onChange={(e) => setPrefs({ ...prefs, inApp: e.target.checked })}
            />
            <span>
              <strong>{L("داخل المنصة", "In-app notifications")}</strong>
            </span>
          </label>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={!!prefs.email}
              onChange={(e) => setPrefs({ ...prefs, email: e.target.checked })}
            />
            <span>
              <strong>{L("إشعارات بالبريد الإلكتروني", "Email notifications")}</strong>
              <small>
                {L(
                  "إن كان الملخص «متوقف» نرسل بريدًا فور حدوث النشاط، وإلا نجمعها في الملخص.",
                  "With the digest set to Off we email you right away; otherwise updates are batched into the digest.",
                )}
              </small>
            </span>
          </label>
          <label>
            {L("ملخص الإشعارات", "Digest")}
            <select
              value={prefs.digest}
              onChange={(e) => setPrefs({ ...prefs, digest: e.target.value })}
            >
              <option value="off">{L("متوقف", "Off")}</option>
              <option value="daily">{L("يومي", "Daily")}</option>
              <option value="weekly">{L("أسبوعي", "Weekly")}</option>
            </select>
          </label>
          <button className="button button-accent">
            {L("حفظ التفضيلات", "Save preferences")}
          </button>
        </form>
      )}
      {tab === "partnerships" && (
        <div className="settings-form">
          <h2>{L("طلب شراكة جديد", "New partnership request")}</h2>
          <label>
            {L("اسم المؤسسة", "Organization name")}
            <input
              value={partnerForm.organizationName}
              onChange={(e) =>
                setPartnerForm({
                  ...partnerForm,
                  organizationName: e.target.value,
                })
              }
            />
          </label>
          <label>
            {L("بريد التواصل", "Contact email")}
            <input
              type="email"
              value={partnerForm.contactEmail}
              onChange={(e) =>
                setPartnerForm({ ...partnerForm, contactEmail: e.target.value })
              }
            />
          </label>
          <label>
            {L("الهدف والنتيجة المتوقعة", "Objective and expected outcome")}
            <textarea
              minLength="30"
              value={partnerForm.objective}
              onChange={(e) =>
                setPartnerForm({ ...partnerForm, objective: e.target.value })
              }
            />
          </label>
          <button
            className="button button-accent"
            onClick={() =>
              run(
                "/partnerships",
                { method: "POST", body: JSON.stringify(partnerForm) },
                L("تم إرسال طلب الشراكة", "Partnership request submitted"),
              )
            }
          >
            {L("إرسال للمراجعة", "Submit for review")}
          </button>
          {partnerships.data?.items?.map((x) => (
            <div className="admin-row" key={x.id}>
              <div>
                <strong>{x.organizationName}</strong>
                <p>{x.objective}</p>
              </div>
              <span className="status-pill">{statusLabel(x.status, L)}</span>
            </div>
          ))}
        </div>
      )}
      {tab === "teams" && (
        <Loadable {...stateOf(organizations)}>
          {organizations.data?.items?.length ? (
            <div className="settings-form">
              {organizations.data.items.map((org) => (
                <OrganizationTeamCard key={org.id} org={org} onChanged={() => setRefresh((x) => x + 1)} />
              ))}
            </div>
          ) : (
            <Empty
              icon={Building2}
              title={L(
                "لا توجد مؤسسة مرتبطة بحسابك",
                "No organization is linked to your account",
              )}
              action={L("قدّم مؤسستك", "Submit organization")}
              href="/organization/new"
            />
          )}
        </Loadable>
      )}
    </>
  );
}
// Member-side room application controls: withdraw / release a seat, and leave
// a rating + feedback after being checked in (wires PATCH /room-applications/:id,
// previously API-only).
function RoomApplicationStatus({ application, onChanged }) {
  const [, L] = useText();
  const { setToast } = useApp();
  const [rating, setRating] = useState(5);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  async function patch(body, okMessage) {
    setBusy(true);
    try {
      await api(`/room-applications/${application.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setToast(okMessage);
      onChanged();
    } catch (e) {
      setToast(
        e.message === "invalid_feedback"
          ? L("اكتب ملاحظات لا تقل عن ١٠ أحرف", "Please write at least 10 characters of feedback")
          : e.message === "invalid_transition"
            ? L("لا يمكن تنفيذ هذا الإجراء الآن", "That action isn't available right now")
            : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  const canCancel =
    ["pending", "accepted"].includes(application.status) && !application.checkedInAt;
  const canReview =
    application.status === "accepted" && application.checkedInAt && !application.rating;
  return (
    <div className="room-application">
      <strong>
        {L("حالة الطلب", "Application")}: {statusLabel(application.status, L)}
      </strong>
      {canCancel && (
        <button
          className="button button-outline small-button"
          disabled={busy}
          onClick={async () => {
            if (await ask({ title: L("إلغاء مشاركتك في هذه الغرفة؟", "Cancel your place in this room?"), confirm: L("نعم، ألغِ", "Yes, cancel it") }))
              patch({ action: "cancel" }, L("تم الإلغاء", "Cancelled"));
          }}
        >
          {application.status === "accepted"
            ? L("إلغاء مقعدي", "Release my seat")
            : L("سحب الطلب", "Withdraw application")}
        </button>
      )}
      {canReview && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            patch(
              { action: "feedback", rating: Number(rating), feedback },
              L("شكرًا على ملاحظاتك", "Thanks for your feedback"),
            );
          }}
        >
          <label>
            {L("التقييم", "Rating")}
            <select value={rating} onChange={(e) => setRating(e.target.value)}>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>{n} / 5</option>
              ))}
            </select>
          </label>
          <textarea
            required
            minLength="10"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder={L("كيف كانت التجربة؟", "How was the session?")}
          />
          <button className="button button-accent small-button" disabled={busy}>
            {L("إرسال التقييم", "Submit feedback")}
          </button>
        </form>
      )}
      {application.rating ? (
        <small>{L("تقييمك", "Your rating")}: {application.rating} / 5</small>
      ) : null}
    </div>
  );
}
// Add/remove members for an organization the current user owns or administers
// (wires POST /organizations/:id/team and PATCH .../team/:memberId, which
// previously had models + API but no UI control).
function OrganizationAnalytics({ orgId }) {
  const [, L] = useText();
  const { data, loading, error, stale, updatedAt, reload } = useData(`/organizations/${orgId}/analytics`);
  const max = Math.max(1, ...(data?.team?.growthByMonth || []).map((m) => m.joined));
  return (
    <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
      {data && (
        <div className="org-analytics">
          <div className="stat-grid">
            {[
              [data.team.size, L("حجم الفريق", "Team size"), Users],
              [data.team.joinedLast30Days, L("انضموا آخر ٣٠ يومًا", "Joined in 30 days"), Plus],
              [data.engagementLast30Days.posts, L("منشورات ٣٠ يومًا", "Posts (30 days)"), MessageCircle],
              [data.engagementLast30Days.activePosters, L("أعضاء نشطون", "Active posters"), UserRound],
              [data.engagementLast30Days.eventRegistrations, L("تسجيلات فعاليات", "Event registrations"), CalendarDays],
              [data.engagementLast30Days.eventCheckIns, L("حضور فعلي", "Check-ins"), BadgeCheck],
            ].map(([value, label, Icon]) => (
              <div className="stat-card" key={label}>
                <Icon size={20} />
                <strong><Num value={value} /></strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <h3>{L("نمو الفريق (٦ أشهر)", "Team growth (6 months)")}</h3>
          <div className="org-bars" role="list">
            {data.team.growthByMonth.map((m) => (
              <div key={m.month} role="listitem" className="org-bar" title={`${m.month}: ${m.joined}`}>
                <span style={{ blockSize: `${(m.joined / max) * 100}%` }} />
                <small>{m.month.slice(5)}</small>
                <b>{m.joined}</b>
              </div>
            ))}
          </div>
          <p className="muted">
            {L("المجتمعات", "Communities")}:{" "}
            {Object.entries(data.communities)
              .map(([k, v]) => `${personaData.find((p) => p.slug === k)?.name || k} ${v}`)
              .join(" · ") || "—"}
          </p>
        </div>
      )}
    </Loadable>
  );
}
function OrganizationTeamCard({ org, onChanged }) {
  const [, L] = useText();
  const { setToast, user } = useApp();
  const [username, setUsername] = useState("");
  const [role, setRole] = useState("member");
  const [busy, setBusy] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const active = (org.OrganizationMembers || []).filter((m) => m.status !== "removed");
  const myRole = org.myRole || "owner";
  const isOwner = myRole === "owner" || ["admin", "super_admin"].includes(user?.role);
  const canManage = isOwner || myRole === "admin";
  const myRow = active.find((m) => m.UserId === user?.id || m.User?.id === user?.id);
  async function changeRole(memberId, next) {
    try {
      await api(`/organizations/${org.id}/team/${memberId}`, {
        method: "PATCH",
        body: JSON.stringify({ role: next }),
      });
      setToast(L("تم تحديث الدور", "Role updated"));
      onChanged();
    } catch (e) {
      setToast(e.message);
    }
  }
  async function leave() {
    if (!myRow || !(await ask({ title: L("مغادرة هذا الفريق؟", "Leave this team?"), confirm: L("مغادرة", "Leave") }))) return;
    try {
      await api(`/organizations/${org.id}/team/${myRow.id}`, { method: "PATCH", body: "{}" });
      setToast(L("غادرت الفريق", "You left the team"));
      onChanged();
    } catch (e) {
      setToast(e.message);
    }
  }
  async function add(e) {
    e.preventDefault();
    if (!username.trim()) return;
    setBusy(true);
    try {
      await api(`/organizations/${org.id}/team`, {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), role }),
      });
      setUsername("");
      setToast(L("تمت إضافة العضو للفريق", "Member added to the team"));
      onChanged();
    } catch (e) {
      setToast(
        {
          invalid_member: L("لم يتم العثور على العضو بهذا الاسم", "No member found with that username"),
          organization_not_approved: L("المؤسسة لم تُعتمد بعد", "Organization is not approved yet"),
        }[e.message] || e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove(memberId) {
    if (!(await ask({ title: L("إزالة هذا العضو من الفريق؟", "Remove this member from the team?"), confirm: L("إزالة", "Remove") }))) return;
    try {
      await api(`/organizations/${org.id}/team/${memberId}`, { method: "PATCH", body: "{}" });
      setToast(L("تمت إزالة العضو", "Member removed"));
      onChanged();
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <div className="admin-content-grid" style={{ marginBottom: 24 }}>
      <div>
        <h2>{org.name}</h2>
        <p className="muted">
          {L("حالة المؤسسة", "Organization status")}: {org.status === "active" ? L("نشطة", "Active") : statusLabel(org.status, L)} ·{" "}
          {L("دورك", "Your role")}:{" "}
          {{ owner: L("مالك", "Owner"), admin: L("مسؤول", "Admin"), member: L("عضو", "Member") }[myRole] || myRole}
        </p>
        <div className="sessions-list">
          {active.length ? (
            active.map((m) => (
              <div className="session-row" key={m.id}>
                <div>
                  <strong dir="auto">{m.User?.name}</strong>
                  <small>
                    @{m.User?.username} ·{" "}
                    {m.role === "admin" ? L("مسؤول", "Admin") : L("عضو", "Member")}
                  </small>
                </div>
                {isOwner && m.role !== "owner" && (
                  <button
                    className="button button-outline"
                    onClick={() => changeRole(m.id, m.role === "admin" ? "member" : "admin")}
                  >
                    {m.role === "admin" ? L("اجعله عضوًا", "Make member") : L("اجعله مسؤولًا", "Make admin")}
                  </button>
                )}
                {canManage && m.role !== "owner" && (isOwner || m.role !== "admin") && (
                  <button className="button button-outline" onClick={() => remove(m.id)}>
                    {L("إزالة", "Remove")}
                  </button>
                )}
              </div>
            ))
          ) : (
            <p className="muted">{L("لا يوجد أعضاء فريق بعد", "No team members yet")}</p>
          )}
        </div>
        {myRow && myRole !== "owner" && (
          <button className="button button-outline danger" onClick={leave}>
            {L("مغادرة الفريق", "Leave team")}
          </button>
        )}
        {canManage && org.status === "approved" && (
          <>
            <button className="button button-outline" onClick={() => setShowStats((x) => !x)}>
              <ChartNoAxesCombined size={16} />
              {showStats ? L("إخفاء الإحصاءات", "Hide analytics") : L("إحصاءات الفريق", "Team analytics")}
            </button>
            {showStats && <OrganizationAnalytics orgId={org.id} />}
          </>
        )}
      </div>
      {canManage && org.status === "approved" && (
        <form className="settings-form" onSubmit={add}>
          <h2>{L("إضافة عضو للفريق", "Add a team member")}</h2>
          <div className="form-columns">
            <label>
              {L("اسم المستخدم", "Username")}
              <input value={username} onChange={(e) => setUsername(e.target.value)} required />
            </label>
            <label>
              {L("الدور", "Role")}
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="member">{L("عضو", "Member")}</option>
                {isOwner && <option value="admin">{L("مسؤول", "Admin")}</option>}
              </select>
            </label>
          </div>
          <button className="button button-accent" disabled={busy}>
            {L("إضافة", "Add")}
            <Plus size={16} />
          </button>
        </form>
      )}
    </div>
  );
}
function MySubmissionsPanel() {
  const [t, L] = useText();
  const { data, loading, error, stale, updatedAt, reload } = useData("/my-submissions");
  return (
    <>
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data?.items?.length ? (
          data.items.map((s) => (
            <Link
              className="admin-row"
              to={`/challenges/${s.ChallengeId}`}
              key={s.id}
            >
              <div>
                <strong dir="auto">{s.Challenge?.title}</strong>
                <p dir="auto">{s.body}</p>
                <small>
                  {statusLabel(s.status, L)} {s.feedback && `· ${s.feedback}`}
                </small>
              </div>
              <ArrowUpLeft size={19} />
            </Link>
          ))
        ) : (
          <Empty
            icon={FileText}
            title={L("لم تشارك في تحدٍّ بعد", "No submissions yet")}
            action={L("استكشف التحديات", "Explore challenges")}
            href="/challenges"
          />
        )}
      </Loadable>
    </>
  );
}
function ActivityPanel() {
  const [t, L] = useText();
  const { data, loading, error, stale, updatedAt, reload } = useData("/activity");
  const labels = {
    join: [L("انضممت إلى مجتمع", "Joined a community"), Users],
    post: [L("نشرت فكرة أو سؤالًا", "Published a post"), MessageCircle],
    comment: [L("علّقت على منشور", "Commented on a post"), MessageCircle],
    event: [L("سجلت في فعالية", "Registered for an event"), CalendarDays],
    offer: [L("حصلت على ميزة", "Claimed a perk"), Gift],
  };
  return (
    <>
      <div className="narrow-content">
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          {data?.items?.length ? (
            <div className="activity-list">
              {data.items.map((x) => {
                const [label, Icon] = labels[x.kind] || [
                  L("نشاط", "Activity"),
                  Info,
                ];
                return (
                  <Link
                    to={x.href || "/home"}
                    className="activity-item"
                    key={x.id}
                  >
                    <span className="activity-icon">
                      <Icon size={20} />
                    </span>
                    <span>
                      <strong>{label}</strong>
                      <small>
                        {x.detail || ""} ·{" "}
                        {day(x.createdAt, L)}
                      </small>
                    </span>
                    <ArrowUpLeft size={17} />
                  </Link>
                );
              })}
            </div>
          ) : (
            <Empty
              icon={ChartNoAxesCombined}
              title={L("رحلتك لسه بتبدأ", "Your journey starts here")}
              body={L(
                "انضم لمجتمع أو شارك منشورًا ليظهر نشاطك هنا.",
                "Join a community or share a post to see your activity here.",
              )}
              action={t.communities}
              href="/communities"
            />
          )}
        </Loadable>
      </div>
    </>
  );
}
function MyEventsPanel() {
  const [t, L] = useText();
  const { setToast } = useApp();
  const { data, loading, error, stale, updatedAt, reload } = useData("/my-events");
  return (
    <>
      <div className="narrow-content">
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          {data?.items?.length ? (
            <div className="activity-list">
              {data.items.map((x) => (
                <div className="activity-item" key={x.id}>
                  <span className="activity-icon">
                    <CalendarDays size={21} />
                  </span>
                  <Link to={`/events/${x.Event?.id}`}>
                    <strong>{x.Event?.title}</strong>
                    <small>
                      {eventTime(x.Event?.startsAt, L)} ·{" "}
                      {x.status === "waitlisted"
                        ? L("قائمة انتظار", "Waitlist")
                        : x.status === "pending_payment"
                          ? L("بانتظار الدفع", "Awaiting payment")
                          : L("مسجّل", "Registered")}
                    </small>
                  </Link>
                  {x.status === "registered" && (
                    <button
                      className="button-reset text-link"
                      onClick={async () => {
                        try {
                          const result = await api(
                            `/events/${x.Event?.id}/ticket`,
                          );
                          setToast(
                            `${L("كود الدخول", "Check-in code")}: ${result.ticket.code}`,
                          );
                        } catch (e) {
                          setToast(e.message);
                        }
                      }}
                    >
                      {L("عرض التذكرة", "View ticket")}
                      <BadgeCheck size={17} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <Empty
              icon={CalendarDays}
              title={L("لا توجد تسجيلات بعد", "No registrations yet")}
              action={t.events}
              href="/events"
            />
          )}
        </Loadable>
      </div>
    </>
  );
}
export // /me/activity: the member's own activity in one page. Each tab holds a panel
// that used to be its own page (/activity, /my-events, /my-submissions,
// /participation); those addresses redirect here with the same ?tab= key.
function MeActivityPage() {
  const [, L] = useText();
  const { flag } = useApp();
  const part = participationTabs(L, flag);
  const tabs = [
    ["activity", L("نشاطي", "My activity")],
    ["events", L("فعالياتي", "My events")],
    ["submissions", L("مشاركاتي", "My submissions")],
    ...part,
  ];
  const [tab, setTab] = useTabParam(
    tabs.map(([key]) => key),
    "activity",
  );
  return (
    <>
      <AppHeading
        eyebrow={L("رحلتك", "YOUR JOURNEY")}
        title={L("نشاطي", "My activity")}
        description={L(
          "نشاطك وفعالياتك ومشاركاتك وإدارة مشاركتك في مكان واحد.",
          "Your activity, events, submissions and participation in one place.",
        )}
      />
      <Tabs
        id="me-activity"
        label={L("أقسام نشاطي", "Activity sections")}
        className="admin-tabs participation-tabs"
        tabs={tabs}
        value={tab}
        onChange={setTab}
      />
      <TabPanel id="me-activity" value={tab}>
        {tab === "activity" && <ActivityPanel />}
        {tab === "events" && <MyEventsPanel />}
        {tab === "submissions" && <MySubmissionsPanel />}
        {part.some(([key]) => key === tab) && <ParticipationPanels tab={tab} />}
      </TabPanel>
    </>
  );
}
