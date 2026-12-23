# Billing and subscriptions

## Implemented and tested

- Four EGP plans: Free, Plus, Pro and Organization.
- Monthly and annual cycles; annual pricing equals ten monthly payments.
- `Plan`, `Subscription` and `PaymentAttempt` models.
- Public plan catalog, member billing summary, idempotent subscription request, cancellation, admin pending queue and explicit activation.
- Free plans activate immediately. Paid plans remain `pending_payment` until verified.
- The hosted Site stores the selected state on the current device and clearly states that no charge occurred.

## Production gate

The card provider is the Mastercard Payment Gateway (MPGS) of Bank of Alexandria, Hosted Checkout. The integration is built (session, server-side order retrieval, notification secret, replay protection, partial/full refunds, reconcile job) but live checkout stays **OFF** (`PAYMENTS_ENABLED=false`) until the bank's test walkthrough in `DEPLOY.md` passes and approved legal terms and tax/invoice decisions are complete. Raw card data must never enter this application.

## Price hypothesis

| Plan | Monthly | Annual |
|---|---:|---:|
| Free | EGP 0 | EGP 0 |
| Plus | EGP 149 | EGP 1,490 |
| Pro | EGP 349 | EGP 3,490 |
| Organization | EGP 1,499 | EGP 14,990 |

These prices are launch hypotheses and must be reviewed using conversion, retention, usage and support-cost evidence.
