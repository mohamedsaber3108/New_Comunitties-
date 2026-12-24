# Account growth: passkeys, referrals, web push, PWA (migration 0031)

## Passkeys (feature 42)

- Settings -> Security -> Passkeys: add, rename, remove. Adding or removing needs step-up: the password (accounts that have one), plus the authenticator code or a recovery code when two-factor is on. An account with no password confirms with an existing passkey.
- Sign in: login page, "Sign in with a passkey" button and browser autofill (conditional UI). The password form stays as the fallback.
- Relying party id and origin come from `APP_ORIGIN`. It must be the real https domain. Browsers refuse passkeys on an IP address, so test on the real domain.
- Challenges are stored on the server (table `WebAuthnChallenges`), valid 5 minutes, deleted on first use (even when the answer is wrong). Counters, attestation and signatures are checked by `@simplewebauthn/server`. User verification (PIN, fingerprint, face) is required.
- Decisions:
  - A passkey sign-in replaces both password and TOTP code (it is possession plus verification).
  - For step-up (`/auth/mfa/*`, admin actions that use `stepUp`) a fresh passkey assertion can replace the TOTP code. The password is still required. TOTP, recovery codes, replay protection and `REQUIRE_ADMIN_MFA` (default OFF) are unchanged.
  - Staff with a passkey count as enrolled for `REQUIRE_ADMIN_MFA`. A staff account whose only second factor is a passkey must use "Sign in with a passkey"; the password form answers `passkey_required`.
  - The last passkey cannot be removed when it is the only way in (no password and no Google link), or when `REQUIRE_ADMIN_MFA` is on and a staff member has no TOTP.
- Recovery: a member who loses every passkey signs in with the password. A TOTP user uses a recovery code. A staff member is reset by a super admin (Admin -> Users -> Reset MFA now also removes passkeys).
- Limits: 10 passkeys per member, rate limits on every passkey route, audit rows `passkey_added`, `passkey_renamed`, `passkey_deleted`, `passkey_login`.

## Referrals (feature 47)

- `/invite` (also linked from Settings -> Account): personal link `/join?ref=CODE`, copy, WhatsApp share, "Invited members" counter, cancel link and get a new one.
- `/join?ref=CODE` keeps the code in the browser and opens sign-up; sign-up sends it once.
- A referral is counted once, when the new member verifies the email (at sign-up when `REQUIRE_EMAIL_VERIFICATION` is off).
- Not counted: same browser on the same network as the referrer's own sessions, a second account from the same network + browser already counted for this referrer, anything over `REFERRAL_DAILY_CAP` (default 20) counted invites in 24 hours.
- Reward: the counter and a badge on the referrer's profile. No money, no plan change.
- Privacy: the referrer sees counts. A new member is named to the referrer only if that member turns it on at `/invite`.
- Switch: feature flag `referrals.enabled` (default ON) in Admin -> Feature flags, or the switch on Admin -> Growth -> Referrals (top referrers and reasons for uncounted invites). Referrals started while the switch is off stay "waiting".
- Flag keys may now contain one dot (for example `referrals.enabled`).

## Web push (feature 35)

- OFF by default. Needs `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:` or `https://`) and the feature flag `push.enabled` switched on.
- `node scripts/generate-vapid-keys.mjs mailto:you@example.org` prints a new key pair. Nothing is written to disk.
- Settings -> Notifications: "Turn on push for this device" (the browser permission prompt appears only after the click), "Send a test", and a push switch in the preferences form.
- Server: devices are stored per browser (`PushSubscriptions`). Endpoints must be https, port 443, a real host name (no IP, localhost or single-label name), at most 500 characters. Dead endpoints (404, 410) are deleted; a device is dropped after 8 failures in a row.
- Sending: `notify()` queues a `push` job in the existing outbox; the worker sends it. The notification kinds and the member's allow-list are respected, as is the push switch. There are no quiet-hours rules in the product, so none apply. Payload: a fixed label per kind and a same-site link, never message text or names ("New message" for a DM). TTL one hour, urgency high for DMs and security alerts. At most 30 pushes per member per hour.
- Service worker: `push` and `notificationclick` handlers in `public/sw.js`. It still never touches `/api`.

## PWA (feature 34)

- "Update available" toast when a new service worker is waiting. The page reloads only after the person clicks Reload (the page then asks the worker to take over).
- Install button in Settings -> Account, shown only when the browser offers installation.
- Maskable icons are now separate files (`/brand/icon-maskable-192.png`, `-512.png`) with the artwork inside the central safe zone (checked by a test). Manifest shortcuts: Feed, Messages.

## Undo

- Turn features off without a deploy: flags `referrals.enabled` and `push.enabled`; removing the VAPID variables also turns push off.
- Passkeys: members remove them in Settings; a super admin uses Reset MFA. Password sign-in keeps working for members.
- Migration 0031 is additive. `node server/migrate.js down` drops only the tables it created (`Passkeys`, `WebAuthnChallenges`, `ReferralCodes`, `Referrals`, `PushSubscriptions`); the two added columns (`Users.passkeyCount`, `NotificationPreferences.push`) are harmless and stay.
