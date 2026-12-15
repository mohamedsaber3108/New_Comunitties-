// Event reminder emails. Once an hour (registerScheduled in index.js) this
// finds published events that start within the next `hoursBefore` hours and
// emails each registered member once. "Once" is checked in the outbox: every
// reminder email carries a reminderKey (event + member), and a key already
// queued or sent is skipped, so no new table or column is needed.
// Off unless EVENT_REMINDERS_ENABLED=true. Only active members with a
// verified email get one.

export function reminderKey(eventId, userId) {
  return `ev:${eventId}:${userId}`;
}

export async function runEventReminders({ Event, Registration, User, OutboxMessage, Op, enqueueEmail, config, now = new Date() }) {
  const opts = config.eventReminders || {};
  if (!opts.enabled) return { skipped: "disabled" };
  const until = new Date(now.getTime() + (opts.hoursBefore || 24) * 3600_000);
  const events = await Event.findAll({
    where: { status: "published", startsAt: { [Op.gt]: now, [Op.lte]: until } },
    attributes: ["id", "title", "startsAt", "venue", "timezone"],
  });
  let queued = 0;
  for (const e of events) {
    const regs = await Registration.findAll({ where: { EventId: e.id, status: "registered" }, attributes: ["UserId"] });
    if (!regs.length) continue;
    const users = await User.findAll({
      where: { id: { [Op.in]: regs.map((r) => r.UserId) }, status: "active", emailVerified: true },
      attributes: ["id", "email", "name"],
    });
    for (const u of users) {
      const key = reminderKey(e.id, u.id);
      const seen = await OutboxMessage.count({
        where: { kind: "email", payload: { [Op.like]: `%"reminderKey":"${key}"%` } },
      });
      if (seen) continue;
      await enqueueEmail(u.email, "eventReminder", {
        name: u.name,
        eventTitle: e.title,
        startsAt: e.startsAt,
        eventId: e.id,
        venue: e.venue || "",
        reminderKey: key,
      });
      queued++;
    }
  }
  return { events: events.length, queued };
}
