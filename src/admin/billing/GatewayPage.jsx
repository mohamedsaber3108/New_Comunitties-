// Payment gateway (super admin): what is configured, the health of the last
// gateway calls, and a "Test connection" button (step-up, rate limited,
// audited). Values of secrets are never shown: only "configured" or "missing".
// The test is one read-only call; it never turns payments on.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { BillingPage, Loadable, useLang, useLoad } from "./shared.jsx";
import StepUpDialog from "../ops/StepUpDialog.jsx";
import { fmtDateTime, post } from "../ops/ops.js";
import "../ops/ops.css";

// Plain words for the codes of POST /payment-gateway/test.
function resultText(L, r) {
  const off = r.paymentsEnabled ? "" : L(" المدفوعات ما زالت متوقفة.", " Payments are still off.");
  const map = {
    ok: L("الاتصال ناجح. بيانات الاعتماد مقبولة من البنك.", "Connection works. The bank accepted the credentials."),
    not_configured: L("إعدادات البوابة ناقصة. أكمل القيم المفقودة أولًا.", "The gateway settings are incomplete. Set the missing values first."),
    invalid_gateway_url: L("عنوان البوابة غير صالح. يجب أن يكون https بدون مسار.", "The gateway address is not valid. It must be https with no path."),
    unauthorized: L("رفض البنك بيانات الاعتماد (401/403). راجع رقم التاجر وكلمة مرور واجهة البرمجة.", "The bank refused the credentials (401/403). Check the merchant id and the API password."),
    timeout: L("انتهت مهلة الاتصال بالبوابة.", "The gateway did not answer in time."),
    network_error: L("تعذر الوصول إلى البوابة من الخادم.", "The server could not reach the gateway."),
    gateway_error: L("البوابة أعادت خطأ من جانبها. حاول لاحقًا.", "The gateway returned an error on its side. Try again later."),
  };
  return (map[r.code] || L(`رد غير متوقع من البوابة (${r.code}).`, `Unexpected gateway answer (${r.code}).`)) + off;
}

export default function GatewayPage() {
  const { L, lang } = useLang();
  const state = useLoad("/payment-gateway");
  const [dialog, setDialog] = useState(false);
  const [result, setResult] = useState(null);
  const d = state.data;
  const when = (x) => (x?.at ? `${fmtDateTime(x.at, lang)}` : L("لا يوجد بعد", "None yet"));
  const call = (x) => (x?.at ? `${fmtDateTime(x.at, lang)}${x.code ? ` · ${x.code}` : ""}` : L("لا يوجد بعد", "None yet"));
  return (
    <BillingPage title={L("بوابة الدفع", "Payment gateway")}>
      <Loadable state={state} isEmpty={!d} empty={{ title: L("لا بيانات", "No data"), body: "" }}>
        {d && (
          <>
            <section className="ops-card" aria-labelledby="gw-status">
              <h2 id="gw-status">{L("الحالة", "Status")}</h2>
              <p className="bill-note" role="status">
                {d.paymentsEnabled
                  ? L("المدفوعات: مفعّلة (PAYMENTS_ENABLED=true).", "Payments: ON (PAYMENTS_ENABLED=true).")
                  : L("المدفوعات: متوقفة (PAYMENTS_ENABLED=false). لا أحد يستطيع الدفع الآن.", "Payments: OFF (PAYMENTS_ENABLED=false). Nobody can pay now.")}
              </p>
              <table className="bill-table">
                <thead>
                  <tr>
                    <th>{L("الإعداد", "Setting")}</th>
                    <th>{L("الحالة", "State")}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.settings.map((s) => (
                    <tr key={s.name}>
                      <td data-label={L("الإعداد", "Setting")}>
                        <span className="ops-ltr">{s.name}</span>
                      </td>
                      <td data-label={L("الحالة", "State")}>
                        <span className={`bill-chip ${s.state === "configured" ? "bill-chip-paid" : "bill-chip-failed"}`}>
                          {s.state === "configured" ? L("مضبوط", "Configured") : L("مفقود", "Missing")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <dl className="gw-kv">
                <dt>{L("عنوان البوابة", "Gateway host")}</dt>
                <dd className="ops-ltr">{d.gatewayOrigin || (d.gatewayUrlValid ? "—" : L("غير مضبوط أو غير صالح", "Not set or not valid"))}</dd>
                <dt>{L("إصدار الواجهة", "API version")}</dt>
                <dd className="ops-ltr">{d.apiVersion}</dd>
                <dt>{L("العملة", "Currency")}</dt>
                <dd className="ops-ltr">{d.currency}</dd>
                <dt>{L("رابط الإشعارات للبنك", "Notification URL for the bank")}</dt>
                <dd className="ops-ltr">{d.notificationUrl}</dd>
                <dt>{L("ترويسة السر في الإشعار", "Secret header of the notification")}</dt>
                <dd className="ops-ltr">{d.notificationHeader}</dd>
              </dl>
            </section>

            <section className="ops-card" aria-labelledby="gw-health">
              <h2 id="gw-health">{L("آخر المكالمات", "Recent activity")}</h2>
              <dl className="gw-kv">
                <dt>{L("آخر نجاح", "Last successful call")}</dt>
                <dd>{when(d.lastSuccess)}</dd>
                <dt>{L("آخر فشل", "Last failed call")}</dt>
                <dd>{call(d.lastFailure)}</dd>
                <dt>{L("مدفوعات تحتاج مراجعة", "Payments needing review")}</dt>
                <dd>{d.needsReview}</dd>
                <dt>{L("استردادات معلقة", "Refunds pending")}</dt>
                <dd>{d.refunds.pending}</dd>
                <dt>{L("استردادات غير معروفة", "Refunds unknown")}</dt>
                <dd>{d.refunds.unknown}</dd>
                <dt>{L("آخر تسوية", "Last reconcile run")}</dt>
                <dd>{d.lastReconcile?.at ? `${fmtDateTime(d.lastReconcile.at, lang)} · ${d.lastReconcile.status}` : L("لم تعمل بعد منذ تشغيل الخادم", "Not run since the server started")}</dd>
              </dl>
              <p className="ops-meta">{L("سجل آخر المكالمات في ذاكرة الخادم ويُمسح عند إعادة التشغيل.", "The call record is kept in server memory and clears on restart.")}</p>
            </section>

            <section className="ops-card" aria-labelledby="gw-test">
              <h2 id="gw-test">{L("اختبار الاتصال", "Test connection")}</h2>
              <p className="ops-meta">
                {L(
                  "مكالمة واحدة للقراءة فقط إلى البوابة. لا تنشئ طلبًا ولا خصمًا ولا تفعّل المدفوعات.",
                  "One read-only call to the gateway. It creates no order and no charge, and it does not turn payments on.",
                )}
              </p>
              <div>
                <button type="button" className="button button-accent" onClick={() => setDialog(true)}>
                  {L("اختبار الاتصال", "Test connection")}
                </button>
              </div>
              {result && (
                <p role="status" className={result.ok ? "bill-notice" : "bill-error"} data-testid="gw-result">
                  {resultText(L, result)}
                </p>
              )}
            </section>
          </>
        )}
      </Loadable>
      {dialog && (
        <StepUpDialog
          title={L("اختبار الاتصال ببوابة الدفع", "Test the payment gateway connection")}
          intro={L("مكالمة قراءة فقط. المدفوعات تبقى كما هي.", "Read-only call. The payments switch stays as it is.")}
          submitLabel={L("اختبار", "Run test")}
          onClose={() => setDialog(false)}
          onSubmit={async ({ password, code }) => {
            setResult(await post("/payment-gateway/test", { password, code }));
            setDialog(false);
            state.reload();
          }}
        />
      )}
    </BillingPage>
  );
}
