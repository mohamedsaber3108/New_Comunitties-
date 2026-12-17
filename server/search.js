// Search query helpers (item 8): AND of LIKE conditions on the folded
// `search_text` column, with the LIKE wildcards in the query escaped.
import { Op } from "sequelize";
import { sequelize } from "./db.js";
import { LIKE_ESCAPE, likePattern, titleMatches } from "./search-text.js";

export const SEARCH_LIMIT = 10;
export const MIN_QUERY_LENGTH = 2;

// One condition per token. Values go through the driver's string escaping
// (sequelize.escape), the column is a quoted, model-qualified identifier.
export function searchWhere(modelName, tokens) {
  const qi = sequelize.getQueryInterface();
  const col = `${qi.quoteIdentifier(modelName)}.${qi.quoteIdentifier("search_text")}`;
  return {
    [Op.and]: tokens.map((t) =>
      sequelize.literal(`${col} LIKE ${sequelize.escape(likePattern(t))} ESCAPE '${LIKE_ESCAPE}'`),
    ),
  };
}

const time = (r) => new Date(r.createdAt ?? 0).getTime();

// Stable ranking: title match first, then newer first. Returns rows with
// `type` and `rank` (2 = title match, 1 = body/other match) added.
export function rankRows(rows, type, titleOf, tokens) {
  return rows
    .map((r) => ({ r, rank: titleOf && titleMatches(titleOf(r), tokens) ? 2 : 1 }))
    .sort((a, b) => b.rank - a.rank || time(b.r) - time(a.r))
    .map(({ r, rank }) => ({ r, rank, type }));
}

// Flat ranked list for clients that want one list with a type label.
export function mergeResults(groups, limit) {
  return groups
    .flat()
    .sort((a, b) => b.rank - a.rank || time(b.r) - time(a.r))
    .slice(0, limit);
}
