/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React from "react";
import { Marquee } from "../motion/index.js";
import { PARTNER_LOGOS, TESTIMONIALS } from "./socialProof.js";

// Landing testimonials and partner logos, from src/landing/socialProof.js.
// Renders nothing while both lists are empty (no invented content).
// Props: L(ar, en) text helper; testimonials / logos override the data file
// (used by tests).
export function SocialProof({ L, testimonials = TESTIMONIALS, logos = PARTNER_LOGOS }) {
  if (!testimonials.length && !logos.length) return null;
  return (
    <section className="section social-proof" aria-label={L("آراء وشركاء", "Voices and partners")}>
      <div className="wrap">
        {testimonials.length > 0 && (
          <ul className="testimonial-grid">
            {testimonials.map((t) => (
              <li key={t.name}>
                <figure className="testimonial">
                  <blockquote dir="auto">{L(t.quote.ar, t.quote.en)}</blockquote>
                  <figcaption>
                    {t.photo && <img src={t.photo} alt="" width="48" height="48" loading="lazy" decoding="async" />}
                    <span>
                      <strong dir="auto">{t.name}</strong>
                      <small dir="auto">{L(t.role.ar, t.role.en)}</small>
                    </span>
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        )}
        {logos.length > 0 && (
          <Marquee
            className="partner-logos"
            label={L("شركاؤنا", "Our partners")}
            items={logos.map((p) => {
              const img = <img src={p.src} alt={p.name} width={p.width} height={p.height} loading="lazy" decoding="async" />;
              return p.href ? (
                <a href={p.href} target="_blank" rel="noopener noreferrer">
                  {img}
                </a>
              ) : (
                img
              );
            })}
          />
        )}
      </div>
    </section>
  );
}
