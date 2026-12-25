// -------------------------------------------------------------------------
// Content-Security-Policy builder.
//
// The base policy allows only our own origin. The card gateway host is added
// ONLY when PAYMENTS_ENABLED=true and MPGS_GATEWAY_URL is a valid https URL,
// and then to exactly three directives. script-src never gets 'unsafe-inline'
// or 'unsafe-eval'.
// -------------------------------------------------------------------------
import { gatewayOrigin } from "./mpgs.js";

export const CSP_REPORT_PATH = "/api/v1/csp-report";

export function buildCsp(mpgsConfig, production) {
  const origin = gatewayOrigin(mpgsConfig, production);
  const gw = origin ? ` ${origin}` : "";
  return [
    "default-src 'self'",
    // script-src: Checkout.js is served from the gateway host
    // (https://<host>/static/checkout/checkout.min.js). It is loaded only on
    // the checkout page, so without this entry the browser blocks the script.
    `script-src 'self'${gw}`,
    "style-src 'self' 'unsafe-inline'",
    // Fonts come only from the bundle (/assets, FE-07); none is inlined.
    "font-src 'self'",
    "img-src 'self' data: https:",
    // connect-src: Checkout.js talks to the gateway with XHR/fetch to
    // validate the session before it shows the payment page.
    `connect-src 'self'${gw}`,
    // frame-src: Checkout.js can render the payment page (and the 3-D Secure
    // challenge) inside a frame served from the gateway host.
    origin ? `frame-src ${origin}` : "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Violation reports (server/telemetry.js). report-uri is the widely
    // supported form; report-to names the endpoint sent in Reporting-Endpoints.
    `report-uri ${CSP_REPORT_PATH}`,
    "report-to csp-endpoint",
  ].join("; ");
}
