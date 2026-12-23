// Removes e-mail addresses and secrets from a log line before it is kept in
// memory or shown in the admin log viewer. Pure function, no imports.
// Every quantifier is bounded so hostile text (long runs of word characters or
// hyphens) cannot make the matching quadratic. Callers that keep text also cap
// its length first (server/logger.js).
const EMAIL = /[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g;
// scheme://user:password@host -> scheme://[redacted]@host
const URL_CREDS = /\b([a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/@:]{1,128}:[^\s/@]{1,256}@/gi;
const BEARER = /\b(Bearer|Basic)(\s{1,8})([A-Za-z0-9._~+/=-]{8,512})/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,2048}\.[A-Za-z0-9_-]{5,2048}\.[A-Za-z0-9_-]{0,2048}/g;
// key=value, key: value and "key":"value" for names that carry secrets.
const KEYED = /(["']?)\b([A-Za-z0-9_-]{0,40}(?:token|secret|password|passwd|pwd|authorization|cookie|apikey|api_key|api-key|signature|otp)[A-Za-z0-9_-]{0,40})\1([ \t]{0,3}[:=][ \t]{0,3})("[^"]{0,500}"|'[^']{0,500}'|[^\s,;&}]{1,500})/gi;
// Short names are matched as a whole word (optionally with a _ or - prefix or
// suffix), so counters like "sessions": 4 or "statusCode": 500 are kept.
const KEYED_WORD = /(["']?)\b((?:[A-Za-z0-9]{1,20}[_-])?(?:(?:auth|access|sms|login|reset|verify|verification|invite)?code|key|session(?:id)?|sid|csrf|refresh|credentials?)(?:[_-][A-Za-z0-9]{1,20})?)\1([ \t]{0,3}[:=][ \t]{0,3})("[^"]{0,500}"|'[^']{0,500}'|[^\s,;&}]{1,500})/gi;
// "your code is 123456", "OTP: 123456": a 6-digit number near a code word.
const OTP_TEXT = /\b((?:code|otp|passcode|pin|verification)\b[^\d\n]{0,24})\b\d{6}\b/gi;
// Long opaque strings: hex (32+) and base64/url-safe (28+ with a digit and a letter).
const HEX = /\b[0-9a-fA-F]{32,}\b/g;
// A UUID (request and record ids) is kept: it is not a secret and helps support.
const OPAQUE = /(?<![A-Za-z0-9_-])(?![0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![A-Za-z0-9_-]))(?=[A-Za-z0-9_-]{0,512}\d)(?=[A-Za-z0-9_-]{0,512}[A-Za-z])[A-Za-z0-9_-]{28,}(?![A-Za-z0-9_-])/g;

// "Basic <word>" in plain prose ("Basic information") stays. A Basic credential is
// base64 of user:password, so it has a digit, + / =, or a capital after the first letter.
const looksLikeCredential = (t) => /[0-9+/=]/.test(t) || /[A-Z]/.test(t.slice(1));

export function redact(input) {
  let s = String(input ?? "");
  s = s.replace(URL_CREDS, "$1[redacted]@");
  s = s.replace(BEARER, (m, scheme, _sp, tok) => (/^basic$/i.test(scheme) && !looksLikeCredential(tok) ? m : `${scheme} [token]`));
  s = s.replace(JWT, "[token]");
  s = s.replace(KEYED, (_m, q, key, sep) => `${q}${key}${q}${sep}[redacted]`);
  s = s.replace(KEYED_WORD, (_m, q, key, sep) => `${q}${key}${q}${sep}[redacted]`);
  s = s.replace(OTP_TEXT, "$1[redacted]");
  s = s.replace(EMAIL, "[email]");
  s = s.replace(HEX, "[token]");
  s = s.replace(OPAQUE, "[token]");
  return s;
}

export default { redact };
