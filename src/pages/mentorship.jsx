// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState } from "react";
import { Lightbulb, Send, Info, ArrowUpLeft } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useText, useApp, api } from "../core.jsx";
import { useData, AppHeading, Loadable, Empty } from "./common.jsx";
import { statusLabel } from "../statusLabels.js";

export function MentorshipPage() {
  const [t, L] = useText();
  const { setToast } = useApp();
  const navigate = useNavigate();
  const [refresh, setRefresh] = useState(0),
    [draft, setForm] = useState(null);
  const { data, loading, error, stale, updatedAt, reload } = useData("/mentorship", refresh);
  // The saved text loads once; after that the boxes hold exactly what is typed (they can be emptied).
  const mine = data?.mentor;
  const form = draft || { expertise: mine?.pendingExpertise || mine?.expertise || "", availability: (mine?.pendingExpertise ? mine.pendingAvailability : mine?.availability) || "" };
  async function save(e) {
    e.preventDefault();
    try {
      const r = await api("/mentors", { method: "POST", body: JSON.stringify(form) });
      setToast(
        r.status === "edit_pending_review"
          ? L("وصل تعديلك للمراجعة. نسختك الحالية ما زالت منشورة.", "Your edit is in review. Your current version stays public.")
          : r.status === "published"
            ? L("لا يوجد تغيير، وملفك منشور", "No change. Your profile is public")
            : L("ملف الإرشاد للمراجعة", "Mentor profile submitted for review"),
      );
      setForm(null);
      setRefresh((x) => x + 1);
    } catch (e) {
      setToast(e.message);
    }
  }
  async function decide(id, status) {
    try {
      const r = await api(`/mentorship/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      if (r.messagesOff === "you") setToast(L("قبلت الطلب. فعّل الرسائل من إعدادات الخصوصية لتبدأ المحادثة.", "Accepted. Turn on messages in Privacy settings to start talking."));
      else if (r.messagesOff === "them") setToast(L("قبلت الطلب. رسائل العضو متوقفة الآن.", "Accepted. This member has messages turned off for now."));
      else if (r.conversationId) return navigate(`/messages/${r.conversationId}`);
    } catch (e) {
      setToast(e.message === "already_decided" ? L("سبق الرد على هذا الطلب", "This request was already answered") : e.message);
    }
    setRefresh((x) => x + 1);
  }
  const chat = (r) =>
    r.conversationId && (
      <Link className="text-link" to={`/messages/${r.conversationId}`}>
        {L("افتح المحادثة", "Open conversation")}
        <ArrowUpLeft size={15} />
      </Link>
    );
  return (
    <>
      <AppHeading
        eyebrow={L("الخبرة تتشارك", "SHARE EXPERIENCE")}
        title={L("الإرشاد", "Mentorship")}
        description={L(
          "طلباتك ومساحة مشاركة خبرتك مع الآخرين.",
          "Your requests and your space to share expertise.",
        )}
      />
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        <div className="mentorship-grid">
          <div>
            <h2>{L("طلبات واردة", "Incoming requests")}</h2>
            {data?.incoming?.length ? (
              data.incoming.map((r) => (
                <div className="admin-row" key={r.id}>
                  <div>
                    <strong dir="auto">{r.User?.name}</strong>
                    <p dir="auto">{r.message}</p>
                    <small>{statusLabel(r.status, L)}</small> {chat(r)}
                  </div>
                  {r.status === "pending" && (
                    <div>
                      <button onClick={() => decide(r.id, "accepted")}>
                        {L("قبول", "Accept")}
                      </button>
                      <button onClick={() => decide(r.id, "declined")}>
                        {L("رفض", "Decline")}
                      </button>
                    </div>
                  )}
                </div>
              ))
            ) : (
              <Empty
                icon={Lightbulb}
                title={L("لا توجد طلبات واردة", "No incoming requests")}
              />
            )}
            <h2>{L("طلباتي", "My requests")}</h2>
            {data?.sent?.length ? (
              data.sent.map((r) => (
                <div className="admin-row" key={r.id}>
                  <div>
                    <strong dir="auto">{r.Mentor?.User?.name}</strong>
                    <p dir="auto">{r.message}</p>
                    <small>{statusLabel(r.status, L)}</small> {chat(r)}
                  </div>
                </div>
              ))
            ) : (
              <Empty
                icon={Send}
                title={L("لم تطلب جلسة بعد", "No requests sent yet")}
                action={t.mentors}
                href="/mentors"
              />
            )}
          </div>
          <form className="settings-form" onSubmit={save}>
            <h2>{L("شارك خبرتك كمرشد", "Share expertise as a mentor")}</h2>
            {data?.mentor && (
              <div className="success-note">
                <Info size={17} />
                {data.mentor.published
                  ? data.mentor.pendingExpertise
                    ? L("ملفك منشور، وتعديلك ينتظر المراجعة", "Your profile is public and your edit is waiting for review")
                    : L("ملفك منشور. أي تعديل يُراجع أولًا، وتبقى نسختك الحالية منشورة حتى الموافقة.", "Your profile is public. An edit is reviewed first; the current version stays public until then.")
                  : L(
                      "ملفك ينتظر مراجعة الإدارة",
                      "Your profile awaits admin review",
                    )}
              </div>
            )}
            <label>
              {L("مجالات الخبرة", "Expertise")}
              <input
                required
                minLength="3"
                value={form.expertise}
                onChange={(e) =>
                  setForm({ ...form, expertise: e.target.value })
                }
              />
            </label>
            <label>
              {L("أوقات التوفر", "Availability")}
              <input
                value={form.availability}
                onChange={(e) =>
                  setForm({ ...form, availability: e.target.value })
                }
              />
            </label>
            <button className="button button-accent">
              {L("أرسل للمراجعة", "Submit for review")}
              <ArrowUpLeft size={17} />
            </button>
          </form>
        </div>
      </Loadable>
    </>
  );
}
