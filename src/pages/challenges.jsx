// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { Link, useParams } from "react-router-dom";
import { Target, Clock, ArrowUpLeft, Users, CheckCircle2, Send } from "lucide-react";
import { useState } from "react";
import { SignInLink } from "../auth/AuthParts.jsx";
import { useText, useApp, api } from "../core.jsx";
import { useData, AppHeading, Loadable, Empty } from "./common.jsx";
import { day, dateTime } from "../dates.js";
import { statusLabel } from "../statusLabels.js";

export function ChallengesPage() {
  const [t, L] = useText();
  const { data, loading, error, stale, updatedAt, reload } = useData("/challenges");
  return (
    <>
      <AppHeading
        eyebrow={L("شارك وابنِ", "TAKE PART & BUILD")}
        title={L("التحديات", "Challenges")}
        description={L(
          "تحديات تنشرها إدارة المنصة. ساهم بحل، وتابع ملاحظات المراجعة.",
          "Challenges published by the platform. Contribute a solution and track feedback.",
        )}
      />
      <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
        {data?.items?.length ? (
          <div className="directory-grid">
            {data.items.map((c) => (
              <Link
                className="directory-card"
                to={`/challenges/${c.id}`}
                key={c.id}
              >
                <div className="directory-card-top">
                  <span className="directory-icon">
                    <Target size={23} />
                  </span>
                  <span className="directory-index">{c.Community?.nameEn}</span>
                </div>
                <h2 dir="auto">{c.title}</h2>
                <p dir="auto">{c.description}</p>
                <div className="directory-meta">
                  <Clock size={15} />
                  {L("ينتهي", "Deadline")}{" "}
                  {day(c.deadline, L)}
                </div>
                <span className="text-link">
                  {t.learnMore}
                  <ArrowUpLeft size={16} />
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <Empty
            icon={Target}
            title={L(
              "لا توجد تحديات منشورة بعد",
              "No published challenges yet",
            )}
            body={L(
              "ستظهر التحديات التي تعتمدها الإدارة هنا.",
              "Approved challenges will appear here.",
            )}
          />
        )}
      </Loadable>
    </>
  );
}
export function ChallengeDetail() {
  const { id } = useParams(),
    { user, setToast } = useApp();
  const [t, L] = useText();
  const [refresh, setRefresh] = useState(0),
    [draft, setDraft] = useState(null); // null = not touched yet: show the saved text
  const { data, loading, error, stale, updatedAt, reload } = useData(`/challenges/${id}`, refresh);
  const body = draft ?? data?.mine?.body ?? "";
  async function submit(e) {
    e.preventDefault();
    try {
      await api(`/challenges/${id}/submissions`, {
        method: "POST",
        body: JSON.stringify({ body }),
      });
      setToast(L("تم حفظ مشاركتك", "Submission saved"));
      setRefresh((x) => x + 1);
    } catch (err) {
      setToast(err.message);
    }
  }
  return (
    <>
      <AppHeading
        eyebrow={L("التحديات", "CHALLENGES")}
        title={data?.item?.title || L("تحدي المجتمع", "Community challenge")}
      />
      <div className="narrow-content">
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          {data?.item ? (
            <div className="event-detail">
              <p dir="auto">{data.item.description}</p>
              <div className="event-properties">
                <div>
                  <Users size={18} />
                  {data.item.Community?.nameEn}
                </div>
                <div>
                  <Clock size={18} />
                  {L("الموعد النهائي", "Deadline")}:{" "}
                  {dateTime(data.item.deadline, L)}
                </div>
              </div>
              {data.mine && (
                <div className="success-note">
                  <CheckCircle2 size={17} />
                  {L("مشاركتك محفوظة", "Your submission is saved")} ·{" "}
                  {statusLabel(data.mine.status, L)}
                </div>
              )}
              {user ? (
                new Date(data.item.deadline) > new Date() ? (
                  <form
                    className="settings-form challenge-form"
                    onSubmit={submit}
                  >
                    <label>
                      {L(
                        "فكرتك أو حلك (٢٠ حرفًا على الأقل)",
                        "Your idea or solution (at least 20 characters)",
                      )}
                      <textarea
                        minLength="20"
                        maxLength="5000"
                        required
                        value={body}
                        onChange={(e) => setDraft(e.target.value)}
                      />
                    </label>
                    <button className="button button-accent">
                      {data.mine
                        ? L("تحديث مشاركتي", "Update submission")
                        : L("أرسل المشاركة", "Submit idea")}
                      <Send size={17} />
                    </button>
                  </form>
                ) : (
                  <p className="muted">
                    {L(
                      "انتهى موعد المشاركة.",
                      "The submission deadline has passed.",
                    )}
                  </p>
                )
              ) : (
                <SignInLink className="button button-accent">
                  {t.login}
                  <ArrowUpLeft size={17} />
                </SignInLink>
              )}
            </div>
          ) : (
            <Empty title={L("التحدي غير متاح", "Challenge unavailable")} />
          )}
        </Loadable>
      </div>
    </>
  );
}
