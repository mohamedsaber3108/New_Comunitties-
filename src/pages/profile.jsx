// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useParams, useNavigate, useSearchParams, Navigate, Link } from "react-router-dom";
import { useState } from "react";
import { MapPin, Users, GraduationCap, Shield, Mail, Check, PenLine, LockKeyhole } from "lucide-react";
import { useApp, useText, AvatarImage, api, personaData, PREVIEW_MODE } from "../core.jsx";
import "../styles/account-growth.css";
import { useData, AppHeading, Loadable, Empty, ProfileEditForm, AvatarCard, useMorePages, stateOf, loadMoreRow } from "./common.jsx";

export function MemberProfile() {
  const { username } = useParams();
  const { user, setToast } = useApp();
  const navigate = useNavigate();
  const [t, L] = useText();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, stale, updatedAt, reload } = useData(user?.username === username ? null : `/members/${username}`, refresh);
  const person = data?.item;
  if (user?.username === username) return <Profile />;
  return (
    <>
      <AppHeading crumbTitle={person?.name} eyebrow={t.members} title={person?.name || t.profile} />
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {person ? (
          <div className="profile-card">
            <AvatarImage person={person} />
            <h2 dir="auto">{person.name}</h2>
            <p dir="auto">{person.bio}</p>
            {data.invited > 0 && (
              <span className="referral-badge" data-testid="referral-badge">
                {L("الأعضاء المدعوّون: ", "Invited members: ")}
                {data.invited}
              </span>
            )}
            <span>
              <MapPin size={16} />
              {person.location || L("لم يحدد الموقع", "Location not listed")}
            </span>
            <div className="skill-list">
              {person.skills?.map((s) => (
                <span key={s}>{s}</span>
              ))}
            </div>
            {user && (
              <button
                className="button button-outline profile-action"
                onClick={async () => {
                  try {
                    await api(`/members/${person.id}/follow`, {
                      method: data.following ? "DELETE" : "PUT",
                    });
                    setRefresh((x) => x + 1);
                  } catch (e) {
                    setToast(e.message);
                  }
                }}
              >
                {data.following
                  ? L("إلغاء المتابعة", "Unfollow")
                  : L("تابع العضو", "Follow member")}
                <Users size={17} />
              </button>
            )}
            {user && data.mentor && (
              <button
                className="button button-accent profile-action"
                disabled={data.mentor.requested}
                onClick={async () => {
                  const message = window.prompt(
                    L(
                      "اكتب رسالة قصيرة لطلب الإرشاد",
                      "Write a short message for your mentorship request",
                    ),
                  );
                  if (!message || message.trim().length < 10) {
                    if (message !== null)
                      setToast(
                        L(
                          "الرسالة قصيرة جدًا (١٠ أحرف على الأقل)",
                          "Message too short (min 10 characters)",
                        ),
                      );
                    return;
                  }
                  try {
                    await api(`/mentors/${data.mentor.id}/request`, {
                      method: "POST",
                      body: JSON.stringify({ message: message.trim() }),
                    });
                    setRefresh((x) => x + 1);
                    setToast(
                      L("تم إرسال طلب الإرشاد", "Mentorship request sent"),
                    );
                  } catch (e) {
                    setToast(
                      e.message === "request_exists"
                        ? L("لديك طلب سابق بالفعل", "You already have a request")
                        : e.message,
                    );
                  }
                }}
              >
                {data.mentor.requested
                  ? L("تم إرسال الطلب", "Request sent")
                  : L("اطلب الإرشاد", "Request mentorship")}
                <GraduationCap size={17} />
              </button>
            )}
            {user && (
              <button
                className="button button-outline profile-action"
                onClick={async () => {
                  if (
                    !window.confirm(
                      L(
                        "حظر هذا العضو وإيقاف التواصل؟",
                        "Block this member and stop contact?",
                      ),
                    )
                  )
                    return;
                  try {
                    await api(`/members/${person.id}/block`, { method: "PUT" });
                    setToast(L("تم الحظر", "Member blocked"));
                    navigate("/members");
                  } catch (e) {
                    setToast(e.message);
                  }
                }}
              >
                {L("حظر العضو", "Block member")}
                <Shield size={17} />
              </button>
            )}
            {user && person.messagesEnabled && (
              <button
                className="button button-accent profile-action"
                onClick={async () => {
                  try {
                    const x = await api("/messages/start", {
                      method: "POST",
                      body: JSON.stringify({ username: person.username }),
                    });
                    navigate(`/messages/${x.id}`);
                  } catch (e) {
                    setToast(
                      e.message === "shared_community_required"
                        ? L(
                            "يجب أن تشتركا في مجتمع واحد",
                            "You need a shared community",
                          )
                        : e.message === "messaging_unavailable"
                          ? L(
                              "فعّل الرسائل في إعداداتك أولًا",
                              "Enable messages in settings first",
                            )
                          : e.message,
                    );
                  }
                }}
              >
                {L("أرسل رسالة", "Send a message")}
                <Mail size={17} />
              </button>
            )}
          </div>
        ) : (
          <Empty
            title={L("الملف غير ظاهر في الدليل", "This profile is not visible")}
            body={L(
              "قد يكون العضو اختار إخفاء ملفه.",
              "The member may have chosen to hide their profile.",
            )}
          />
        )}
      </Loadable>
    </>
  );
}
function Profile() {
  const { user } = useApp();
  const [t, L] = useText();
  const [params, setParams] = useSearchParams();
  // Edit mode (?edit=1) is what the old /me address opens (see MeAlias).
  const edit = params.get("edit") === "1";
  const persona = personaData.find((p) => p.slug === user.persona);
  return (
    <>
      <AppHeading
        crumbTitle={user.name}
        eyebrow={t.profile}
        title={user.name}
        description={L(
          "صورتك المهنية داخل المجتمع.",
          "Your professional presence in the community.",
        )}
        action={
          edit ? (
            <button className="button button-outline" onClick={() => setParams({}, { replace: true })}>
              {L("تم", "Done")}
              <Check size={16} />
            </button>
          ) : (
            <button className="button button-outline" onClick={() => setParams({ edit: "1" })}>
              {L("تعديل الملف", "Edit profile")}
              <PenLine size={16} />
            </button>
          )
        }
      />
      <div className="profile-card">
        <AvatarImage person={user} />
        <h2>{user.name}</h2>
        <span className="muted">@{user.username}</span>
        <p>
          {user.bio ||
            L(
              "أضف تعريفًا قصيرًا عنك من الإعدادات.",
              "Add a short bio from settings.",
            )}
        </p>
        <span>
          <MapPin size={16} />
          {user.location || L("أضف موقعك", "Add your location")}
        </span>
        <span>
          <Users size={16} />
          {persona?.name}
        </span>
        <div className="skill-list">
          {user.skills?.map((s) => (
            <span key={s}>{s}</span>
          ))}
        </div>
        <div className="profile-privacy">
          <LockKeyhole size={16} />
          {user.discoverable
            ? L(
                "ملفك ظاهر في دليل الأعضاء",
                "Your profile is visible in the member directory",
              )
            : L(
                "ملفك غير ظاهر في دليل الأعضاء",
                "Your profile is hidden from the member directory",
              )}
        </div>
      </div>
      {edit && (
        <>
          <ProfileEditForm />
          {!PREVIEW_MODE && <AvatarCard />}
        </>
      )}
      {!PREVIEW_MODE && <MyConnectionsCard />}
    </>
  );
}
export // /me: the old address of the own profile. It opens /members/<username> in edit mode.
function MeAlias() {
  const { user } = useApp();
  return <Navigate to={`/members/${encodeURIComponent(user.username)}?edit=1`} replace />;
}
// "What am I part of?" overview on the member's own profile. Uses the
// owner-scoped read endpoints /me/network, /me/groups, /me/room-applications.
function MyConnectionsCard() {
  const [t, L] = useText();
  const network = useData("/me/network"),
    networkList = useMorePages("/me/network", network.data, 0),
    groups = useData("/me/groups"),
    rooms = useData("/me/room-applications");
  const roomStatus = {
    pending: L("قيد المراجعة", "Under review"),
    accepted: L("مقبول", "Accepted"),
    rejected: L("غير مقبول", "Not accepted"),
    cancelled: L("ملغي", "Cancelled"),
  };
  const groupStatus = { pending: L("بانتظار الموافقة", "Awaiting approval"), active: L("عضو", "Member") };
  return (
    <div className="settings-form security-box">
      <h2>{L("اتصالاتي", "My connections")}</h2>
      <h3>{L("من أتابعهم", "People I follow")}</h3>
      <Loadable {...stateOf(network)}>
        {networkList.items.length ? (
          <>
          <div className="skill-list">
            {networkList.items.map((m) => (
              <Link key={m.id} to={`/members/${m.username}`} className="chip-link">
                <bdi>{m.name}</bdi>
              </Link>
            ))}
          </div>
          {loadMoreRow(networkList, L)}
          </>
        ) : (
          <p className="muted">
            {L("لا تتابع أحدًا بعد.", "You aren't following anyone yet.")}{" "}
            <Link to="/members">{t.members}</Link>
          </p>
        )}
      </Loadable>
      <h3>{L("مجموعاتي", "My groups")}</h3>
      <Loadable {...stateOf(groups)}>
        {groups.data?.items?.length ? (
          <div className="sessions-list">
            {groups.data.items.map((g) => (
              <div className="session-row" key={g.id}>
                <strong>{L(g.Group?.nameAr, g.Group?.nameEn)}</strong>
                <small>{groupStatus[g.status] || g.status}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">
            {L("لست عضوًا في مجموعات.", "You haven't joined any groups.")}{" "}
            <Link to="/participation">{L("استكشف", "Explore")}</Link>
          </p>
        )}
      </Loadable>
      <h3>{L("طلبات الغرف", "My room applications")}</h3>
      <Loadable {...stateOf(rooms)}>
        {rooms.data?.items?.length ? (
          <div className="sessions-list">
            {rooms.data.items.map((a) => (
              <div className="session-row" key={a.id}>
                <strong>{a.Room?.title}</strong>
                <small>{roomStatus[a.status] || a.status}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">{L("لا توجد طلبات غرف.", "No room applications.")}</p>
        )}
      </Loadable>
    </div>
  );
}
