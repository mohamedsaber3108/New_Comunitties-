# DEPLOY — USAM Communities (communities.usamif.com, server "Hub")

Written 2026-12-15. Nothing here has been run on the server. The owner runs it. Paste one block at a time into the Hub terminal (EC2 Instance Connect). Each block checks itself, prints PASS or STOP, and never closes the session.

## What this deploys

| Item | Value |
|---|---|
| Deploy | `origin/main`. It must contain the tested release `4ba09d3` (`4ba09d32d2918fce20229e72344d378c6bc97410`). Later main commits are docs only. |
| Live now (undo target) | `508c13f861a38c966fc8849a7223be28d5dc30f4`, also on branch `communities/release-508c13f` |
| Tested | GitHub CI green on every merged PR (lint, unit tests, build, full e2e). Local full e2e on the combined code: 193/193. |
| What changes | faster mobile first paint (static hero shell), SEO tags + robots.txt + sitemap.xml + icons, desktop cursor ring, plain error sentences, page error screen, HTTP 404 for unknown pages, image descriptions in the post composer, Add to calendar on event pages. Built but OFF until you set a switch: event reminder emails, new-member post review. Ready but empty until you add content: testimonials and partner logos. |
| Migrations | `0014_pinned_posts`, `0015_search_text`, `0016_polls`, `0017_saved_replies`, `0018_member_tags` (all additive, applied in order by `node server/migrate.js up`). See `docs/PINNED_POSTS.md`, `docs/SEARCH_ARABIC.md`, `docs/POLLS.md`, `docs/MODERATOR_QUEUE_BULK.md`, `docs/MEMBER_TAGS.md`. |
| New packages | none |
| New env vars | optional only (see below). The site runs the same without them. |

## Set by hand (owner)

| What | Needed? | How |
|---|---|---|
| Disk snapshot of Hub | yes, before step 2 | AWS console → EC2 → Instances → Hub → Storage → volume → Actions → Create snapshot |
| `APP_ORIGIN=https://communities.usamif.com` in `/etc/usam-communities/env` | check it is there (the sitemap uses it) | `sudo grep ^APP_ORIGIN /etc/usam-communities/env` |
| Secrets | no change | `MFA_ENCRYPTION_KEY`, `DATABASE_URL` stay as they are |
| Ports, security groups, DNS, nginx | no change | do not open 8080, do not run `enable-https.sh` |
| Payments, product analytics | stay off | `PAYMENTS_ENABLED` and `EVENTS_ENABLED` not true (`EVENTS_ENABLED` is the product-analytics switch, not community events) |
| Event reminder emails (optional) | off by default | to turn on: add `EVENT_REMINDERS_ENABLED=true` (and optionally `EVENT_REMINDER_HOURS=24`) to `/etc/usam-communities/env`, then `sudo systemctl restart usam-communities` |
| New-member post review (optional) | off by default | to turn on: add `NEW_MEMBER_REVIEW_DAYS=7` (any number of days) to `/etc/usam-communities/env`, then `sudo systemctl restart usam-communities`. Held posts appear in Admin → Reports with a Publish button. |
| Testimonials, partner logos (optional) | empty | fill `src/landing/socialProof.js` (format in the file) in a PR; they show after the next deploy |
| Hero text (optional) | current text stays | edit `src/landing/heroCopy.js` in a PR |

## Check: sign-in origin settings

Both `APP_ORIGIN` and `FRONTEND_URL` in `/etc/usam-communities/env` must equal exactly `https://communities.usamif.com` (no trailing slash, no `www`, no `http`). A wrong value makes sign-in fail with `origin_rejected` or sends Google sign-in back to the wrong address. Run on the Hub server:

`sudo grep -E '^(APP_ORIGIN|FRONTEND_URL)=' /etc/usam-communities/env`

## Commands, in order

The install script `deploy/install-alongside.sh` does pull → install (`npm ci`) → build (`npm run build:ec2`) → database backup → migrations (`node server/migrate.js up`) → systemd restart of `usam-communities` → health check, in one run.

**0. Snapshot.** AWS console: EC2 → Instances → Hub → Storage → the volume → Actions → Create snapshot. Description: `communities pre-4ba09d3`.

**1. Connect to Hub** with EC2 Instance Connect. Run each block alone, in order.

**2. Checks and backup** (database + app copy):
```bash
if [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 508c13f861a38c966fc8849a7223be28d5dc30f4 ] && sudo grep -q "^MFA_ENCRYPTION_KEY=." /etc/usam-communities/env && sudo grep -q "^REQUIRE_ADMIN_MFA=true" /etc/usam-communities/env && ! sudo grep -q "^EVENTS_ENABLED=true" /etc/usam-communities/env && [ "$(df -m --output=avail /var/backups | tail -1 | tr -d ' ')" -gt 2000 ] && [ "$(free -m | awk '/^Mem:/{print $7}')" -gt 1500 ]; then STAMP=$(date +%Y%m%d-%H%M%S); B=/var/backups/communities-pre-4ba09d3-$STAMP; sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD | tee ~/communities-rollback.txt; if sudo mkdir -p $B && sudo chmod 700 $B && sudo -u postgres pg_dump -Fc usam_communities | sudo tee $B/db.dump > /dev/null && sudo tar -cpzf $B/app-release.tgz -C /opt/usam-communities app && sudo test -s $B/db.dump && sudo test -s $B/app-release.tgz; then echo "$B" | tee ~/communities-backup-dir.txt; sudo ls -l $B; echo "PART 1 PASS"; else echo "STOP: backup failed or a file is empty. Do not deploy."; fi; else echo "STOP: a check failed. Send the output."; fi
```
You should see: `508c13f861a38c966fc8849a7223be28d5dc30f4`, the backup folder, two files above 0 bytes, then `PART 1 PASS`.

**3. Deploy** (pull main, install, build, back up again, migrate, restart, health check). It stops if main does not contain the tested release `4ba09d3`:
```bash
if [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 508c13f861a38c966fc8849a7223be28d5dc30f4 ] && sudo grep -q "^MFA_ENCRYPTION_KEY=." /etc/usam-communities/env && sudo grep -q "^REQUIRE_ADMIN_MFA=true" /etc/usam-communities/env && sudo -u usam git -C /opt/usam-communities/app fetch --quiet origin main && sudo -u usam git -C /opt/usam-communities/app merge-base --is-ancestor 4ba09d32d2918fce20229e72344d378c6bc97410 origin/main; then if sudo bash /opt/usam-communities/app/deploy/install-alongside.sh && sleep 20 && [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3101/api/v1/health)" = 200 ]; then sudo -u usam git -C /opt/usam-communities/app rev-parse --short=12 HEAD; echo "PART 2 PASS"; else echo "STOP: install or health check failed. Run UNDO now."; fi; else echo "STOP: nothing changed. Send the output."; fi
```
You should see: the install log, `USAM Communities ... installed`, a 12-letter commit id, then `PART 2 PASS`.

**4. Verify live:**
```bash
L=$(sudo -u usam git -C /opt/usam-communities/app rev-parse --short=12 HEAD); if curl -s https://communities.usamif.com/api/v1/health | grep -q "$L" && [ "$(curl -s -o /dev/null -w '%{http_code}' https://communities.usamif.com/)" = 200 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' https://communities.usamif.com/api/v1/admin/status)" = 401 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' https://communities.usamif.com/this-page-does-not-exist)" = 404 ] && curl -s https://communities.usamif.com/sitemap.xml | grep -q "communities.usamif.com/pricing" && [ "$(curl -s -o /dev/null -w '%{http_code}' https://hub.usamif.com/)" = 200 ] && sudo systemctl is-active usam-communities; then echo "LIVE OK $L"; else echo "STOP: a live check failed. If visitors see an error, run UNDO."; fi
```
You should see: `active`, then `LIVE OK` and the commit id.

**UNDO** (only if step 3 or 4 says STOP). The install script always deploys a branch, so undo uses the branch `communities/release-508c13f`, which points at the old release:
```bash
if [ "$(cat ~/communities-rollback.txt)" = 508c13f861a38c966fc8849a7223be28d5dc30f4 ]; then if sudo BRANCH=communities/release-508c13f bash /opt/usam-communities/app/deploy/install-alongside.sh && sleep 20 && [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 508c13f861a38c966fc8849a7223be28d5dc30f4 ]; then echo "UNDO PASS: live is 508c13f again"; else echo "STOP: undo did not finish. The backup folder is in ~/communities-backup-dir.txt. Do not run migrate.js down."; fi; else echo "STOP: rollback file is wrong. Send its content."; fi
```
No migration runs in this release, so undo needs no database step.

## After any deploy: compression check

The app serves its JS, CSS and HTML precompressed (brotli, then gzip). Run on any computer (it only reads the public site; take the file name from the page):
```bash
A=$(curl -s https://communities.usamif.com/ | grep -o '/assets/index-[A-Za-z0-9_-]*\.js' | head -1); curl -sI -H 'Accept-Encoding: br' "https://communities.usamif.com$A" | grep -i -E '^(content-encoding|vary|content-length)'; curl -sI -H 'Accept-Encoding: gzip' "https://communities.usamif.com$A" | grep -i '^content-encoding' # done
```
You should see `content-encoding: br` (and `vary: Accept-Encoding`), then `content-encoding: gzip`. If no `content-encoding` line shows, the build has no .br/.gz files: re-run `npm run build:ec2` (it writes them) and restart `usam-communities`.

## Later release: polls in posts

Needs migration `0016_polls` (new tables Polls, PollOptions, PollVotes; additive). No env switch and no new package. Optional: `RATE_LIMIT_POLL_VOTE_PER_10MIN` (default 30). Details: `docs/POLLS.md`.

## Later release: security fixes S1-S6

No migration. The app now listens on 127.0.0.1 by default (set `HOST` to change); checked: nginx upstreams, health checks and `install-alongside.sh` all use 127.0.0.1 (live port 3101), so the live deploy is unaffected. New optional `RATE_LIMIT_SIGNUP_PER_IP_HOUR` (default 10). Google sign-in no longer links an unverified local account; a locked account now answers like a wrong password (`invalid_credentials`).

## Note: REQUIRE_ADMIN_MFA (spec 7.16)

Before release, an owner decision: keep `REQUIRE_ADMIN_MFA=true` in the live env file only after every staff account has enrolled two-factor (the new step-up actions need it); this branch does not change any live env.

## Bank of Alexandria card payments (MPGS)

Card payments use the bank's Mastercard Payment Gateway (MPGS), Hosted Checkout. The member types the card on the bank's page, never on ours. The previous card provider is removed. The code is built but **off** (`PAYMENTS_ENABLED=false`) until you finish this section. Migration `0026_mpgs_payments` (additive: one new column, one new table `PaymentRefunds`) runs with the normal deploy. Old payment rows from the previous provider stay in the database and still show in billing history, receipts and the admin payments list.

### What the bank gives you

| Item | Goes into | Secret? |
|---|---|---|
| Merchant id (on the TEST gateway it is usually prefixed `TEST`) | `MPGS_MERCHANT_ID` | no |
| API password (Merchant Administration → Integration Settings → API password) | `MPGS_API_PASSWORD` | **yes** |
| Gateway URL, for example `https://<bank-test-host>` (https only, no path) | `MPGS_GATEWAY_URL` | no |
| Webhook secret: you choose a long random value and type the same value in the bank's webhook settings | `MPGS_WEBHOOK_SECRET` | **yes** |
| API version the bank supports (default `100`; 62 or higher works) | `MPGS_API_VERSION` | no |
| Currency | `MPGS_CURRENCY` (default `EGP`) | no |

### Where each value goes

All six go into `/etc/usam-communities/env` on the **Hub** server (the same file as `APP_ORIGIN`). Open it on Hub with `sudo nano /etc/usam-communities/env`, add the lines below, save. Do not paste the values into chat, email or git.

```
PAYMENTS_ENABLED=true
MPGS_MERCHANT_ID=<from the bank>
MPGS_API_PASSWORD=<from the bank>
MPGS_GATEWAY_URL=<from the bank>
MPGS_WEBHOOK_SECRET=<a long random value you choose>
MPGS_API_VERSION=100
MPGS_CURRENCY=EGP
```

Then restart on Hub: `sudo systemctl restart usam-communities # done`. If any of the first four is missing, the service refuses to start and the log says which one (`sudo journalctl -u usam-communities -n 30 --no-pager`). With `PAYMENTS_ENABLED=false` none of the `MPGS_*` values is needed.

### Test on the bank's TEST gateway first

1. Use the bank's **test** merchant id, **test** gateway URL and test cards from the bank. Set `PAYMENTS_ENABLED=true` only on a test deploy, never first on the live site.
   How to create the test deploy: on a second small server (or a second folder and port on Hub), deploy the same release with `DB_DIALECT=sqlite` or an empty test database and its own `/etc/usam-communities/env` (own `APP_ORIGIN`, own `MPGS_*` test values).
   Never copy the live env file or the live database into it; sign up fresh test members there.
2. Give the bank this notification URL (Merchant Administration → Webhook Notifications; enable order status notifications and set the secret to the same value as `MPGS_WEBHOOK_SECRET`; the gateway sends it in the `X-Notification-Secret` header):
   `https://communities.usamif.com/api/v1/payments/mpgs/notify`
   (for a test deploy use that deploy's own host). If the bank only offers HMAC signing of notifications, tell us: the code does not verify HMAC today, only the shared-secret header, and the order is always re-read from the gateway before anything changes.
3. On the test site, as a member: pick the Plus plan, accept the terms, press "Continue to payment". You land on the bank's page. Pay with a bank **approved** test card: you return to "Payment successful" and billing shows **Active**.
4. Repeat with a bank **declined** test card: "Payment was not completed", billing stays "Payment confirmation pending". Close the bank page without paying: the page says "Checking your payment" (it never says "nothing was charged" on its own) and offers "Return to the payment page"; it shows "Payment cancelled" only after the bank itself reports the order as cancelled or declined.
5. As an admin, refund part of that payment (Admin → Payments → Refund, a reason of at least 10 characters), approve it as a second admin, then refund the rest. The bank's merchant portal must show two REFUND transactions. A refund above what is left is refused.
6. Check the bank's Merchant Administration shows each order id equal to our payment id (the UUID shown as "Reference" on the return page).
7. Leave a payment unpaid for more than 10 minutes, pay it at the bank, and do not open the return page: the background job (every 15 minutes) activates it. Admin → Payments → Reconcile does the same by hand.
8. Check the page headers once in the browser (developer tools, Network, any page): `Content-Security-Policy` names the gateway host in exactly `script-src`, `connect-src` and `frame-src`. If the browser console shows a CSP violation on the payment page, send the exact message (see the note on `form-action` below).

### Check on the server after the restart

```bash
curl -s https://communities.usamif.com/api/v1/payments/config # done
curl -s -o /dev/null -w '%{http_code}' -X POST https://communities.usamif.com/api/v1/payments/mpgs/notify # done
```
Expect `"enabled":true,"configured":true,"currency":"EGP"` from the first and `401` from the second (a call without the secret is refused).

### Go-live checklist

- [ ] The full test list above passed on the bank's TEST gateway, with the bank's own test cards.
- [ ] The bank gave the **live** merchant id, API password and gateway URL, and confirmed the live gateway has Hosted Checkout, refunds and webhook notifications enabled for EGP.
- [ ] Old-provider payments still waiting are settled by hand first. List them with the admin payments API (`GET /api/v1/admin/payments?status=pending`, signed in as admin; each item has `provider`), or in Admin → Payments filtered to Pending (rows created before the switch). Every row with `provider` = `paymob` and status `pending` or `created` must be checked in the previous provider's dashboard. Paid there: activate the membership by hand (Admin → Billing, two-person approval). Not paid: leave it, the member simply pays again on the new gateway. Do this before switching payments on, because the new job does not re-check old-provider rows.
- [ ] The notification URL and the secret are set in the bank's **live** merchant settings, and the same secret is in `MPGS_WEBHOOK_SECRET`.
- [ ] `APP_ORIGIN` and `FRONTEND_URL` are exactly `https://communities.usamif.com` (the bank sends members back to this address).
- [ ] Disk snapshot of Hub taken (AWS console → EC2 → Instances → Hub → Storage → volume → Create snapshot).
- [ ] Plan prices are final (owner decision still open: do not go live with placeholder prices).
- [ ] One real low-value payment made and refunded in full on the live site; both show in the bank's portal and in Admin → Payments.
- [ ] Staff know refunds need a reason and a second admin, and that a refund the bank did not answer (`provider_unknown`) is checked by a super_admin before anyone retries.
- [ ] `PAYMENTS_ENABLED=false` is the value to go back to (next section).

### Turn it off again

**Run only if there is a problem.** On Hub: `sudo nano /etc/usam-communities/env`, set `PAYMENTS_ENABLED=false` (the `MPGS_*` lines may stay), save, then `sudo systemctl restart usam-communities # done`. The site then shows plans without payment buttons, new checkouts answer "payments not enabled", and the notification endpoint refuses calls. Payments already started stay pending; when you turn payments on again the background job re-reads each order from the bank and settles it (activates, fails or expires it). While payments are off, refunds of card payments cannot be sent to the bank.

### Notes

- **Refunds of old Paymob payments are done in the Paymob dashboard, not here.** Approving such a refund in Admin → Approvals is refused (`legacy_provider_attempt`) and the request stays open: nothing is booked and the member gets no "refund issued" email. After you returned the money in the Paymob dashboard, the approver books it by approving with the explicit confirmation "refunded outside the system" (API field `refundedOutsideSystem: true`). Cancelling a paid event lists such tickets as "manual refund needed" in the answer (`refunds[].manualRefundNeeded`).
- **Payments that need review.** If the bank captured money we could not apply (wrong amount or currency, a ticket paid after the seat was taken, an activation that failed), the payment is kept, never auto-cancelled, every admin gets an in-app alert, and Admin → Payments → "Needs review" lists it with its code (`amount_mismatch`, `currency_mismatch`, `order_id_mismatch`, `refunded_at_gateway`, `captured_unapplied`, `captured_late_no_seat`). Check the bank's portal, then refund it (two-person approval) or fix it by hand. A payment captured after the seat hold lapsed is honoured if a seat is still free; otherwise it ends as a paid, flagged, refundable payment with no ticket.
- Checkout, the return page and the admin Reconcile button are rate limited (20 checkouts and 60 return or reconcile calls per 10 minutes per person).
- Amounts are stored in whole EGP; the bank gets two decimals (`149.00`). Refunds are whole EGP too.
- Content-Security-Policy: the gateway host is added only while `PAYMENTS_ENABLED=true` and `MPGS_GATEWAY_URL` is a valid https URL. The `form-action` directive stays `'self'`; if the bank's Checkout.js posts a form to its own host and the browser blocks it, the console says so and `form-action` needs the same host (send us the message).
- Nothing in the code was run against the bank's real gateway. The tests use a local mock that follows the public MPGS REST documentation.
