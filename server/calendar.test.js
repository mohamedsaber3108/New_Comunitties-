// src/calendar.js: the event .ics file and the Google Calendar link.
// Lives with the server tests so `npm test` runs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eventIcs, googleCalendarUrl } from "../src/calendar.js";

const ev = {
  id: "e1",
  title: "لقاء المؤسسين, Cairo; Q&A",
  description: "Line one\nLine two",
  startsAt: "2026-12-20T16:00:00.000Z",
  venue: "USAM Hub",
};

test("ics: valid calendar, UTC times, escaped text, CRLF lines, 1 h default end", () => {
  const s = eventIcs(ev, "https://communities.usamif.com/events/e1", new Date("2026-12-15T00:00:00Z"));
  assert.match(s, /^BEGIN:VCALENDAR\r\n/);
  assert.match(s, /\r\nEND:VCALENDAR\r\n$/);
  assert.match(s, /\r\nDTSTART:20261220T160000Z\r\n/);
  assert.match(s, /\r\nDTEND:20261220T170000Z\r\n/);
  assert.match(s, /\r\nDTSTAMP:20261215T000000Z\r\n/);
  assert.ok(s.includes("SUMMARY:لقاء المؤسسين\\, Cairo\\; Q&A"));
  assert.ok(s.includes("Line one\\nLine two"));
  assert.ok(s.includes("LOCATION:USAM Hub"));
  assert.ok(!/[^\r]\n/.test(s), "every line ends in CRLF");
  for (const line of s.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});

test("ics: a real end time is kept; an end before the start falls back to 1 h", () => {
  assert.match(eventIcs({ ...ev, endsAt: "2026-12-20T18:30:00Z" }, ""), /DTEND:20261220T183000Z/);
  assert.match(eventIcs({ ...ev, endsAt: "2026-12-20T15:00:00Z" }, ""), /DTEND:20261220T170000Z/);
});

test("google link: template with dates, title and location", () => {
  const u = new URL(googleCalendarUrl(ev, "https://x/e1"));
  assert.equal(u.hostname, "calendar.google.com");
  assert.equal(u.searchParams.get("action"), "TEMPLATE");
  assert.equal(u.searchParams.get("dates"), "20261220T160000Z/20261220T170000Z");
  assert.equal(u.searchParams.get("text"), ev.title);
  assert.equal(u.searchParams.get("location"), "USAM Hub");
});
