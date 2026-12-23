// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useState } from "react";
import { guides } from "../resources-data.js";
import { BookOpen, Search, ArrowUpLeft, CheckCircle2 } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useApp, useText, personaData, NotFound } from "../core.jsx";
import { PageHero, Empty } from "./common.jsx";

export function ResourcesPage() {
  const { lang } = useApp(),
    [t, L] = useText();
  const [persona, setPersona] = useState("all"),
    [query, setQuery] = useState("");
  const filtered = guides.filter(
    (g) =>
      (persona === "all" || g.persona === persona) &&
      [g.titleAr, g.titleEn, g.summaryAr, g.summaryEn]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
  );
  return (
    <>
      <PageHero
        eyebrow={L("مكتبة العمل", "PRACTICAL LIBRARY")}
        title={L(
          "أدوات تبدأ بها خطوة حقيقية.",
          "Useful tools for your next step.",
        )}
        body={L(
          "أدلة أصلية قصيرة وقوالب عمل لكل مجتمع. اختر مسارك وطبّق فكرة واحدة اليوم.",
          "Short original guides and working templates for each community. Pick a path and put one idea to work.",
        )}
        icon={BookOpen}
      />
      <div className="wrap resource-area">
        <div className="resource-toolbar">
          <div
            className="resource-filters"
            aria-label={L("تصفية بحسب المجتمع", "Filter by community")}
          >
            <button
              className={persona === "all" ? "active" : ""}
              onClick={() => setPersona("all")}
            >
              {L("الكل", "All")}
            </button>
            {personaData.map((p) => (
              <button
                key={p.slug}
                className={persona === p.slug ? "active" : ""}
                onClick={() => setPersona(p.slug)}
              >
                {p.name}
              </button>
            ))}
          </div>
          <label className="resource-search">
            <Search size={18} />
            <span className="sr-only">{t.search}</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={L("ابحث في الأدلة", "Search guides")}
            />
          </label>
        </div>
        <div className="resource-count">
          {L(
            `${filtered.length} أدلة عملية`,
            `${filtered.length} practical guides`,
          )}
        </div>
        {filtered.length ? (
          <div className="resource-grid">
            {filtered.map((g, i) => (
              <Link
                to={`/resources/${g.slug}`}
                className="resource-card"
                key={g.slug}
              >
                <div className="resource-card-top">
                  <span>
                    {String(i + 1).padStart(2, "0")} /{" "}
                    {personaData.find((p) => p.slug === g.persona)?.name}
                  </span>
                  <BookOpen size={21} />
                </div>
                <span className="resource-kind">
                  {g.category === "template"
                    ? L("قالب عمل", "TEMPLATE")
                    : g.category === "plan"
                      ? L("خطة", "PLAN")
                      : L("دليل", "GUIDE")}{" "}
                  · {g.minutes} {L("دقائق", "MIN")}
                </span>
                <h2>{lang === "ar" ? g.titleAr : g.titleEn}</h2>
                <p>{lang === "ar" ? g.summaryAr : g.summaryEn}</p>
                <span className="resource-card-link">
                  {L("افتح الدليل", "Open guide")}
                  <ArrowUpLeft size={18} />
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <Empty
            icon={Search}
            title={L("لا توجد نتائج بهذا البحث", "No guides match that search")}
            body={L(
              "جرّب كلمة أخرى أو اختر كل المجتمعات.",
              "Try another word or choose all communities.",
            )}
          />
        )}
      </div>
    </>
  );
}
export function ResourceDetail() {
  const { slug } = useParams(),
    { lang } = useApp(),
    [t, L] = useText();
  const g = guides.find((x) => x.slug === slug);
  if (!g) return <NotFound />;
  const steps = lang === "ar" ? g.stepsAr : g.stepsEn;
  const related = guides.filter(
    (x) => x.persona === g.persona && x.slug !== g.slug,
  );
  return (
    <>
      <PageHero
        eyebrow={`${personaData.find((p) => p.slug === g.persona)?.name} / USAM GUIDES`}
        title={lang === "ar" ? g.titleAr : g.titleEn}
        body={lang === "ar" ? g.summaryAr : g.summaryEn}
        icon={BookOpen}
      />
      <div className="wrap resource-detail">
        <div className="resource-reading">
          <div className="reading-meta">
            <span>
              {g.minutes} {L("دقائق قراءة", "min read")}
            </span>
            <span>✳ {L("دليل عملي", "Practical guide")}</span>
          </div>
          <h2>{L("اشتغل عليها خطوة بخطوة", "Work through it step by step")}</h2>
          <ol>
            {steps.map(([title, body], i) => (
              <li key={title}>
                <span className="step-number">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="resource-output">
            <CheckCircle2 size={24} />
            <p>{lang === "ar" ? g.outputAr : g.outputEn}</p>
          </div>
          <div className="resource-actions">
            <Link
              className="button button-accent"
              to={`/communities/${g.persona}`}
            >
              {L("افتح المجتمع", "Open community")}
              <ArrowUpLeft size={17} />
            </Link>
            <Link className="button button-outline" to="/resources">
              {L("كل الأدلة", "All guides")}
              <BookOpen size={17} />
            </Link>
          </div>
        </div>
        <aside className="reading-aside">
          <span className="eyebrow">
            {L("دليل آخر لنفس المسار", "MORE FOR THIS PATH")}
          </span>
          {related.map((x) => (
            <Link to={`/resources/${x.slug}`} key={x.slug}>
              {lang === "ar" ? x.titleAr : x.titleEn}
              <ArrowUpLeft size={16} />
            </Link>
          ))}
          <div className="reading-note">
            {L(
              "هذه الأدلة أدوات للتعلم والتخطيط. لا تمثل وعدًا بتمويل أو توظيف أو شراكة.",
              "These are tools for learning and planning, not promises of funding, employment or partnership.",
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
