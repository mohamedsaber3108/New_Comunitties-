// 0029_messaging
// Live DMs, message requests and DM images (spec section 10, features 22-24).
// Additive and idempotent: columns are added only when missing, tables only
// when missing, nothing is dropped or rewritten. Existing conversations keep
// working: they get status "accepted" (they are already in both inboxes).
import { MessageImage, MessageReport } from "../db.js";

export const name = "0029_messaging";

async function addIfMissing(qi, Sequelize, t, table, cols) {
  const have = await qi.describeTable(table);
  for (const [col, def] of Object.entries(cols))
    if (!have[col]) await qi.addColumn(table, col, def(Sequelize), { transaction: t });
}

export async function up(qi, Sequelize, t) {
  await addIfMissing(qi, Sequelize, t, "Users", {
    dmPolicy: (S) => ({ type: S.STRING(24), allowNull: false, defaultValue: "followed-or-requests" }),
    readReceiptsEnabled: (S) => ({ type: S.BOOLEAN, allowNull: false, defaultValue: true }),
  });
  await addIfMissing(qi, Sequelize, t, "Conversations", {
    status: (S) => ({ type: S.STRING(12), allowNull: false, defaultValue: "accepted" }),
    initiatorId: (S) => ({ type: S.UUID, allowNull: true }),
    requestedAt: (S) => ({ type: S.DATE, allowNull: true }),
    declinedAt: (S) => ({ type: S.DATE, allowNull: true }),
  });
  await addIfMissing(qi, Sequelize, t, "Messages", {
    clientId: (S) => ({ type: S.STRING(64), allowNull: true }),
    flaggedRuleId: (S) => ({ type: S.UUID, allowNull: true }),
  });
  await MessageImage.sync();
  await MessageReport.sync();
  const idx = await qi.showIndex("Messages");
  if (!idx.some((i) => i.name === "messages_sender_client_id"))
    await qi.addIndex("Messages", ["SenderId", "clientId"], { unique: true, name: "messages_sender_client_id", transaction: t });
}

// Down is left additive-safe: it only removes what this migration created.
export async function down(qi) {
  await qi.dropTable("MessageReports");
  await qi.dropTable("MessageImages");
}
