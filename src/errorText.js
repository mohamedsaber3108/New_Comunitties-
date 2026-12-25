// Plain words for the server's error codes, in Arabic and English.
// Many screens pass e.message (a code such as "email_verification_required")
// straight to setToast; AppState runs it through errorText first, so people
// read a sentence, never a code. Codes not listed fall back to a family
// message (invalid_*, *_not_found, ...) and then to a general one.
// Free text (a sentence the caller wrote) is returned unchanged.

const M = {
  email_verification_required: [
    "وثّق بريدك الإلكتروني أولًا. افتح الرابط الذي أرسلناه إليك، أو أعد إرساله من الإعدادات.",
    "Verify your email first. Open the link we sent you, or resend it from Settings.",
  ],
  sign_in_required: ["سجّل الدخول أولًا.", "Sign in first."],
  origin_rejected: [
    "تعذّر التحقق من مصدر الطلب. افتح الموقع من العنوان الرسمي وأعد المحاولة.",
    "We could not verify where this request came from. Open the site from its official address and try again.",
  ],
  too_many_requests: [
    "طلبات كثيرة في وقت قصير. انتظر قليلًا ثم حاول مرة أخرى.",
    "Too many requests in a short time. Wait a little, then try again.",
  ],
  session_ended: ["انتهت جلستك. سجّل الدخول مرة أخرى.", "Your session ended. Sign in again."],
  impersonation_read_only: [
    "أنت تشاهد الموقع بصفة عضو في وضع القراءة فقط، فلا يمكن حفظ أي تغيير. اضغط «خروج» في الشريط الأحمر.",
    "You are viewing the site as a member in read-only mode, so nothing can be saved. Press Exit in the red bar.",
  ],
  reauthentication_required: ["أكّد كلمة المرور للمتابعة.", "Confirm your password to continue."],
  forbidden: ["ليس لديك صلاحية لهذا الإجراء.", "You do not have access to this action."],
  not_found: ["لم نجد ما تبحث عنه. ربما حُذف.", "We could not find it. It may have been removed."],
  join_community_first: ["انضم إلى المجتمع أولًا، ثم حاول مرة أخرى.", "Join the community first, then try again."],
  shared_community_required: ["يمكنك مراسلة من يشاركك مجتمعًا فقط.", "You can only message people who share a community with you."],
  messaging_unavailable: ["الرسائل غير متاحة الآن.", "Messages are not available right now."],
  feature_disabled: ["هذه الميزة غير مفعّلة الآن.", "This feature is turned off right now."],
  invalid_credentials: ["البريد أو كلمة المرور غير صحيحين.", "The email or password is not right."],
  invalid_current_password: ["كلمة المرور الحالية غير صحيحة.", "Your current password is not right."],
  weak_password: ["كلمة المرور ضعيفة. استخدم 10 أحرف على الأقل.", "That password is too weak. Use at least 10 characters."],
  password_unchanged: ["كلمة المرور الجديدة هي نفس القديمة.", "The new password is the same as the old one."],
  invalid_or_expired_token: ["الرابط غير صالح أو انتهى. اطلب رابطًا جديدًا.", "This link is not valid or has expired. Ask for a new one."],
  account_locked: ["الحساب مقفل مؤقتًا بعد محاولات كثيرة. حاول لاحقًا.", "The account is locked for a while after many tries. Try later."],
  account_suspended: ["هذا الحساب موقوف. راسل الدعم.", "This account is suspended. Contact support."],
  account_deleted: ["هذا الحساب محذوف.", "This account was deleted."],
  invalid_mfa_code: ["رمز التحقق غير صحيح. جرّب الرمز الجديد.", "The verification code is not right. Try the newest code."],
  mfa_code_required: ["أدخل رمز التحقق بخطوتين.", "Enter your two-step code."],
  mfa_setup_required: ["فعّل التحقق بخطوتين أولًا من الإعدادات.", "Turn on two-step sign-in in Settings first."],
  mfa_required: ["هذا الإجراء يحتاج التحقق بخطوتين.", "This action needs two-step sign-in."],
  mfa_required_for_role: ["هذا الدور يحتاج التحقق بخطوتين.", "This role needs two-step sign-in."],
  mfa_already_enabled: ["التحقق بخطوتين مفعّل بالفعل.", "Two-step sign-in is already on."],
  mfa_not_enabled: ["التحقق بخطوتين غير مفعّل.", "Two-step sign-in is not on."],
  mfa_unavailable: ["التحقق بخطوتين غير متاح الآن.", "Two-step sign-in is not available right now."],
  invalid_email: ["اكتب بريدًا إلكترونيًا صحيحًا.", "Enter a valid email."],
  invalid_signup: ["راجع بيانات التسجيل وحاول مرة أخرى.", "Check your sign-up details and try again."],
  google_signin_unavailable: ["الدخول بجوجل غير متاح الآن.", "Google sign-in is not available right now."],
  message_too_short: ["الرسالة قصيرة جدًا.", "The message is too short."],
  invalid_post: ["اكتب نص المنشور أولًا.", "Write the post text first."],
  invalid_comment: ["اكتب نص التعليق أولًا.", "Write the comment text first."],
  invalid_message: ["اكتب الرسالة أولًا.", "Write the message first."],
  reason_required: ["اكتب السبب أولًا.", "Write the reason first."],
  note_required: ["اكتب ملاحظة أولًا.", "Write a note first."],
  file_too_large: ["الملف كبير جدًا.", "The file is too large."],
  payload_too_large: ["البيانات المرسلة كبيرة جدًا.", "What you sent is too large."],
  empty_file: ["الملف فارغ.", "The file is empty."],
  unsupported_file_type: ["نوع الملف غير مدعوم.", "That file type is not supported."],
  unsupported_image: ["هذه الصورة غير مدعومة. استخدم JPG أو PNG أو WebP.", "This image is not supported. Use JPG, PNG or WebP."],
  image_dimensions_unsupported: ["مقاس الصورة غير مدعوم.", "That image size is not supported."],
  invalid_poll: ["اكتب سؤال الاستطلاع (حتى 200 حرف).", "Write the poll question (up to 200 characters)."],
  invalid_poll_options: ["أضف من خيارين إلى 6 خيارات مختلفة، كل خيار حتى 100 حرف.", "Add 2 to 6 different options, each up to 100 characters."],
  invalid_poll_close: ["موعد الإغلاق يجب أن يكون في المستقبل وخلال سنة.", "The closing time must be in the future and within a year."],
  invalid_option: ["اختر أحد خيارات الاستطلاع.", "Choose one of the poll options."],
  already_voted: ["صوّتَّ في هذا الاستطلاع من قبل. التصويت نهائي.", "You already voted in this poll. A vote is final."],
  poll_closed: ["أُغلق هذا الاستطلاع.", "This poll is closed."],
  too_many_images: ["عدد الصور أكثر من المسموح.", "Too many images."],
  upload_limit_reached: ["وصلت إلى حد الرفع. حاول لاحقًا.", "You reached the upload limit. Try later."],
  room_full: ["الغرفة ممتلئة.", "The room is full."],
  room_unavailable: ["الغرفة غير متاحة.", "The room is not available."],
  event_cancelled: ["أُلغيت هذه الفعالية.", "This event was cancelled."],
  event_unavailable: ["الفعالية غير متاحة.", "The event is not available."],
  registration_unavailable: ["التسجيل غير متاح الآن.", "Registration is not open right now."],
  challenge_closed: ["أُغلق هذا التحدي.", "This challenge is closed."],
  perk_unavailable: ["هذه الميزة غير متاحة الآن.", "This perk is not available right now."],
  perk_application_exists: ["أرسلت طلبًا لهذه الميزة من قبل.", "You already applied for this perk."],
  application_exists: ["أرسلت طلبًا من قبل.", "You already sent a request."],
  request_exists: ["أرسلت طلبًا من قبل.", "You already sent a request."],
  request_already_pending: ["طلبك قيد المراجعة بالفعل.", "Your request is already being reviewed."],
  request_not_pending: ["هذا الطلب لم يعد قيد المراجعة.", "This request is no longer waiting."],
  request_expired: ["انتهت مهلة هذا الطلب.", "This request has expired."],
  request_stale: ["تغيّر هذا الطلب. حدّث الصفحة.", "This request changed. Refresh the page."],
  stale_version: ["عدّل شخص آخر هذا العنصر. حدّث الصفحة.", "Someone else changed this. Refresh the page."],
  saved_search_limit: ["وصلت إلى حد البحوث المحفوظة.", "You reached the saved search limit."],
  limit_reached: ["وصلت إلى حد هذا الشهر في خطتك. التعليق والرد متاحان دائمًا.", "You reached this month's limit in your plan. Comments and replies are always open."],
  upgrade_required: ["هذه الميزة متاحة في Pro.", "This is available in Pro."],
  annual_required: ["المزايا متاحة مع الاشتراك السنوي.", "Perks come with the annual plan."],
  paid_membership_required: ["هذه الميزة لأصحاب الاشتراك المدفوع.", "This needs a paid membership."],
  no_active_subscription: ["لا يوجد اشتراك فعّال.", "There is no active subscription."],
  organization_not_approved: ["المؤسسة لم تُعتمد بعد.", "The organization is not approved yet."],
  coupon_invalid: ["كود الخصم غير صحيح.", "That promo code is not valid."],
  coupon_expired: ["انتهت صلاحية كود الخصم.", "That promo code has expired."],
  coupon_not_started: ["كود الخصم لم يبدأ بعد.", "That promo code has not started yet."],
  coupon_exhausted: ["نفد كود الخصم.", "That promo code is used up."],
  coupon_already_used: ["استخدمت كود الخصم من قبل.", "You already used that promo code."],
  coupon_not_applicable: ["كود الخصم لا ينطبق على هذه الخطة.", "That promo code does not apply to this plan."],
  payments_not_enabled: ["الدفع غير مفعّل بعد.", "Payments are not turned on yet."],
  legacy_provider_attempt: ["هذه عملية دفع قديمة عبر مزوّد سابق ولا يمكن مطابقتها من هنا.", "This is an old payment from a previous provider and cannot be reconciled here."],
  gateway_unreachable: ["تعذّر الوصول إلى بوابة الدفع. حاول لاحقًا.", "Could not reach the payment gateway. Try again later."],
  currency_mismatch: ["عملة الدفع لا تطابق الطلب.", "The payment currency does not match the order."],
  order_id_mismatch: ["رقم الطلب لدى البوابة لا يطابق طلبنا.", "The gateway order id does not match our request."],
  payment_initialization_failed: ["تعذّر بدء الدفع. لم يُخصم شيء.", "Could not start the payment. Nothing was charged."],
  checkout_init_failed: ["تعذّر بدء الدفع. لم يُخصم شيء.", "Could not start the payment. Nothing was charged."],
  trial_used: ["استخدمت التجربة المجانية من قبل.", "You have already used your free trial."],
  already_subscribed: ["لديك عضوية مدفوعة فعّالة بالفعل.", "You already have an active paid plan."],
  price_not_set: ["هذه الخطة غير متاحة للشراء بعد.", "This plan is not available yet."],
  database_unavailable: ["الخدمة غير متاحة لحظيًا. حاول بعد قليل.", "The service is briefly unavailable. Try again soon."],
  request_failed: ["تعذّر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.", "Could not connect. Check your connection and try again."],
  "Failed to fetch": ["تعذّر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.", "Could not connect. Check your connection and try again."],
};

const FAMILIES = [
  [/^invalid_/, ["راجع البيانات وحاول مرة أخرى.", "Check the details and try again."]],
  [/_not_found$/, M.not_found],
  [/^coupon_/, ["لا يمكن استخدام كود الخصم هذا.", "That promo code cannot be used."]],
  [/^payment_|_payment_|^provider_/, ["تعذّر إتمام الدفع. لم يُخصم شيء.", "The payment could not be completed. Nothing was charged."]],
  [/^mfa_/, ["مشكلة في التحقق بخطوتين. حاول مرة أخرى.", "There is a problem with two-step sign-in. Try again."]],
];
const GENERAL = ["حدث خطأ. حاول مرة أخرى.", "Something went wrong. Try again."];

// A server code looks like snake_case words, nothing else.
const isCode = (v) => typeof v === "string" && /^[a-z][a-z0-9]*(_[a-z0-9]+)+$|^[a-z]+$/.test(v);

export function errorText(v, lang) {
  const i = lang === "ar" ? 0 : 1;
  if (typeof v !== "string") return v;
  if (Object.hasOwn(M, v)) return M[v][i];
  if (!isCode(v)) return v;
  for (const [re, text] of FAMILIES) if (re.test(v)) return text[i];
  return GENERAL[i];
}

export function isErrorCode(v) {
  return typeof v === "string" && (Object.hasOwn(M, v) || isCode(v));
}
