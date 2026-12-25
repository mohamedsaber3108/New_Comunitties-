// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState } from "react";
import { Lightbulb, Send, Info, ArrowUpLeft } from "lucide-react";
import { useText, useApp, api } from "../core.jsx";
import { useData, AppHeading, Loadable, Empty } from "./common.jsx";
import { statusLabel } from "../statusLabels.js";

export function MentorshipPage() {
  const [t, L] = useText();
  const { setToast } = useApp();
  const [refresh, setRefresh] = useState(0),
    [form, setForm] = useState({ expertise: "", availability: "" });
  const { data, loading, error, stale, updatedAt, reload } = useData("/mentorship", refresh);
  async function save(e) {
    e.preventDefault();
    try {
      await api("/mentors", { method: "POST", body: JSON.stringify(form) });
      setToast(
        L("ملف الإرشاد للمراجعة", "Mentor profile submitted for review"),
      );
      setRefresh((x) => x + 1);
    } catch (e) {
      setToast(e.message);
    }
  }
  async function decide(id, status) {
    await api(`/mentorship/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    setRefresh((x) => x + 1);
  }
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
                    <small>{statusLabel(r.status, L)}</small>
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
                    <small>{statusLabel(r.status, L)}</small>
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
                  ? L("ملفك منشور", "Your profile is published")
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
                value={form.expertise || data?.mentor?.expertise || ""}
                onChange={(e) =>
                  setForm({ ...form, expertise: e.target.value })
                }
              />
            </label>
            <label>
              {L("أوقات التوفر", "Availability")}
              <input
                value={form.availability || data?.mentor?.availability || ""}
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
