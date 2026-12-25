// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState } from "react";
import { CreditCard, Check, ArrowUpLeft, Shield, RefreshCcw, Handshake } from "lucide-react";
import { Link } from "react-router-dom";
import { api, useApp, useText } from "../core.jsx";
import { CountUp, motionTokens } from "../motion/index.js";
import { useData, PageHero, Loadable, formatEgp } from "./common.jsx";

// Free trial / upgrade box (round 8). Shown only to a signed-in member while the
// owner has switched plans.trial on; lists priced plans only. No payment is taken.
function TrialBox() {
  const { user, setToast } = useApp(),
    [, L] = useText(),
    { data, reload } = useData("/plans/trial", 0, !!user),
    [busy, setBusy] = useState("");
  if (!user || !data?.enabled || data.used || !data.plans?.length) return null;
  const start = async (code) => {
    setBusy(code);
    try {
      await api("/subscriptions/trial", { method: "POST", body: JSON.stringify({ planCode: code }) });
      setToast({ text: L("بدأت تجربتك المجانية.", "Your free trial has started."), kind: "success" });
      reload();
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy("");
    }
  };
  return (
    <section className="wrap trial-box" aria-labelledby="trial-title" data-testid="trial-box">
      <h2 id="trial-title">{L(`جرّب مجانًا لمدة ${data.days} أيام`, `Try free for ${data.days} days`)}</h2>
      <p>{L("بدون دفع الآن. تنتهي التجربة تلقائيًا ولا تتجدد.", "No payment now. The trial ends by itself and does not renew.")}</p>
      {data.plans.map((p) => (
        <button key={p.code} type="button" className="button button-accent" disabled={!!busy} onClick={() => start(p.code)}>
          {L(`ابدأ التجربة: ${p.nameAr}`, `Start trial: ${p.nameEn}`)}
        </button>
      ))}
    </section>
  );
}

export function PricingPage() {
  const { lang } = useApp(),
    [t, L] = useText(),
    { data, loading, error, stale, updatedAt, reload } = useData("/plans"),
    [cycle, setCycle] = useState("yearly");
  return (
    <>
      <PageHero
        eyebrow={L("عضوية مرنة", "FLEXIBLE MEMBERSHIP")}
        title={L(
          "ابدأ مجانًا. وارتقِ عندما تحتاج أكثر.",
          "Start free. Upgrade when you need more.",
        )}
        body={L(
          "أربع خطط واضحة للأفراد والمؤسسات. السنوي يساوي عشرة أشهر، والأسعار المعروضة بالجنيه المصري ولا يتم تحصيل أي مبلغ قبل تأكيد الدفع.",
          "Four clear plans for individuals and organizations. Annual billing equals ten monthly payments, all prices are in Egyptian pounds, and nothing is charged before payment confirmation.",
        )}
        icon={CreditCard}
      />
      <div
        className="wrap pricing-toolbar"
        role="group"
        aria-label={L("دورة الفوترة", "Billing cycle")}
      >
        <button
          className={cycle === "monthly" ? "active" : ""}
          onClick={() => setCycle("monthly")}
        >
          {L("شهري", "Monthly")}
        </button>
        <button
          className={cycle === "yearly" ? "active" : ""}
          onClick={() => setCycle("yearly")}
        >
          {L("سنوي", "Annual")}{" "}
          <span>{L("شهران ضمن الخطة", "2 months included")}</span>
        </button>
      </div>
      <TrialBox />
      <div className="wrap">
        <Loadable loading={loading} error={error} stale={stale} updatedAt={updatedAt} onRetry={reload}>
          <div className="pricing-grid">
            {/* The server already hides plans with no price; this keeps a stale or preview list honest too. */}
            {(data?.items || []).filter((plan) => plan.priceSet !== false).map((plan) => {
              const amount =
                cycle === "yearly" ? plan.yearlyEgp : plan.monthlyEgp;
              // A priced plan can still lack the other cycle's price: never show that as free.
              const cycleUnset = (cycle === "yearly" ? plan.yearlyAvailable : plan.monthlyAvailable) === false;
              const features =
                lang === "ar" ? plan.featuresAr : plan.featuresEn;
              return (
                <article
                  className={`pricing-card ${plan.featured ? "featured" : ""}`}
                  key={plan.code}
                >
                  {plan.featured && (
                    <span className="pricing-badge">
                      {L("الأنسب للبدء", "Best place to start")}
                    </span>
                  )}
                  <span className="resource-kind">
                    {plan.audience === "organization"
                      ? L("للمؤسسات", "FOR ORGANIZATIONS")
                      : L("للأفراد", "FOR INDIVIDUALS")}
                  </span>
                  <h2>{lang === "ar" ? plan.nameAr : plan.nameEn}</h2>
                  <p>
                    {lang === "ar" ? plan.descriptionAr : plan.descriptionEn}
                  </p>
                  <div className="price-line">
                    <strong className="price-amount" data-cycle={cycle}>
                      {cycleUnset ? (
                        "—"
                      ) : (
                        <CountUp value={amount || 0} tween duration={motionTokens.duration.countUpPrice} format={(n) => formatEgp(n, lang)} />
                      )}
                    </strong>
                    <span>
                      {cycleUnset
                        ? L("غير متاح بهذه الدورة", "not offered for this cycle")
                        : amount
                          ? cycle === "yearly"
                            ? L("/ سنة", "/ year")
                            : L("/ شهر", "/ month")
                          : L("دائمًا", "forever")}
                    </span>
                  </div>
                  {cycle === "yearly" && amount > 0 && (
                    <small>
                      {L(
                        `توفر ${formatEgp(plan.monthlyEgp * 2, lang)} سنويًا`,
                        `Save ${formatEgp(plan.monthlyEgp * 2, lang)} a year`,
                      )}
                    </small>
                  )}
                  <ul>
                    {features.map((feature) => (
                      <li key={feature}>
                        <Check size={17} />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  {cycleUnset ? (
                    <span className="button button-outline" aria-disabled="true">
                      {L("غير متاح بهذه الدورة", "Not available for this cycle")}
                    </span>
                  ) : (
                    <Link
                      className={`button ${plan.featured ? "button-accent" : "button-outline"}`}
                      to={`/checkout/${plan.code}?cycle=${cycle}`}
                    >
                      {amount
                        ? L("اختَر الخطة", "Choose plan")
                        : L("ابدأ مجانًا", "Start free")}
                      <ArrowUpLeft size={17} />
                    </Link>
                  )}
                </article>
              );
            })}
          </div>
        </Loadable>
      </div>
      <section className="wrap pricing-notes">
        <div>
          <Shield size={22} />
          <strong>{L("دفع آمن خارج المنصة", "Hosted secure payment")}</strong>
          <p>
            {L(
              "عند التفعيل التجاري سيتم الدفع عبر بوابة بنك الإسكندرية؛ لا نخزن بيانات البطاقات.",
              "When live billing is enabled, payment is handled by Bank of Alexandria's payment gateway; card data is never stored here.",
            )}
          </p>
        </div>
        <div>
          <RefreshCcw size={22} />
          <strong>{L("إلغاء واضح", "Clear cancellation")}</strong>
          <p>
            {L(
              "يمكن إيقاف التجديد من صفحة الفوترة مع بقاء المزايا حتى نهاية الفترة المسددة.",
              "Stop renewal from billing and keep benefits until the paid period ends.",
            )}
          </p>
        </div>
        <div>
          <Handshake size={22} />
          <strong>{L("خطط المؤسسات", "Organization plans")}</strong>
          <p>
            {L(
              "يُراجع حساب المؤسسة ومقاعد الفريق قبل التفعيل للحفاظ على جودة المجتمع.",
              "Organization identity and team seats are reviewed before activation.",
            )}
          </p>
        </div>
      </section>
    </>
  );
}
