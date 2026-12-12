// Live numbers for one landing pathway card: member count and latest post.
// The cards and the stats band share one request per community. Answers
// are kept for STATS_TTL_MS, so a join shows up on the next visit soon
// after. `api` is the app's fetch helper (it also handles preview mode).
const STATS_TTL_MS = 60 * 1000;
const LATEST_MAX = 90;

export function makePathwayStats(api) {
  const cache = new Map();
  async function fetchStats(slug) {
    const [c, posts] = await Promise.all([
      api(`/communities/${encodeURIComponent(slug)}`),
      api(`/posts?community=${encodeURIComponent(slug)}&limit=1`).catch(() => ({ items: [] })),
    ]);
    const body = String(posts.items?.[0]?.body || "").trim().split("\n")[0];
    return {
      membersCount: c.membersCount,
      latestTitle: body.length > LATEST_MAX ? `${body.slice(0, LATEST_MAX - 1)}…` : body,
    };
  }
  return function loadPathwayStats(slug) {
    const hit = cache.get(slug);
    if (hit && Date.now() - hit.at < STATS_TTL_MS) return hit.promise;
    const promise = fetchStats(slug).catch((e) => {
      cache.delete(slug);
      throw e;
    });
    cache.set(slug, { at: Date.now(), promise });
    return promise;
  };
}
