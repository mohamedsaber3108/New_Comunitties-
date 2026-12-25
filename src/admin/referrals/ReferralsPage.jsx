// Admin: referrals. The switch (feature flag referrals.enabled), totals,
// why invites were not counted, and the top referrers. Names are shown to staff only.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { BillingPage, Loadable, useLang, useLoad } from "../billing/shared.jsx";
import { post, fmtNum } from "../billing/api.js";
import "../ops/ops.css";

const REASONS = {
  self_referral: ["دعوة من نفس جهاز الداعي", "Same device as the inviter"],
  duplicate_device: ["حساب مكرر من نفس الجهاز", "Duplicate account from the same device"],
  daily_cap: ["تجاوز الحد اليومي", "Over the daily cap"],
  referrer_inactive: ["الداعي غير نشط", "Inviter not active"],
  referee_inactive: ["العضو الجديد غير نشط", "New member not active"],
};

export default function ReferralsPage() {
  const { L, lang } = useLang();
  const state = useLoad("/referrals");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const data = state.data;
  async function flip() {
    setBusy(true);
    setError("");
    try {
      await post("/referrals/enabled", { enabled: !data.enabled });
      state.reload();
    } catch {
      setError(L("تعذّر الحفظ. حاول مرة أخرى.", "Could not save. Try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <BillingPage title={L("الدعوات", "Referrals")}>
      <Loadable state={state} isEmpty={false} empty={{ title: "", body: "" }}>
        {data && (
          <>
            <div className="ops-card" data-testid="referrals-switch">
              <h2>{data.enabled ? L("الدعوات مفعّلة", "Referrals are on") : L("الدعوات متوقفة", "Referrals are off")}</h2>
              <p>
                {L(
                  "عند الإيقاف لا تُنشأ روابط ولا يُحتسب أحد. الحد اليومي لكل داعٍ: ",
                  "When off, no links work and nobody is counted. Daily cap per inviter: ",
                )}
                {fmtNum(data.dailyCap, lang)}
              </p>
              <button className="button button-outline" type="button" onClick={flip} disabled={busy}>
                {data.enabled ? L("إيقاف الدعوات", "Turn referrals off") : L("تشغيل الدعوات", "Turn referrals on")}
              </button>
              {error && <p role="alert">{error}</p>}
            </div>
            <div className="ops-card">
              <h2>{L("الإجماليات", "Totals")}</h2>
              <p>
                {L("محتسبة: ", "Counted: ")}
                {fmtNum(data.totals.rewarded, lang)} · {L("بانتظار التوثيق: ", "Waiting: ")}
                {fmtNum(data.totals.pending, lang)} · {L("غير محتسبة: ", "Not counted: ")}
                {fmtNum(data.totals.rejected, lang)}
              </p>
              {Object.entries(data.rejectedByReason).length > 0 && (
                <ul>
                  {Object.entries(data.rejectedByReason).map(([k, n]) => (
                    <li key={k}>
                      {REASONS[k] ? L(...REASONS[k]) : k}: {fmtNum(n, lang)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="ops-card">
              <h2>{L("أكثر الداعين", "Top referrers")}</h2>
              {data.top.length === 0 ? (
                <p>{L("لا توجد دعوات محتسبة بعد.", "No counted invites yet.")}</p>
              ) : (
                <ol>
                  {data.top.map((t) => (
                    <li key={t.userId}>
                      {t.name || t.username} — {fmtNum(t.invited, lang)}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </>
        )}
      </Loadable>
    </BillingPage>
  );
}
