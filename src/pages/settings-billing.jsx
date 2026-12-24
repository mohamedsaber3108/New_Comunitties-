// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { Link } from "react-router-dom";
import { CreditCard } from "lucide-react";
import { useApp, useText } from "../core.jsx";
import { Empty, Loadable, stateOf, useData, formatEgp } from "./common.jsx";
import { SettingsFrame } from "./settings-frame.jsx";

// A short summary. The full page (cancel, resume payment, invoices) stays at /billing.
export function SettingsBilling() {
  const { lang } = useApp();
  const [, L] = useText();
  const billing = useData("/billing");
  const sub = billing.data?.subscription;
  return (
    <SettingsFrame section="billing">
      <Loadable {...stateOf(billing)}>
        {!sub ? (
          <Empty
            icon={CreditCard}
            title={L("لم تختَر خطة بعد", "No plan selected yet")}
            body={L("ابدأ بالخطة المجانية أو اختر عضوية تناسب مرحلتك.", "Start free or choose a membership that fits your stage.")}
            action={L("عرض الاشتراكات", "View pricing")}
            href="/pricing"
          />
        ) : (
          <div className="settings-form" data-testid="settings-billing-summary">
            <h2>{L("خطتك الحالية", "Your current plan")}</h2>
            <p>
              <strong>{lang === "ar" ? sub.plan?.nameAr : sub.plan?.nameEn}</strong>
              {" · "}
              {formatEgp(sub.amountEgp, lang)}
              {" · "}
              {sub.billingCycle === "yearly" ? L("سنوي", "Annual") : L("شهري", "Monthly")}
            </p>
            <div className="hero-actions">
              <Link className="button button-accent" to="/billing">
                {L("إدارة الخطة والفواتير", "Manage plan and invoices")}
              </Link>
              <Link className="button button-outline" to="/pricing">
                {L("عرض الخطط", "View plans")}
              </Link>
            </div>
          </div>
        )}
      </Loadable>
    </SettingsFrame>
  );
}
