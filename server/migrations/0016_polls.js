// 0016_polls
// Polls in posts (item 13): Polls (one per post), PollOptions (2 to 6 per
// poll, enforced by the API) and PollVotes (one per member per poll, unique
// index on PollId + UserId). Created from the models with CREATE TABLE IF NOT
// EXISTS, in dependency order. Additive only. 0014 and 0015 belong to other
// open PRs.
import { Poll, PollOption, PollVote } from "../db.js";

export const name = "0016_polls";

export async function up() {
  await Poll.sync();
  await PollOption.sync();
  await PollVote.sync();
}

export async function down(qi, Sequelize, t) {
  await qi.dropTable("PollVotes", { transaction: t });
  await qi.dropTable("PollOptions", { transaction: t });
  await qi.dropTable("Polls", { transaction: t });
}
