/* eslint-disable react/prop-types -- internal components of this page */
// /welcome: the onboarding wizard. Four steps: choose a pathway, complete the
// profile, join communities, follow three people. Skippable at every step; the
// step is saved on the server (PUT /me/onboarding), so closing the tab and
// coming back resumes where the member stopped. Finishing or skipping is stored
// server side too, and only then does the first-run tour show (see AutoTour).
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Users } from "lucide-react";
import { api, personaData, useApp, useText } from "../core.jsx";
import { AppHeading, AvatarCard, Empty, Loadable, stateOf, useData } from "./common.jsx";
import "../styles/welcome.css";

const STEPS = [
  ["pathway", "اختر مسارك", "Choose your pathway"],
  ["profile", "أكمل ملفك", "Complete your profile"],
  ["communities", "انضم لمجتمعات", "Join communities"],
  ["people", "تابع ٣ أشخاص", "Follow 3 people"],
];
export const FOLLOW_TARGET = 3;

function Pathway({ value, onChange }) {
  const { lang } = useApp();
  const [, L] = useText();
  return (
    <fieldset className="welcome-fieldset">
      <legend>{L("ما الذي يصفك أكثر؟", "What describes you best?")}</legend>
      <div className="welcome-paths">
        {personaData.map((p) => (
          <label key={p.slug} className={`welcome-path${value === p.slug ? " on" : ""}`}>
            <input type="radio" name="pathway" value={p.slug} checked={value === p.slug} onChange={() => onChange(p.slug)} />
            <span>
              <strong>{p.name}</strong>
              <small>{lang === "ar" ? p.ar : p.en}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ProfileStep({ form, setForm }) {
  const [, L] = useText();
  return (
    <div className="welcome-profile">
      <label>
        {L("الاسم", "Name")}
        <input value={form.name} required minLength={2} maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </label>
      <label>
        {L("العنوان المهني", "Headline")}
        <input
          value={form.headline}
          maxLength={120}
          placeholder={L("مثال: مؤسس تطبيق للتوصيل", "For example: founder of a delivery app")}
          onChange={(e) => setForm({ ...form, headline: e.target.value })}
        />
      </label>
      <label>
        {L("اللغة", "Language")}
        <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
          <option value="ar">العربية</option>
          <option value="en">English</option>
        </select>
      </label>
      <p className="muted">{L("الصورة اختيارية. يمكنك إضافتها الآن أو لاحقًا.", "A photo is optional. Add it now or later.")}</p>
      <AvatarCard />
    </div>
  );
}

function CommunitiesStep({ onChanged }) {
  const { lang, setToast } = useApp();
  const [, L] = useText();
  const list = useData("/me/onboarding/suggestions");
  const [joined, setJoined] = useState({});
  const [asking, setAsking] = useState("");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState("");
  const items = list.data?.communities || [];
  async function join(c) {
    if (busy) return;
    setBusy(c.slug);
    try {
      await api(`/communities/${c.slug}/join`, { method: "POST", body: JSON.stringify(c.hasRules ? { acceptRules: true } : {}) });
      setJoined((j) => ({ ...j, [c.slug]: true }));
      setAsking("");
      setAccept(false);
      onChanged?.();
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy("");
    }
  }
  return (
    <Loadable {...stateOf(list)}>
      {items.length ? (
        <ul className="welcome-list" data-testid="welcome-communities">
          {items.map((c) => {
            const isIn = c.joined || joined[c.slug];
            return (
              <li key={c.slug}>
                <div className="welcome-row">
                  <div>
                    <strong dir="auto">{lang === "ar" ? c.nameAr : c.nameEn}</strong>
                    <small>{L(`${c.membersCount} عضو`, `${c.membersCount} members`)}</small>
                  </div>
                  {isIn ? (
                    <span className="welcome-done">
                      <Check size={16} aria-hidden="true" /> {L("منضم", "Joined")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="button button-outline"
                      aria-label={`${L("انضم إلى", "Join")} ${lang === "ar" ? c.nameAr : c.nameEn}`}
                      aria-expanded={c.hasRules ? asking === c.slug : undefined}
                      disabled={busy === c.slug}
                      onClick={() => (c.hasRules ? setAsking(asking === c.slug ? "" : c.slug) : join(c))}
                    >
                      {L("انضم", "Join")}
                    </button>
                  )}
                </div>
                {asking === c.slug && !isIn && (
                  <div className="welcome-rules">
                    <label className="check-row">
                      <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
                      {L("أقبل قواعد هذا المجتمع", "I accept the rules of this community")}
                    </label>
                    <a href={`/communities/${c.slug}?tab=rules`} target="_blank" rel="noopener noreferrer">
                      {L("اقرأ القواعد", "Read the rules")}
                    </a>
                    <button type="button" className="button button-accent" disabled={!accept || busy === c.slug} onClick={() => join(c)}>
                      {L("انضم", "Join")}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty icon={Users} title={L("لا توجد مجتمعات مقترحة الآن", "No suggested communities yet")} body={L("يمكنك استكشاف المجتمعات لاحقًا.", "You can explore communities later.")} href="/communities" action={L("المجتمعات", "Communities")} />
      )}
    </Loadable>
  );
}

function PeopleStep({ followed, setFollowed }) {
  const { setToast } = useApp();
  const [, L] = useText();
  const list = useData("/me/onboarding/suggestions");
  const [busy, setBusy] = useState("");
  const people = list.data?.people || [];
  async function follow(p) {
    if (busy) return;
    setBusy(p.id);
    try {
      await api(`/members/${p.id}/follow`, { method: "PUT" });
      setFollowed((f) => ({ ...f, [p.id]: true }));
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy("");
    }
  }
  const count = Object.keys(followed).length;
  return (
    <Loadable {...stateOf(list)}>
      <p role="status" className="welcome-count" data-testid="follow-count">
        {L(`تابعت ${count} من ${FOLLOW_TARGET}`, `Followed ${count} of ${FOLLOW_TARGET}`)}
      </p>
      {people.length ? (
        <ul className="welcome-list" data-testid="welcome-people">
          {people.map((p) => (
            <li key={p.id}>
              <div className="welcome-row">
                <div>
                  <strong dir="auto">{p.name}</strong>
                  <small dir="auto">{p.headline || p.bio || ""}</small>
                </div>
                {followed[p.id] ? (
                  <span className="welcome-done">
                    <Check size={16} aria-hidden="true" /> {L("تتابعه", "Following")}
                  </span>
                ) : (
                  <button type="button" className="button button-outline" aria-label={`${L("تابع", "Follow")} ${p.name}`} disabled={busy === p.id} onClick={() => follow(p)}>
                    {L("تابع", "Follow")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon={Users} title={L("لا يوجد أشخاص مقترحون الآن", "No people to suggest yet")} body={L("سيظهر هنا أعضاء يسمحون بظهور ملفهم. يمكنك المتابعة وإنهاء الإعداد.", "Members who allow their profile to be shown will appear here. You can finish setup anyway.")} />
      )}
    </Loadable>
  );
}

export function WelcomePage() {
  const { user, setUser, setLang, setToast, setOnboarding } = useApp();
  const navigate = useNavigate();
  const [, L] = useText();
  const state = useData("/me/onboarding");
  // Resume where the member stopped; a finished or skipped wizard is not reopened.
  const [stepEdit, setStep] = useState(null);
  const step = stepEdit ?? (state.data ? Math.min(3, state.data.step || 0) : null);
  const [pathwayEdit, setPathway] = useState(null);
  const pathway = pathwayEdit || state.data?.pathway || user?.persona || "launchpad";
  const [form, setForm] = useState({ name: user?.name || "", headline: user?.headline || "", language: user?.language || "ar" });
  const [followed, setFollowed] = useState({});
  const [busy, setBusy] = useState(false);
  const headRef = useRef(null);
  const first = useRef(true);

  // Move focus to the step heading when the step changes (not on first paint).
  useEffect(() => {
    if (step === null) return;
    if (first.current) first.current = false;
    else headRef.current?.focus();
  }, [step]);

  async function save(next) {
    await api("/me/onboarding", { method: "PUT", body: JSON.stringify({ step: next, ...(next === 1 ? { pathway } : {}) }) });
  }
  async function onNext() {
    if (busy) return;
    setBusy(true);
    try {
      if (step === 0) {
        await save(1);
        setUser({ ...user, persona: pathway });
      } else if (step === 1) {
        const r = await api("/me", { method: "PATCH", body: JSON.stringify({ name: form.name, headline: form.headline, language: form.language }) });
        setUser(r.user);
        if (form.language !== user?.language) setLang(form.language);
        await save(2);
      } else if (step === 2) await save(3);
      else {
        const r = await api("/me/onboarding/complete", { method: "POST" });
        setOnboarding(r);
        setToast({ kind: "success", text: L("اكتمل الإعداد. أهلًا بك!", "You are all set. Welcome!") });
        navigate("/home", { replace: true });
        return;
      }
      setStep(step + 1);
    } catch (e) {
      setToast(e.message === "invalid_pathway" ? L("اختر مسارًا", "Choose a pathway") : e.message);
    } finally {
      setBusy(false);
    }
  }
  async function onSkip() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api("/me/onboarding/skip", { method: "POST" });
      setOnboarding(r);
      navigate("/home", { replace: true });
    } catch (e) {
      setToast(e.message);
      setBusy(false);
    }
  }

  const finished = state.data && (state.data.status === "done" || state.data.status === "skipped");
  const label = (s) => L(s[1], s[2]);
  return (
    <div className="welcome-page">
      <AppHeading
        eyebrow={L("ابدأ هنا", "GET STARTED")}
        title={L("أهلًا بك في USAM Communities", "Welcome to USAM Communities")}
        description={L("أربع خطوات قصيرة تجهّز مساحتك. يمكنك تخطيها في أي وقت.", "Four short steps to set up your space. You can skip at any time.")}
        back={false}
      />
      <Loadable {...stateOf(state)}>
        {finished ? (
          <Empty icon={Check} title={L("أنهيت الإعداد بالفعل", "You have already finished setup")} body={L("يمكنك تعديل ملفك من الإعدادات في أي وقت.", "You can edit your profile in Settings at any time.")} href="/home" action={L("الذهاب إلى مساحتي", "Go to my space")} />
        ) : (
          step !== null && (
            <div className="welcome-card" data-testid="welcome-wizard">
              <ol className="welcome-steps" aria-label={L("الخطوات", "Steps")}>
                {STEPS.map((s, i) => (
                  <li key={s[0]} aria-current={i === step ? "step" : undefined} className={i < step ? "done" : i === step ? "on" : ""}>
                    <span className="welcome-num" aria-hidden="true">{i < step ? <Check size={14} /> : i + 1}</span>
                    <span>{label(s)}</span>
                  </li>
                ))}
              </ol>
              <h2 ref={headRef} tabIndex={-1} className="welcome-step-title" data-testid="welcome-step-title">
                {L(`الخطوة ${step + 1} من 4: `, `Step ${step + 1} of 4: `)}
                {label(STEPS[step])}
              </h2>
              {step === 0 && <Pathway value={pathway} onChange={setPathway} />}
              {step === 1 && <ProfileStep form={form} setForm={setForm} />}
              {step === 2 && <CommunitiesStep />}
              {step === 3 && <PeopleStep followed={followed} setFollowed={setFollowed} />}
              <div className="welcome-actions">
                {step > 0 && (
                  <button type="button" className="button button-outline" disabled={busy} onClick={() => setStep(step - 1)}>
                    {L("السابق", "Back")}
                  </button>
                )}
                <button type="button" className="button button-accent" disabled={busy || (step === 1 && form.name.trim().length < 2)} aria-busy={busy} onClick={onNext}>
                  {step === 3 ? L("إنهاء", "Finish") : L("التالي", "Next")}
                </button>
                <button type="button" className="button button-outline welcome-skip" disabled={busy} onClick={onSkip}>
                  {L("تخطَّ الآن", "Skip for now")}
                </button>
              </div>
            </div>
          )
        )}
      </Loadable>
    </div>
  );
}
