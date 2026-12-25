// Dates in the language of the site, not of the device. L is the picker from
// useText(): L(arabic, english).
const make = (d, L, options) => {
  const date = new Date(d);
  return d && !Number.isNaN(date.getTime()) ? new Intl.DateTimeFormat(L("ar-EG", "en-GB"), options).format(date) : "";
};
export const day = (d, L) => make(d, L, { dateStyle: "medium" });
export const dateTime = (d, L) => make(d, L, { dateStyle: "medium", timeStyle: "short" });
export const clock = (d, L) => make(d, L, { timeStyle: "short" });

const CAIRO = "Africa/Cairo";
const wall = (d, timeZone) => new Date(d).toLocaleString("en-GB", { timeZone });
// "" when the member's device already shows Cairo time at that moment.
export function memberTime(d, L, timeZone) {
  if (!d || Number.isNaN(new Date(d).getTime()) || wall(d, timeZone) === wall(d, CAIRO)) return "";
  const at = make(d, L, { dateStyle: "medium", timeStyle: "short", timeZone });
  return L(`${at} بتوقيتك`, `${at} your time`);
}
export const cairoDay = (d, L, options = { dateStyle: "medium" }) => make(d, L, { ...options, timeZone: CAIRO });
export const cairoClock = (d, L) => {
  const at = make(d, L, { timeStyle: "short", timeZone: CAIRO });
  return at && L(`${at} بتوقيت القاهرة`, `${at} Cairo time`);
};
// An event time: Cairo first, then the member's own time when it differs.
export function eventTime(d, L, timeZone) {
  const mine = memberTime(d, L, timeZone);
  return `${cairoDay(d, L)}${L("،", ",")} ${cairoClock(d, L)}${mine ? ` (${mine})` : ""}`;
}
