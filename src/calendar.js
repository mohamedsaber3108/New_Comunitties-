// "Add to calendar" for an event: an iCalendar (.ics) file, made in the
// browser (no server call), and a Google Calendar link. Times are written in
// UTC, so every calendar app shows them in the reader's own time zone.
// An event with no end time gets one hour.

const HOUR_MS = 60 * 60 * 1000;

// 20261215T180000Z
function icsTime(d) {
  return new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

// RFC 5545 text: escape backslash, semicolon, comma and new lines.
function icsText(s) {
  return String(s || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

// Lines longer than 75 octets are folded (a CRLF and one space). Splitting
// by characters keeps Arabic letters whole.
function fold(line) {
  const out = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (bytes + n > 75) {
      out.push(cur);
      cur = " ";
      bytes = 1;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n");
}

function endOf(e) {
  const start = new Date(e.startsAt).getTime();
  const end = e.endsAt ? new Date(e.endsAt).getTime() : NaN;
  return Number.isFinite(end) && end > start ? end : start + HOUR_MS;
}

// e: { id, title, description, startsAt, endsAt?, venue? }; url: the event page.
export function eventIcs(e, url, now = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//USAM Communities//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:event-${icsText(e.id)}@communities.usamif.com`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(e.startsAt)}`,
    `DTEND:${icsTime(endOf(e))}`,
    `SUMMARY:${icsText(e.title)}`,
    `DESCRIPTION:${icsText([e.description, url].filter(Boolean).join("\n\n"))}`,
    ...(e.venue ? [`LOCATION:${icsText(e.venue)}`] : []),
    ...(url ? [`URL:${icsText(url)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function googleCalendarUrl(e, url) {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title || "",
    dates: `${icsTime(e.startsAt)}/${icsTime(endOf(e))}`,
    details: [e.description, url].filter(Boolean).join("\n\n"),
  });
  if (e.venue) q.set("location", e.venue);
  return `https://calendar.google.com/calendar/render?${q}`;
}

// Starts the .ics download in the browser.
export function downloadIcs(e, url) {
  const blob = new Blob([eventIcs(e, url)], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${String(e.title || "event").replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60) || "event"}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
