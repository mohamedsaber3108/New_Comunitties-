// 0031_account_growth
// Passkeys, referrals and web push (spec section 10, features 42, 47, 35).
// Additive and idempotent: columns and tables are added only when missing,
// nothing is dropped or rewritten. Two feature flags are added when missing:
// referrals.enabled (ON) and push.enabled (OFF).
import { Passkey, WebAuthnChallenge, ReferralCode, Referral, PushSubscription, FeatureFlag } from "../db.js";

export const name = "0031_account_growth";

async function addIfMissing(qi, Sequelize, t, table, cols) {
  const have = await qi.describeTable(table);
  for (const [col, def] of Object.entries(cols))
    if (!have[col]) await qi.addColumn(table, col, def(Sequelize), { transaction: t });
}

export async function up(qi, Sequelize, t) {
  await addIfMissing(qi, Sequelize, t, "Users", {
    passkeyCount: (S) => ({ type: S.INTEGER, allowNull: false, defaultValue: 0 }),
  });
  await addIfMissing(qi, Sequelize, t, "NotificationPreferences", {
    push: (S) => ({ type: S.BOOLEAN, allowNull: false, defaultValue: true }),
  });
  for (const M of [Passkey, WebAuthnChallenge, ReferralCode, Referral, PushSubscription]) await M.sync();
  for (const [key, enabled, description] of [
    ["referrals.enabled", true, "Member invite links and the Invited members counter"],
    ["push.enabled", false, "Web push notifications (also needs the VAPID keys)"],
  ]) {
    const have = await FeatureFlag.findOne({ where: { key } });
    if (!have) await FeatureFlag.create({ key, enabled, description, descriptionEn: description });
  }
}

// Down removes only what this migration created.
export async function down(qi) {
  for (const t of ["PushSubscriptions", "Referrals", "ReferralCodes", "WebAuthnChallenges", "Passkeys"]) await qi.dropTable(t);
}
