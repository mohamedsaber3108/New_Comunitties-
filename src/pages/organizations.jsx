// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { ArrowUpLeft, BriefcaseBusiness, ExternalLink } from "lucide-react";
import { useText, useApp, api } from "../core.jsx";
import { AppHeading } from "./common.jsx";

export function OrganizationNew() {
  const [t, L] = useText();
  const { setToast } = useApp(),
    navigate = useNavigate();
  const [form, setForm] = useState({ name: "", sector: "", description: "" });
  async function submit(e) {
    e.preventDefault();
    try {
      await api("/organizations", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setToast(
        L("أُرسل طلب المؤسسة للمراجعة", "Organization submitted for review"),
      );
      navigate("/organizations");
    } catch (e) {
      setToast(e.message);
    }
  }
  return (
    <>
      <AppHeading
        eyebrow={t.organizations}
        title={L("قدّم مؤسستك", "Submit your organization")}
        description={L(
          "كل مؤسسة تمر بمراجعة الإدارة قبل أن تظهر في الدليل.",
          "Every organization is reviewed before appearing in the directory.",
        )}
      />
      <form className="settings-form" onSubmit={submit}>
        <label>
          {L("اسم المؤسسة", "Organization name")}
          <input
            required
            minLength="2"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label>
          {L("القطاع", "Sector")}
          <input
            value={form.sector}
            onChange={(e) => setForm({ ...form, sector: e.target.value })}
          />
        </label>
        <label>
          {L("نبذة", "Description")}
          <textarea
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </label>
        <button className="button button-accent">
          {L("إرسال للمراجعة", "Submit for review")}
          <ArrowUpLeft size={17} />
        </button>
      </form>
    </>
  );
}
export function Opportunities() {
  const [t, L] = useText();
  return (
    <>
      <AppHeading
        eyebrow={L("الخطوة المهنية التالية", "YOUR NEXT PROFESSIONAL STEP")}
        title={t.jobs}
        description={L(
          "تدار الوظائف وفرص التقديم عبر USAM Career & Jobs، مصدرها المعتمد.",
          "Jobs and applications are handled in USAM Career & Jobs, their source of truth.",
        )}
      />
      <div className="external-journey">
        <span className="external-journey-icon">
          <BriefcaseBusiness size={41} />
        </span>
        <h2>USAM Career & Jobs</h2>
        <p>
          {L(
            "استكشف الفرص وأكمل التقديم داخل منصة الوظائف. قد تحتاج إلى تسجيل دخول مستقل لحين اكتمال الحساب الموحد.",
            "Explore opportunities and complete applications on the Jobs platform. Separate sign in may be required until unified accounts are available.",
          )}
        </p>
        <a
          href="https://jobs.usamif.com"
          target="_blank"
          rel="noreferrer"
          className="button button-accent"
        >
          {L("اذهب إلى الوظائف", "Explore Jobs")}
          <ExternalLink size={18} />
        </a>
      </div>
    </>
  );
}
