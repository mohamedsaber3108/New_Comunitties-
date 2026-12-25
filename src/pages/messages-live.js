// Pure helpers for the live messages page (kept out of the component so they
// are unit-tested and the page stays small).

export const TYPING_TTL_MS = 6000;

const time = (m) => new Date(m.createdAt).getTime() || 0;

// Merge messages into a thread: no duplicates by id, an optimistic message is
// replaced by the server copy with the same clientId, order = createdAt then id.
export function mergeMessages(current, incoming) {
  const byId = new Map();
  const put = (m) => {
    if (!m) return;
    const clash = [...byId.values()].find((x) => x.id !== m.id && m.clientId && x.clientId === m.clientId);
    if (clash) byId.delete(clash.id);
    const prev = byId.get(m.id);
    // A server copy is never replaced by a pending/failed local one.
    if (prev && !prev.pending && !prev.failed && (m.pending || m.failed)) return;
    byId.set(m.id, m);
  };
  for (const m of current || []) put(m);
  for (const m of incoming || []) put(m);
  return [...byId.values()].sort((a, b) => time(a) - time(b) || String(a.id).localeCompare(String(b.id)));
}

// Typing: still showing only until its expiry time.
export const typingActive = (expiresAt, now = Date.now()) => !!expiresAt && new Date(expiresAt).getTime() > now;

// The cursor for "messages newer than what I have": the newest server message time.
export function sinceCursor(items) {
  let best = null;
  for (const m of items || []) if (!m.pending && !m.failed && (!best || time(m) > time(best))) best = m;
  return best ? new Date(best.createdAt).toISOString() : null;
}

// The id of my newest message that the other member has seen (shown as "Seen"), or null.
export function lastSeenId(items, meId, receipts) {
  if (!receipts) return null;
  for (let i = (items || []).length - 1; i >= 0; i--) {
    const m = items[i];
    if (m.SenderId === meId && !m.pending && !m.failed) return m.readAt ? m.id : null;
  }
  return null;
}

export const newClientId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `c-${Date.now()}-${Math.random().toString(16).slice(2)}`;
