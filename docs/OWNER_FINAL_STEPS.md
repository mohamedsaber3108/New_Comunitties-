# خطوات المالك الأخيرة — USAM Communities

الموقع الحي الآن هو الإصدار `96bf24c52e1e`. كل شغل المرحلة دي موجود في طلبات دمج (PR) متراصة فوق بعض. لا شيء منها اتدمج في `main` ولا اتنشر، وكل ميزة الفلوس (البطاقات) مقفولة.

هذا الملف فيه كل الأوامر بالترتيب. نفّذ خطوة خطوة، وكل خطوة تطبع PASS أو STOP.

## 1. الوضع الحالي

| البند | القيمة |
|---|---|
| الإصدار الحي | `96bf24c52e1ea5691e990beef8bad281ccbec832` (فرع الرجوع: `communities/release-96bf24c`) |
| متدمج في main | PR رقم 111 إلى 124 |
| مفتوح، بالترتيب | 125 إلى 138 (ثم أي PR جديد بعده، الترتيب في `deploy/merge-stack.sh`) |
| أعلى migration | `0038_p1_features` (الكل إضافي، لا يمسح بيانات) |
| الدفع بالبطاقة | مقفول (`PAYMENTS_ENABLED=false`) |

مهم: قبل ما تدمج PR، غيّر قاعدته (base) إلى `main`. لو مسحت الفرع القديم قبل كده، GitHub بيقفل الـ PR اللي بعده (حصل ده مع #109). السكربت اللي تحت بيعمل ده لوحده، ومبيمسحش أي فرع.

## 2. الدمج في main

شغّل ده على جهازك، وأنت داخل بـ `gh auth login`. أول مرة بدون `--do` (تجربة بس، مبتغيرش حاجة):

```bash
cd ~/New_Comunitties- && git fetch origin && git checkout main && git pull origin main && bash deploy/merge-stack.sh # dry run
```

لو طلع `STOP`، اقرأ السبب (غالبًا فحص CI لسه شغال). لما يعدي كله، الدمج الحقيقي:

```bash
bash deploy/merge-stack.sh --do # merges 125 to 138 in order
```

السكربت بيدمج واحد واحد، ويتأكد إن الفحوصات الثلاثة (secrets, verify, e2e) خضرا على نفس الـ commit، ويحوّل الـ draft إلى جاهز.

بعد ما يخلص، اتأكد:

```bash
git pull origin main && git log --oneline -3 && ls server/migrations | tail -3 # done
```

## 3. قرارات لسه عندك (كلها مقفولة لحد ما تقرر)

| القرار | الحالة الحالية | إزاي تفتحه |
|---|---|---|
| أسعار الباقات | مفيش سعر، الباقة اللي بدون سعر مخفية | Admin → Billing → Plans، اكتب السعر الحقيقي |
| الدفع بالبطاقة (بنك الإسكندرية) | مقفول | اقرأ `DEPLOY.md` قسم MPGS، جرّب على بيئة اختبار الأول |
| الإيميل (إرسال جماعي والملخص الأسبوعي) | مقفول | مفيش مزوّد إيميل متحدد. لما تختار: `BROADCAST_EMAIL_ENABLED=true` |
| الأعضاء يعملوا مجتمعات | مقفول | Admin → Growth → Feature flags → `communities.member_create` |
| `REQUIRE_ADMIN_MFA` | شغال على الحي، ما اتغيرش | لا تغيّر قبل ما كل الموظفين يسجلوا المصادقة الثنائية |
| الإشعارات على الموبايل (Web push) | مقفول | اعمل مفاتيح VAPID (خطوة 6) ثم فعّل `push.enabled` |
| معاينة الروابط | مقفول | فلاج `linkpreview.enabled` |
| تجربة مجانية للباقة | مقفول | فلاج `plans.trial` (وبعدين `trialDays`) |
| الملخص الأسبوعي | مقفول | فلاج `digest.weekly` (لازم الإيميل شغال) |

## 4. قبل النشر

1. خد Snapshot لسيرفر Hub: AWS console ← EC2 ← Instances ← Hub ← Storage ← الـ volume ← Actions ← Create snapshot. الوصف: `communities pre-stack-deploy`.
2. افتح Hub بـ EC2 Instance Connect. اتأكد من اسم السيرفر:

```bash
hostname && ls /opt/usam-communities/app/deploy/install-alongside.sh # done
```

3. فولدر النسخ الاحتياطي لازم يكون ليه صلاحية كتابة لمستخدم `usam`:

```bash
sudo mkdir -p /var/backups/usam-communities && sudo chown usam: /var/backups/usam-communities && sudo chmod 700 /var/backups/usam-communities # done
```

4. اتأكد إن الأصل (origin) متظبط في ملف البيئة (لازم يطابق بالظبط، بدون شرطة في الآخر):

```bash
sudo grep -E '^(APP_ORIGIN|FRONTEND_URL)=' /etc/usam-communities/env # done
```

لازم تشوف `https://communities.usamif.com` في الاتنين. مفاتيح الدخول بالـ Passkey بتشتغل بس لو `APP_ORIGIN` هو دومين https الحقيقي.

## 5. النشر (على سيرفر Hub، كل كتلة لوحدها)

**أ. فحص ونسخة احتياطية.** بتحفظ كمان رقم الإصدار الحالي في `~/communities-rollback.txt`:

```bash
if [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 96bf24c52e1ea5691e990beef8bad281ccbec832 ] && sudo grep -q "^MFA_ENCRYPTION_KEY=." /etc/usam-communities/env && sudo grep -q "^REQUIRE_ADMIN_MFA=true" /etc/usam-communities/env && ! sudo grep -q "^PAYMENTS_ENABLED=true" /etc/usam-communities/env && [ "$(df -m --output=avail /var/backups | tail -1 | tr -d ' ')" -gt 2000 ] && [ "$(free -m | awk '/^Mem:/{print $7}')" -gt 1500 ]; then STAMP=$(date +%Y%m%d-%H%M%S); B=/var/backups/communities-pre-stack-$STAMP; sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD | tee ~/communities-rollback.txt; if sudo mkdir -p $B && sudo chmod 700 $B && sudo -u postgres pg_dump -Fc usam_communities | sudo tee $B/db.dump > /dev/null && sudo tar -cpzf $B/app-release.tgz -C /opt/usam-communities app && sudo test -s $B/db.dump && sudo test -s $B/app-release.tgz; then echo "$B" | tee ~/communities-backup-dir.txt; sudo ls -l $B; echo "PART 1 PASS"; else echo "STOP: backup failed or a file is empty. Do not deploy."; fi; else echo "STOP: a check failed. Send the output."; fi
```

المفروض تشوف: `96bf24c52e1ea5691e990beef8bad281ccbec832` ثم فولدر النسخة، ملفين حجمهم أكبر من صفر، ثم `PART 1 PASS`.

**ب. النشر.** بيسحب `main`، بيعمل `npm ci` والبناء، نسخة تانية، migrations (0019 إلى 0038)، إعادة تشغيل `usam-communities`، وفحص الصحة. بيقف لو `main` مفيهوش آخر migration:

```bash
if [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 96bf24c52e1ea5691e990beef8bad281ccbec832 ] && sudo -u usam git -C /opt/usam-communities/app fetch --quiet origin main && sudo -u usam git -C /opt/usam-communities/app cat-file -e origin/main:server/migrations/0038_p1_features.js; then if sudo bash /opt/usam-communities/app/deploy/install-alongside.sh && sleep 25 && [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3101/api/v1/health)" = 200 ]; then sudo -u usam git -C /opt/usam-communities/app rev-parse --short=12 HEAD; echo "PART 2 PASS"; else echo "STOP: install or health check failed. Run UNDO now."; fi; else echo "STOP: main is not ready. Nothing changed. Send the output."; fi
```

تجاهل سطر "open 8080" وسطر "create admin" اللي السكربت بيطبعهم.

**ج. فحص الموقع الحي:**

```bash
L=$(sudo -u usam git -C /opt/usam-communities/app rev-parse --short=12 HEAD); if curl -s https://communities.usamif.com/api/v1/health | grep -q "$L" && [ "$(curl -s -o /dev/null -w '%{http_code}' https://communities.usamif.com/)" = 200 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' https://communities.usamif.com/api/v1/admin/status)" = 401 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' https://communities.usamif.com/this-page-does-not-exist)" = 404 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' https://communities.usamif.com/status)" = 200 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' -X POST https://communities.usamif.com/api/v1/payments/mpgs/notify)" != 200 ] && sudo systemctl is-active usam-communities; then echo "LIVE OK $L"; else echo "STOP: a live check failed. If visitors see an error, run UNDO."; fi
```

المفروض: `active` ثم `LIVE OK` ورقم الإصدار.

**د. فحص الضغط (compression).** على أي جهاز:

```bash
A=$(curl -s https://communities.usamif.com/ | grep -o '/assets/index-[A-Za-z0-9_-]*\.js' | head -1); curl -sI -H 'Accept-Encoding: br' "https://communities.usamif.com$A" | grep -i -E '^(content-encoding|vary)'; curl -sI -H 'Accept-Encoding: gzip' "https://communities.usamif.com$A" | grep -i '^content-encoding' # done
```

المفروض `content-encoding: br` ثم `content-encoding: gzip`.

**هـ. أول دخول بعد النشر.** ادخل بحساب الأدمن، افتح Admin ← System status: لازم تشوف الأرقام (زمن الاستجابة، الطوابير) وجدول مخالفات CSP (فاضي في الأول). افتح Admin ← Billing ← Plans وتأكد إن الباقات اللي بدون سعر مخفية عن الأعضاء.

### الرجوع للخلف (UNDO)

**شغّل ده بس لو كتلة ب أو ج قالت STOP.** بيرجّع الكود للإصدار القديم. مفيش migration بيتمسح: الجداول الجديدة بتفضل في القاعدة وملهاش تأثير على الإصدار القديم.

```bash
if [ "$(cat ~/communities-rollback.txt)" = 96bf24c52e1ea5691e990beef8bad281ccbec832 ]; then if sudo BRANCH=communities/release-96bf24c bash /opt/usam-communities/app/deploy/install-alongside.sh && sleep 25 && [ "$(sudo -u usam git -C /opt/usam-communities/app rev-parse HEAD)" = 96bf24c52e1ea5691e990beef8bad281ccbec832 ]; then echo "UNDO PASS: live is 96bf24c again"; else echo "STOP: undo did not finish. The backup folder is in ~/communities-backup-dir.txt. Do not run migrate.js down."; fi; else echo "STOP: rollback file is wrong. Send its content."; fi
```

## 6. خطوات اختيارية بعد النشر

**مفاتيح الـ Web push.** على جهازك (فولدر المشروع):

```bash
node scripts/generate-vapid-keys.mjs mailto:you@example.org # done
```

حط الأسطر التلاتة (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) في `/etc/usam-communities/env` على Hub (التلاتة مع بعض أو ولا واحد). بعدين:

```bash
sudo systemctl restart usam-communities # done
```

وفعّل `push.enabled` من Admin ← Growth ← Feature flags. جرّب من موبايل: Settings ← Notifications ← Turn on push ← Send a test.

**الدفع بالبطاقة.** كل الخطوات في `DEPLOY.md` قسم "Bank of Alexandria card payments (MPGS)". ما تفتحش `PAYMENTS_ENABLED=true` على الحي قبل ما التجربة على بيئة اختبار البنك تنجح. حاجات لسه مش متأكدين منها قدام بوابة البنك الحقيقية: اسم الـ header اللي البنك بيبعت بيه السر، وهل `form-action` محتاج اسم دومين البنك.

**nginx (اختياري، بيحسّن السرعة).** أضف `application/manifest+json` في `gzip_types` ثم اعمل reload. ده خطوة سيرفر ليك، التطبيق نفسه بيضغط الملفات.

**رجّع التحقق من السرعة (Lighthouse).** بعد النشر شغّل Lighthouse على `/`, `/pricing`, `/communities`, `/login` وقارن بالقيم القديمة (الصفحة الرئيسية 93، الصفحات الداخلية 73 إلى 81 قبل الضغط).

## 7. المتغيرات الجديدة (كلها اختيارية، الافتراضي آمن)

| الاسم | الافتراضي | معناه |
|---|---|---|
| `PAYMENTS_ENABLED` | `false` | تشغيل الدفع بالبطاقة |
| `MPGS_MERCHANT_ID`, `MPGS_API_PASSWORD`, `MPGS_GATEWAY_URL`, `MPGS_WEBHOOK_SECRET` | بدون | بيانات البنك (سرّية، في ملف البيئة فقط) |
| `MPGS_API_VERSION`, `MPGS_CURRENCY` | `100`, `EGP` | نسخة الـ API والعملة |
| `MPGS_RECONCILE_AFTER_MIN`, `MPGS_TIMEOUT_MS` | افتراضي في الكود | مهلة المطابقة ومهلة الطلب |
| `BROADCAST_EMAIL_ENABLED` | `false` | إرسال الإيميل الجماعي والملخص |
| `BROADCAST_MAX_PER_DAY`, `BROADCAST_BATCH_DELAY_MS` | `2000` | حد الإرسال اليومي والتأخير بين الدفعات |
| `BACKUP_DIR`, `BACKUP_KEEP_DAYS` | `/var/backups/usam-communities` | مكان النسخ الاحتياطي من لوحة الأدمن، وعدد الأيام |
| `SEED_PLAN_PRICES` | بدون | لا تضبطه `true` على الحي أبدًا |
| `ONBOARDING_REDIRECT` | `true` | يوجّه العضو الجديد لصفحة الترحيب |
| `DM_NEW_CONVERSATIONS_PER_DAY`, `DM_IMAGE_MAX_BYTES`, `DM_DECLINE_COOLDOWN_HOURS` | حدود في الكود | حدود الرسائل الخاصة |
| `RATE_LIMIT_SIGNUP_PER_IP_HOUR` | `10` | حد التسجيل لكل IP |
| `RATE_LIMIT_POLL_VOTE_PER_10MIN` | `30` | حد التصويت |
| `HOST` | `127.0.0.1` | عنوان الاستماع (لا تغيّره، nginx بيكلمه على 127.0.0.1) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | بدون | الإشعارات على الموبايل |
| `REFERRAL_DAILY_CAP` | `20` | حد الدعوات اليومي |
| `RATE_LIMIT_CSP_REPORT_PER_10MIN` وباقي `RATE_LIMIT_*` الجديدة | حدود في الكود | حماية من الإساءة |

لا تضع أي قيمة سرّية في الشات أو في git.

## 8. الفلاجات (من لوحة الأدمن، من غير نشر)

| الفلاج | الافتراضي |
|---|---|
| `referrals.enabled` | شغال |
| `push.enabled` | مقفول |
| `communities.member_create` | مقفول |
| `linkpreview.enabled` | مقفول |
| `plans.trial` | مقفول |
| `digest.weekly` | مقفول |
| `entitlementsMode` (إعداد الموقع: `off`, `shadow`, `enforce`) | `shadow` (بيعدّ ومبيمنعش). لا تحوّله لـ `enforce` غير بعد ما تقرر |

## 9. أهم اللي اتبنى (مختصر)

لوحة أدمن كاملة (مستخدمين، مجتمعات، فوترة، عمليات، إعدادات، فلاجات، رسائل جماعية، شرائح محفوظة)، الدفع بالبطاقة عبر MPGS (مقفول)، تصميم موحّد وتنقّل جديد، الصفحة الرئيسية بثلاث درجات حركة، تسريع التحميل (الملف الأول أقل من 60 كيلوبايت مضغوط)، صفحات ترحيب وإعدادات وحالة الموقع، رسائل مباشرة، ردود متداخلة وتفاعلات، Passkeys ودعوات وإشعارات موبايل، وسوم وبحث ذكي ومعاينة روابط وقائمة بداية، وتقوية الأمان (تقارير CSP، رقم طلب في السجلات، مقاييس، ودليل الحوادث ودليل تدوير المفاتيح في `docs/INCIDENT_RESPONSE.md` و`docs/KEY_ROTATION.md`).

## 10. اللي لسه مش مكتمل (بصراحة)

- لم يتم اختبار الدفع على بوابة البنك الحقيقية. الاختبار الحالي على نموذج محلي.
- صفحة `/opportunities/:id` وسوق الوظائف لسه ما اتبنوش.
- القياس النهائي للسرعة (Lighthouse) على آخر نسخة لم يتم بسبب حِمل الجهاز. شغّله بعد النشر.
- الإيميل: لا يوجد مزوّد محدد، فكل الإرسال مقفول.
- محرّر النصوص المنسّق مبني بمحرّر خفيف داخلي، مش Tiptap. لو عايز Tiptap لازم تثبيت حزم.
- فحوصات الـ e2e بتفشل أحيانًا بسبب حِمل الجهاز. لو فشل فحص واحد، شغّله تاني قبل ما تعتبره مشكلة.
