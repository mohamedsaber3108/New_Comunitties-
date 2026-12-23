// Removes e-mail addresses and secrets from a log line before it is kept in
// memory or shown in the admin log viewer. Pure function, no imports.
const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// scheme://user:password@host -> scheme://[redacted]@host
const URL_CREDS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
// key=value, key: value and "key":"value" for names that carry secrets.
const KEYED = /(["']?)\b([A-Za-z0-9_-]*(?:token|secret|password|passwd|pwd|authorization|cookie|apikey|api_key|api-key|signature|otp)[A-Za-z0-9_-]*)\1(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi;
// Long opaque strings: hex (32+) and base64/url-safe (28+ with a digit and a letter).
const HEX = /\b[0-9a-fA-F]{32,}\b/g;
// A UUID (request and record ids) is kept: it is not a secret and helps support.
const OPAQUE = /(?<![A-Za-z0-9_-])(?![0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![A-Za-z0-9_-]))(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{28,}(?![A-Za-z0-9_-])/g;

export function redact(input) {
  let s = String(input ?? "");
  s = s.replace(URL_CREDS, "$1[redacted]@");
  s = s.replace(BEARER, "$1 [token]");
  s = s.replace(JWT, "[token]");
  s = s.replace(KEYED, (_m, q, key, sep) => `${q}${key}${q}${sep}[redacted]`);
  s = s.replace(EMAIL, "[email]");
  s = s.replace(HEX, "[token]");
  s = s.replace(OPAQUE, "[token]");
  return s;
}

export default { redact };
