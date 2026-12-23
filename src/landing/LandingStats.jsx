/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useState } from "react";
import { CountUp, Marquee } from "../motion/index.js";

// Landing parts that reveal on scroll (useScrollReveal), by selector so the
// markup stays as it is. The hero is never in this list: it shows at once.
export const LANDING_REVEAL = [
  ".section-head",
  ".philosophy-copy > *",
  ".step",
  ".landing-stats-grid > *",
  ".testimonial-grid > *",
  ".feature-grid > *",
  ".integration-inner > div:first-child > *",
  ".integration-map > *",
  ".cta-card > :not(.cta-decor)",
].join(", ");

// Real numbers only. The member figure is the sum of each community's
// members, so one person in two communities counts twice: it is labelled
// "community memberships". While the numbers load that figure is a skeleton;
// if any community did not answer, or the sum is 0, it is left out. A figure
// that is 0 is never shown, and with nothing to show the band is not drawn.
export function LandingStats({ L, lang, slugs, programsCount, roomsCount, partners, loadStats }) {
  const [memberships, setMemberships] = useState(undefined); // undefined = loading
  useEffect(() => {
    let alive = true;
    Promise.all(slugs.map((s) => loadStats(s).catch(() => null))).then((rows) => {
      if (!alive) return;
      setMemberships(rows.every(Boolean) ? rows.reduce((n, r) => n + (r.membersCount || 0), 0) : null);
    });
    return () => {
      alive = false;
    };
  }, [slugs, loadStats]);
  const locale = lang === "ar" ? "ar-EG" : "en-US";
  const items = [
    { n: slugs.length, label: L("مجتمعات", "Communities") },
    { n: memberships, label: L("عضوية في المجتمعات", "Community memberships"), loading: memberships === undefined },
    { n: programsCount, label: L("برامج", "Programs") },
    { n: roomsCount, label: L("غرف منسقة", "Curated rooms") },
  ].filter((it) => it.loading || it.n > 0);
  if (!items.length) return null;
  return (
    <section className="section landing-stats" aria-label={L("المنصة بالأرقام", "The platform in numbers")}>
      <div className="wrap">
        <dl className="landing-stats-grid" aria-busy={memberships === undefined}>
          {items.map((it) => (
            <div key={it.label}>
              <dt>{it.label}</dt>
              <dd>
                {it.loading ? <span className="landing-stat-skeleton" aria-hidden="true" /> : <CountUp value={it.n} locale={locale} />}
              </dd>
            </div>
          ))}
        </dl>
        <Marquee
          className="landing-partners"
          label={L("منظومة USAM وشركاؤها", "The USAM ecosystem and its partners")}
          items={[
            "USAM Education",
            "USAM Career & Jobs",
            "USAM Freelancing",
            "USAM Communities",
            ...partners.map((p) => L(p.titleAr, p.titleEn)),
          ]}
        />
      </div>
    </section>
  );
}
