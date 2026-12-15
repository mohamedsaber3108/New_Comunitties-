// Event reminders: one email per registered, active, verified member, for
// published events starting within the window; never twice; off by default.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.NODE_ENV = "test";
process.env.DB_DIALECT = process.env.TEST_DB_DIALECT || "sqlite";
const { prepareTestDatabase } = await import("./test-support.js");
const dropTestDb = await prepareTestDatabase();
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usam-reminders-"));
process.env.SQLITE_PATH = path.join(temp, "db.sqlite");

const { initDb, sequelize, User, Event, Registration, OutboxMessage } = await import("./db.js");
const { Op } = await import("sequelize");
const { enqueueEmail } = await import("./jobs.js");
const { runEventReminders, reminderKey } = await import("./event-reminders.js");
const { templates } = await import("./email.js");

const HOUR = 3600_000;
const on = { eventReminders: { enabled: true, hoursBefore: 24 } };
const deps = (config, now) => ({ Event, Registration, User, OutboxMessage, Op, enqueueEmail, config, now });
const id = {};

before(async () => {
  await initDb({ bootstrap: true, seed: false });
  const mk = (n, extra = {}) =>
    User.create({ name: n, email: `${n}@example.test`, username: n, passwordHash: "x", emailVerified: true, ...extra });
  id.a = (await mk("ana")).id;
  id.b = (await mk("badr", { emailVerified: false })).id;
  id.c = (await mk("cara", { status: "suspended" })).id;
  id.d = (await mk("dina")).id;
  const now = Date.now();
  const ev = (title, h, status = "published") =>
    Event.create({ title, startsAt: new Date(now + h * HOUR), capacity: 10, status });
  id.soon = (await ev("Soon", 10)).id;
  id.later = (await ev("Later", 48)).id;
  id.draft = (await ev("Draft", 5, "draft")).id;
  for (const u of [id.a, id.b, id.c]) await Registration.create({ EventId: id.soon, UserId: u, status: "registered" });
  await Registration.create({ EventId: id.soon, UserId: id.d, status: "waitlisted" });
  await Registration.create({ EventId: id.later, UserId: id.a, status: "registered" });
  await Registration.create({ EventId: id.draft, UserId: id.a, status: "registered" });
});
after(async () => {
  await sequelize.close();
  await dropTestDb();
});

test("off by default: nothing is queued", async () => {
  assert.deepEqual(await runEventReminders(deps({}, new Date())), { skipped: "disabled" });
  assert.equal(await OutboxMessage.count(), 0);
});

test("one email for each registered, active, verified member of a soon published event, never twice", async () => {
  const r1 = await runEventReminders(deps(on, new Date()));
  assert.deepEqual(r1, { events: 1, queued: 1 });
  const rows = await OutboxMessage.findAll();
  assert.equal(rows.length, 1);
  const p = JSON.parse(rows[0].payload);
  assert.equal(p.to, "ana@example.test");
  assert.equal(p.template, "eventReminder");
  assert.equal(p.args.reminderKey, reminderKey(id.soon, id.a));
  const r2 = await runEventReminders(deps(on, new Date()));
  assert.deepEqual(r2, { events: 1, queued: 0 });
  assert.equal(await OutboxMessage.count(), 1);
});

test("the template names the event and links to it", () => {
  const m = templates.eventReminder({ name: "Ana", eventTitle: "Founders <meetup>", startsAt: new Date(), eventId: "e1", venue: "Hub" });
  assert.match(m.subject, /^Reminder: Founders <meetup>/);
  assert.ok(m.html.includes("Founders &lt;meetup&gt;"));
  assert.ok(m.html.includes("/events/e1"));
  assert.ok(m.html.includes("Hub"));
});
