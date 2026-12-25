// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState } from "react";
import { PageNav } from "../components/PageHeader.jsx";
import { ArrowUpLeft, Shield, LockKeyhole, Search, Info, CheckCircle2, Gift, X } from "lucide-react";
import { GateLink } from "../auth/AuthParts.jsx";
import { Dialog } from "../ui.jsx";
import { useApp, useText, api } from "../core.jsx";
import { day } from "../dates.js";
import { useTabParam, useData, Directory, Loadable, stateOf, Empty, SavedCode } from "./common.jsx";

// The offers I claimed, each with its code, so a code is never lost.
function MyPerks() {
  const { user } = useApp();
  const [, L] = useText();
  const mine = useData("/my-perks", 0, !!user);
  if (!user)
    return <Empty icon={LockKeyhole} title={L("سجّل الدخول لترى مزاياك", "Sign in to see your perks")} action={L("سجّل الدخول", "Sign in")} href="/login" />;
  return (
    <Loadable {...stateOf(mine)}>
      {mine.data?.items?.length ? (
        <div className="my-perks">
          {mine.data.items.map((x) => (
            <article key={x.id}>
              <h2 dir="auto">{x.title}</h2>
              <SavedCode label={x.code ? L("كود الميزة", "Perk code") : L("رقم المطالبة", "Claim ID")} code={x.code || x.claimId} />
              {x.terms && <p dir="auto">{x.terms}</p>}
              <small>
                {L("حصلت عليها", "Claimed")} {day(x.claimedAt, L)}
                {x.expiresAt && ` · ${x.expired ? L("انتهت", "Ended") : L("تنتهي", "Ends")} ${day(x.expiresAt, L)}`}
              </small>
            </article>
          ))}
        </div>
      ) : (
        <Empty icon={Gift} title={L("لم تحصل على مزايا بعد", "You have not claimed any perks yet")} action={L("عروض الشركاء", "Partner offers")} href="/perks?tab=offers" />
      )}
    </Loadable>
  );
}

export function PerksPage() {
  const { user, lang, setToast } = useApp();
  const [t, L] = useText();
  const [refresh, setRefresh] = useState(0),
    [view, setView] = useTabParam(["catalog", "offers", "mine", "applications"], "catalog"),
    [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState(null),
    [busy, setBusy] = useState(false),
    [form, setForm] = useState({
      startupName: "",
      website: "",
      stage: "idea",
      useCase: "",
    });
  const catalog = useData("/perks", refresh),
    applications = useData("/my-perk-applications", refresh, !!user),
    access = catalog.data?.access;
  const visible = (catalog.data?.items || []).filter((item) => {
    const matchesFilter =
      filter === "all" ||
      item.providerGroup === filter ||
      item.category === filter;
    const haystack = [
      item.provider,
      item.product,
      item.titleAr,
      item.titleEn,
      item.summaryAr,
      item.summaryEn,
    ]
      .join(" ")
      .toLowerCase();
    return matchesFilter && haystack.includes(query.trim().toLowerCase());
  });
  const usd = (value) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(value || 0);
  const valueLabel = (item) =>
    item.valueMaxUsd
      ? item.valueMinUsd === item.valueMaxUsd
        ? usd(item.valueMaxUsd)
        : `${usd(item.valueMinUsd)}–${usd(item.valueMaxUsd)}`
      : L("تحددها الجهة", "Provider-defined");
  const statusLabel = (status) =>
    ({
      submitted: L("تم الاستلام", "Submitted"),
      reviewing: L("قيد المراجعة", "Under review"),
      info_requested: L("معلومات مطلوبة", "Information requested"),
      submitted_to_partner: L("أُرسل للجهة", "Submitted to provider"),
      approved: L("تمت الموافقة", "Approved"),
      rejected: L("غير مؤهل حاليًا", "Not eligible now"),
    })[status] || status;
  async function apply(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/perks/${selected.id}/apply`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      setToast(
        L(
          "تم إرسال طلبك لفريق مزايا USAM",
          "Your application was sent to the USAM Perks team",
        ),
      );
      setSelected(null);
      setForm({ startupName: "", website: "", stage: "idea", useCase: "" });
      setRefresh((x) => x + 1);
      setView("applications");
    } catch (e) {
      setToast(
        e.message === "paid_membership_required"
          ? L("الميزة للأعضاء المدفوعين فقط", "Paid membership required")
          : e.message === "invalid_perk_application"
            ? L(
                "أكمل البيانات واشرح احتياجك بوضوح",
                "Complete the form and describe your need clearly",
              )
            : e.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="perks-page wrap perks-public-page">
      <PageNav lang={lang} signedIn={!!user} />
      <section className="perks-hero">
        <div className="perks-hero-copy">
          <span className="eyebrow">
            <span className="eyebrow-line" /> USAM MEMBER PERKS
          </span>
          <h1>
            {L(
              "قيمة أكبر من اشتراكك بكتير.",
              "More value than your membership costs.",
            )}
          </h1>
          <p>
            {L(
              "منح ورصيد منتجات من شركات USAM، مع دعم حقيقي للوصول إلى أشهر برامج الشركات الناشئة عالميًا—كل الطلبات من مكان واحد.",
              "Product grants from USAM companies, plus hands-on support for leading global startup programs—all from one place.",
            )}
          </p>
          <div className="perks-hero-actions">
            <button
              className="button button-accent"
              onClick={() => setView("catalog")}
            >
              {L("استكشف المزايا", "Explore perks")}
              <ArrowUpLeft size={17} />
            </button>
            <button
              className="button button-outline"
              onClick={() => setView("applications")}
            >
              {L("تابع طلباتك", "Track applications")}
            </button>
          </div>
        </div>
        <div className="perks-value-panel">
          <span>{L("مزايا شركات USAM", "USAM company benefits")}</span>
          <strong>$100–$1,000</strong>
          <p>
            {L(
              "في كل شركة، حسب الاحتياج والأهلية",
              "per company, based on need and eligibility",
            )}
          </p>
          <div className="perks-brand-row">
            {["USAM", "Flowly", "Wasl", "Rsmo"].map((name) => (
              <b key={name}>{name}</b>
            ))}
          </div>
          <small>
            <Shield size={15} />
            {L(
              "التقديم متاح للعضويات المدفوعة النشطة",
              "Applications require an active paid membership",
            )}
          </small>
        </div>
      </section>

      {!access?.eligible && !catalog.loading && (
        <section className="perks-access-banner">
          <div className="perks-lock-icon">
            <LockKeyhole size={24} />
          </div>
          <div>
            <span>{L("وصول حصري للأعضاء", "MEMBERS-ONLY ACCESS")}</span>
            <h2>
              {user
                ? L(
                    "الكتالوج مفتوح لك—والتقديم يبدأ مع خطة مدفوعة.",
                    "Explore everything—apply with an active paid plan.",
                  )
                : L(
                    "استكشف كل المزايا—وسجّل الدخول عندما تكون جاهزًا للتقديم.",
                    "Explore every perk—sign in when you are ready to apply.",
                  )}
            </h2>
            <p>
              {user
                ? L(
                    "فعّل Plus أو Pro أو Organization لتقديم طلباتك ومتابعتها من حسابك.",
                    "Activate Plus, Pro or Organization to submit and track applications.",
                  )
                : L(
                    "صفحة المزايا عامة، بينما التقديم والمتابعة متاحان للأعضاء أصحاب الخطط المدفوعة.",
                    "The catalog is public; applications and tracking are available to paid members.",
                  )}
            </p>
          </div>
          <GateLink className="button button-accent" user={user} to="/pricing">
            {user ? L("قارن الخطط", "Compare plans") : L("سجّل الدخول", "Sign in")}
            <ArrowUpLeft size={17} />
          </GateLink>
        </section>
      )}

      <div className="perks-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={view === "catalog"}
          className={view === "catalog" ? "active" : ""}
          onClick={() => setView("catalog")}
        >
          {L("كتالوج المزايا", "Perks catalog")}
        </button>
        <button
          role="tab"
          aria-selected={view === "offers"}
          className={view === "offers" ? "active" : ""}
          onClick={() => setView("offers")}
        >
          {L("عروض الشركاء", "Partner offers")}
        </button>
        <button
          role="tab"
          aria-selected={view === "mine"}
          className={view === "mine" ? "active" : ""}
          onClick={() => setView("mine")}
        >
          {L("مزاياي", "My perks")}
        </button>
        <button
          role="tab"
          aria-selected={view === "applications"}
          className={view === "applications" ? "active" : ""}
          onClick={() => setView("applications")}
        >
          {L("طلباتي", "My applications")}
          {!!applications.data?.items?.length && (
            <span>{applications.data.items.length}</span>
          )}
        </button>
      </div>

      {view === "offers" ? (
        <Directory kind="offers" embedded />
      ) : view === "mine" ? (
        <MyPerks />
      ) : view === "catalog" ? (
        <>
          <div className="perks-toolbar">
            <div className="perks-filters">
              {[
                ["all", L("الكل", "All")],
                ["usam", L("شركات USAM", "USAM companies")],
                ["ecosystem", L("برامج عالمية", "Global programs")],
                ["cloud", "Cloud & AI"],
                ["growth", L("النمو", "Growth")],
              ].map(([key, label]) => (
                <button
                  key={key}
                  className={filter === key ? "active" : ""}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="perks-search">
              <Search size={18} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={L(
                  "ابحث باسم الشركة أو المنتج",
                  "Search company or product",
                )}
              />
            </label>
          </div>
          <Loadable {...stateOf(catalog)}>
            <div className="perks-grid">
              {visible.map((item) => (
                <article
                  className={`perk-card ${item.featured ? "featured" : ""}`}
                  key={item.id}
                >
                  <div className="perk-card-head">
                    <div className="perk-provider-mark">
                      {item.provider.charAt(0)}
                    </div>
                    <div>
                      <strong>{item.provider}</strong>
                      <span>{item.product}</span>
                    </div>
                    {item.featured && (
                      <span className="perk-featured">
                        {L("مختارة", "Featured")}
                      </span>
                    )}
                  </div>
                  <div className="perk-card-value">
                    <span>{L("قيمة محتملة", "Potential value")}</span>
                    <strong>{valueLabel(item)}</strong>
                  </div>
                  <h2>{lang === "ar" ? item.titleAr : item.titleEn}</h2>
                  <p>{lang === "ar" ? item.summaryAr : item.summaryEn}</p>
                  <div className="perk-meta-row">
                    <span className={`perk-source ${item.providerGroup}`}>
                      {item.providerGroup === "usam"
                        ? L("من شركات USAM", "USAM-owned benefit")
                        : L("دعم تقديم خارجي", "Assisted external program")}
                    </span>
                    <span>
                      {{
                        available: L("متاح", "Available"),
                        pilot: L("تجريبي", "Pilot"),
                        assisted: L("تقديم مدعوم", "Assisted"),
                        targeted: L("قائمة اهتمام", "Interest list"),
                      }[item.availability]}
                    </span>
                  </div>
                  <small className="perk-terms">
                    <Info size={15} />
                    {lang === "ar" ? item.termsAr : item.termsEn}
                  </small>
                  {item.application ? (
                    <div className="perk-application-state">
                      <CheckCircle2 size={17} />
                      {statusLabel(item.application.status)}
                    </div>
                  ) : access?.eligible ? (
                    <button
                      className="button button-dark perk-apply"
                      onClick={() => setSelected(item)}
                    >
                      {item.availability === "targeted"
                        ? L("سجّل اهتمامك", "Join interest list")
                        : L("قدّم من خلال USAM", "Apply through USAM")}
                      <ArrowUpLeft size={16} />
                    </button>
                  ) : (
                    <GateLink
                      className="button button-outline perk-apply"
                      user={user}
                      to="/pricing"
                    >
                      <LockKeyhole size={16} />
                      {user
                        ? L("افتح التقديم", "Unlock applications")
                        : L("سجّل الدخول للتقديم", "Sign in to apply")}
                    </GateLink>
                  )}
                </article>
              ))}
            </div>
            {!visible.length && (
              <Empty
                icon={Gift}
                title={L("لا توجد نتائج مطابقة", "No matching perks")}
              />
            )}
          </Loadable>
        </>
      ) : (
        !user ? (
          <Empty
            icon={LockKeyhole}
            title={L("سجّل الدخول لمتابعة طلباتك", "Sign in to track applications")}
            body={L(
              "الكتالوج متاح للجميع، وسجل الطلبات محفوظ داخل حساب العضو.",
              "The catalog is public; application history stays in your member account.",
            )}
            action={L("سجّل الدخول", "Sign in")}
            href="/login"
          />
        ) : (
          <Loadable {...stateOf(applications)}>
            {applications.data?.items?.length ? (
            <div className="perk-applications-list">
              {applications.data.items.map((item) => (
                <article key={item.id}>
                  <div className="perk-provider-mark">
                    {item.Perk?.provider?.charAt(0)}
                  </div>
                  <div>
                    <span>{item.Perk?.provider}</span>
                    <h2>
                      {lang === "ar" ? item.Perk?.titleAr : item.Perk?.titleEn}
                    </h2>
                    <small>
                      {new Date(item.createdAt).toLocaleDateString(
                        lang === "ar" ? "ar-EG" : "en-US",
                      )}
                    </small>
                  </div>
                  <span className={`status-pill ${item.status}`}>
                    {statusLabel(item.status)}
                  </span>
                </article>
              ))}
            </div>
            ) : (
              <Empty
                icon={Gift}
                title={L("لم تقدم على أي ميزة بعد", "No applications yet")}
                body={L(
                  "استكشف الكتالوج واختر الميزة الأنسب لمرحلتك.",
                  "Explore the catalog and choose the benefit that fits your stage.",
                )}
                action={L("استكشف المزايا", "Explore perks")}
                href="/perks"
              />
            )}
          </Loadable>
        )
      )}

      <section className="perks-process">
        {[
          [
            "01",
            L("اختر الميزة", "Choose a perk"),
            L(
              "قارن القيمة والشروط ومدى ملاءمتها لمرحلتك.",
              "Compare value, terms and stage fit.",
            ),
          ],
          [
            "02",
            L("قدّم مرة واحدة", "Apply once"),
            L(
              "شارك احتياجك بوضوح، وفريق USAM يراجع الملف.",
              "Explain your need; USAM reviews the file.",
            ),
          ],
          [
            "03",
            L("تابع من حسابك", "Track in your account"),
            L(
              "شاهد الحالة وأي معلومات مطلوبة من نفس الصفحة.",
              "See status and follow-up requests here.",
            ),
          ],
        ].map(([number, title, body]) => (
          <div key={number}>
            <span>{number}</span>
            <h3>{title}</h3>
            <p>{body}</p>
          </div>
        ))}
      </section>
      <p className="perks-disclosure">
        <Info size={17} />
        {L(
          "مزايا شركات USAM تخضع للمراجعة والنطاق المتاح. البرامج الخارجية تخضع بالكامل لشروط وموافقة الجهة المقدمة، ولا تمثل موافقة أو رصيدًا مضمونًا من USAM.",
          catalog.data?.disclosure ||
            "External programs remain subject to provider approval and terms.",
        )}
      </p>

      {selected && (
        <Dialog
          className="perk-apply-panel"
          aria-labelledby="perk-apply-title"
          onClose={() => setSelected(null)}
        >
          <button
            className="perk-panel-scrim"
            aria-label={L("إغلاق", "Close")}
            onClick={() => setSelected(null)}
          />
          <form onSubmit={apply}>
            <div className="perk-form-head">
              <div>
                <span>{selected.provider}</span>
                <h2 id="perk-apply-title">
                  {lang === "ar" ? selected.titleAr : selected.titleEn}
                </h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSelected(null)}
              >
                <X size={20} />
              </button>
            </div>
            <p>
              {L(
                "أرسل معلومات كافية للمراجعة. التقديم لا يعني الموافقة التلقائية.",
                "Provide enough detail for review. Submission does not mean automatic approval.",
              )}
            </p>
            <div className="form-columns">
              <label>
                {L("اسم المشروع أو المؤسسة", "Startup or organization name")}
                <input
                  required
                  minLength="2"
                  value={form.startupName}
                  onChange={(e) =>
                    setForm({ ...form, startupName: e.target.value })
                  }
                />
              </label>
              <label>
                {L("الموقع الإلكتروني", "Website")}
                <input
                  type="url"
                  dir="ltr"
                  value={form.website}
                  onChange={(e) =>
                    setForm({ ...form, website: e.target.value })
                  }
                  placeholder="https://"
                />
              </label>
            </div>
            <label>
              {L("المرحلة", "Stage")}
              <select
                value={form.stage}
                onChange={(e) => setForm({ ...form, stage: e.target.value })}
              >
                <option value="idea">
                  {L("فكرة / ما قبل المنتج", "Idea / pre-product")}
                </option>
                <option value="mvp">MVP</option>
                <option value="early-revenue">
                  {L("إيرادات مبكرة", "Early revenue")}
                </option>
                <option value="growth">{L("نمو", "Growth")}</option>
                <option value="organization">
                  {L("مؤسسة", "Organization")}
                </option>
              </select>
            </label>
            <label>
              {L("كيف ستستخدم الميزة؟", "How will you use this benefit?")}
              <textarea
                required
                minLength="30"
                maxLength="2500"
                value={form.useCase}
                onChange={(e) => setForm({ ...form, useCase: e.target.value })}
                placeholder={L(
                  "اشرح الهدف، الاحتياج والنتيجة المتوقعة...",
                  "Explain the goal, need and expected outcome...",
                )}
              />
            </label>
            <label className="consent-row">
              <input required type="checkbox" />
              <span>
                {L(
                  "أؤكد صحة البيانات وأفهم أن القرار النهائي يخضع للمراجعة وشروط الجهة.",
                  "I confirm the information is accurate and understand approval remains subject to review and provider terms.",
                )}
              </span>
            </label>
            <button className="button button-accent" disabled={busy}>
              {busy ? t.loading : L("إرسال الطلب", "Submit application")}
              <ArrowUpLeft size={17} />
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
