# PROGRESS — USAM Communities (landing, motion, transformation)

Updated: 2026-12-15 08:00 UTC.

## Morning summary

**Done overnight:** PRs 76 to 83 are merged into main. The tested code is `514b449`; later main commits are docs only. GitHub CI is green on every merged PR, and the full local e2e run on the combined code passed 193 of 193.

**Live:** the site still runs `508c13f` (read from /api/v1/health). Everything merged overnight waits for you to run the deploy commands below.

**Blocked on you:** hero copy, testimonials, partner logos, photos, turning events on, and the new-member posting rule.

**What you do:** run the deploy commands below, then send what's listed under "Needs from me".

## Overall: 27 of 31 tasks done = 87%. The other 4 need you (⛔).

## Checklist

Legend: ✅ Done (merged, builds, tests pass) · 🟡 In progress · ❌ Not started · ⛔ Blocked (needs owner)

### A. Landing and motion plan
| # | Task | Status | Where |
|---|---|---|---|
| A1 | Motion foundation | ✅ live | PR 68 |
| A2 | Hero Act 1 | ✅ live | PR 69 |
| A3 | Acts 2 and 3 (pinned pathways, interactive cards) | ✅ live | PR 70 |
| A4 | Landing sections (reveals, count-up, marquee, magnetic, Lenis) | ✅ live | PR 71 |
| A5 | Site-wide micro-interactions + Lottie | ✅ live | PR 72 |
| A6 | Every page gets life | ✅ live | PR 73 |
| A7 | WebGL hero layer | ✅ live | PR 74 |
| A8 | Admin motion, Arabic headings, docs, Lighthouse report | ✅ live | PR 75 |
| A9 | Independent review + fixes | ✅ live | PR 75 |
| A10 | Mobile Lighthouse targets (perf ≥ 85, LCP < 2.5 s, CLS < 0.05) | ✅ merged | PR 76 (local: perf 96, LCP 2.3 s, CLS 0.001) |
| A11 | Final hero copy, testimonials, partner logos, photos | ⛔ needs you | — |
| A12 | Deploy of the motion stack | ✅ live 2026-12-15 01:52 UTC | `outputs/communities/DEPLOY_NOW_508c13f.md` |
| A13 | Rollback really works (old UNDO went back to main) | ✅ fixed | branch `communities/release-508c13f`, new UNDO block |

### B. Full transformation request
| # | Task | Status | Where |
|---|---|---|---|
| B1 | Complete audit | ✅ | PR 78 |
| B2 | Route and journey inventory | ✅ | PR 78 |
| B3 | 20+ features researched (30 found) | ✅ | PR 78 |
| B4 | SEO: icons, manifest, og image, robots, sitemap, per-route titles | ✅ | PR 77 |
| B5 | Desktop cursor + focus polish | ✅ | PR 79 |
| B6 | Plain error sentences instead of codes | ✅ | PR 80 |
| B7 | Verified-email guidance | ✅ | PR 80 |
| B8 | Page error screen | ✅ | PR 80 |
| B9 | HTTP 404 for unknown pages | ✅ | PR 80 |
| B10 | Image descriptions in the post composer | ✅ | PR 81 |
| B11 | Landing first paint without JS | ✅ | PR 76 |
| B12 | Route-level code splitting | ✅ decided: deferred | see Decisions |
| B13 | Event reminders + add to calendar | ⛔ events are off | see Needs from me |
| B14 | New-member trial / post approval | ⛔ business rule | see Needs from me |
| B15 | `dir="auto"` on post text | ✅ already in code | |
| B16 | 11 system docs | ✅ | PR 83 |
| B17 | Design system + cursor docs | ✅ | DESIGN_SYSTEM.md, PR 79 |
| B18 | PROGRESS.md | ✅ | this file |

Still to do on the deploy side: deploy `514b449`. You run it with the commands below.

## Needs from me
| What | Where it is used | What to send |
|---|---|---|
| Final hero text | `src/landing/heroCopy.js` | Arabic + English: 3 headline lines, 1 body line, 1 footer line |
| Testimonials | landing marquee | name, role, quote, written permission |
| Partner logos | landing marquee | SVG or PNG + permission |
| Photos | hero (optional) | 2–4 photos you own |
| Events on? | B13 needs `EVENTS_ENABLED=true` | yes or no |
| New-member rule | B14 changes who can post | yes or no, and how many days or posts a new member waits |

## Decisions I made
1. **Code splitting deferred.** The landing already paints from static HTML before any JS (LCP 2.3 s). Splitting the 13k-line `src/main.jsx` is a big move with real regression risk and little user gain now.
2. **Error toasts keep their kind.** Only the text changes, so roles, timing and tests stay the same.
3. **404 keeps the app.** Unknown URLs get HTTP 404 but still show the not-found screen. `server/route-paths.test.js` fails if the route list drifts.
4. **Sitemap leaves out /events** while events are off.
5. **The system cursor stays visible.** The ring is an extra layer, desktop only.
6. **No invented content.** No fake testimonials, logos, numbers or typing signs.
7. **Flaky tests made stable.** The marquee hover and the journey Join button no longer fail at random.

## Deploy commands (main, tested release 514b449)

Full sheet: `/home/ec2-user/projects/usam-ops-status/outputs/communities/DEPLOY_NOW_514b449.md`.

Set by hand: nothing new. Check that `/etc/usam-communities/env` has `APP_ORIGIN=https://communities.usamif.com` (the sitemap uses it).

**0. Snapshot.** AWS console: EC2 → Instances → Hub → Storage → the volume → Actions → Create snapshot. Description: `communities pre-514b449`.

**1. Connect to Hub** with EC2 Instance Connect. Run each block alone, in order.

**2. Checks and backup** (database + app copy):
```bash
if [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 508c13f861a38c966fc8849a7223be28d5dc30f4 ] && sudo grep -q "^MFA_ENCRYPTION_KEY=." /etc/usam-communities/env && sudo grep -q "^REQUIRE_ADMIN_MFA=true" /etc/usam-communities/env && ! sudo grep -q "^EVENTS_ENABLED=true" /etc/usam-communities/env && [ "$(df -m --output=avail /var/backups | tail -1 | tr -d ' ')" -gt 2000 ] && [ "$(free -m | awk '/^Mem:/{print $7}')" -gt 1500 ]; then STAMP=$(date +%Y%m%d-%H%M%S); B=/var/backups/communities-pre-514b449-$STAMP; sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD | tee ~/communities-rollback.txt; if sudo mkdir -p $B && sudo chmod 700 $B && sudo -u postgres pg_dump -Fc usam_communities | sudo tee $B/db.dump > /dev/null && sudo tar -cpzf $B/app-release.tgz -C /opt/usam-communities app && sudo test -s $B/db.dump && sudo test -s $B/app-release.tgz; then echo "$B" | tee ~/communities-backup-dir.txt; sudo ls -l $B; echo "PART 1 PASS"; else echo "STOP: backup failed or a file is empty. Do not deploy."; fi; else echo "STOP: a check failed. Send the output."; fi
```
You should see: `508c13f861a38c966fc8849a7223be28d5dc30f4`, the backup folder, two files above 0 bytes, then `PART 1 PASS`.

**3. Deploy** (pull main, install, build, back up again, migrate, restart, health check). It stops if main does not contain the tested release `514b449`:
```bash
if [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 508c13f861a38c966fc8849a7223be28d5dc30f4 ] && sudo grep -q "^MFA_ENCRYPTION_KEY=." /etc/usam-communities/env && sudo grep -q "^REQUIRE_ADMIN_MFA=true" /etc/usam-communities/env && sudo -u usam git -C /opt/usam-communities/app fetch --quiet origin main && sudo -u usam git -C /opt/usam-communities/app merge-base --is-ancestor 514b4497af7f044c26d931ca75e2be1a229de567 origin/main; then if sudo bash /opt/usam-communities/app/deploy/install-alongside.sh && sleep 20 && [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3101/api/v1/health)" = 200 ]; then sudo -u usam git -C /opt/usam-communities/app rev-parse --short=12 HEAD; echo "PART 2 PASS"; else echo "STOP: install or health check failed. Run UNDO now."; fi; else echo "STOP: nothing changed. Send the output."; fi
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
