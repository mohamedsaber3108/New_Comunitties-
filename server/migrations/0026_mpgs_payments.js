// 0026_mpgs_payments
// Card payments move from the previous provider to MPGS (Bank of Alexandria):
//   - PaymentAttempts.providerSessionId (last Hosted Checkout session id)
//   - PaymentRefunds table: one row per gateway refund (own transaction id)
// Additive only. Old rows of the previous provider are left untouched and keep
// displaying. No-op on a fresh database that the 0001 baseline already created
// from the current models.
import { PaymentRefund } from "../db.js";

export const name = "0026_mpgs_payments";

async function addIfMissing(qi, table, col, def, t) {
  const desc = await qi.describeTable(table);
  if (!desc[col]) await qi.addColumn(table, col, def, { transaction: t });
}

export async function up(qi, Sequelize, t) {
  await addIfMissing(qi, "PaymentAttempts", "providerSessionId", { type: Sequelize.STRING(64) }, t);
  // Same connection and transaction as the column above (a second connection
  // would wait on this transaction's lock, which SQLite cannot do).
  await PaymentRefund.sync({ transaction: t });
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("PaymentRefunds", { transaction: t });
  const desc = await qi.describeTable("PaymentAttempts");
  if (desc.providerSessionId) await qi.removeColumn("PaymentAttempts", "providerSessionId", { transaction: t });
}
