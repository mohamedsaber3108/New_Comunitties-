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
| Payments, product analytics | stay off | `PAYMOB_ENABLED` and `EVENTS_ENABLED` not true (`EVENTS_ENABLED` is the product-analytics switch, not community events) |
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

## Later release: polls in posts

Needs migration `0016_polls` (new tables Polls, PollOptions, PollVotes; additive). No env switch and no new package. Optional: `RATE_LIMIT_POLL_VOTE_PER_10MIN` (default 30). Details: `docs/POLLS.md`.

## Later release: security fixes S1-S6

No migration. The app now listens on 127.0.0.1 by default (set `HOST` to change); checked: nginx upstreams, health checks and `install-alongside.sh` all use 127.0.0.1 (live port 3101), so the live deploy is unaffected. New optional `RATE_LIMIT_SIGNUP_PER_IP_HOUR` (default 10). Google sign-in no longer links an unverified local account; a locked account now answers like a wrong password (`invalid_credentials`).

## Note: REQUIRE_ADMIN_MFA (spec 7.16)

Before release, an owner decision: keep `REQUIRE_ADMIN_MFA=true` in the live env file only after every staff account has enrolled two-factor (the new step-up actions need it); this branch does not change any live env.
