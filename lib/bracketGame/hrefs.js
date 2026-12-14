// lib/bracketGame/hrefs.js - the pick screen's links, ONE place: ?b=<entryId> is the bracket being edited and
// survives every hop (the switcher, the Picks | Bracket toggle, Edit picks). PURE.

/** /bracket/cfp with ?b (when a bracket is chosen) and ?view (when one is asked for). */
export const bracketHref = (entryId = null, view = null) => {
  const q = [];
  if (entryId != null) q.push(`b=${entryId}`);
  if (view) q.push(`view=${view}`);
  return `/bracket/cfp${q.length ? `?${q.join('&')}` : ''}`;
};

/** The toggle's links for the bracket being edited. */
export const viewHref = (view, entryId = null) => bracketHref(entryId, view);

/**
 * ?b=<entryId> (or any entry id from a client) -> a positive 32-bit integer, or null. A repeated param
 * (an array) is its first value; junk, 0, a decimal or a number too big for the int column is null, so no `${NaN}::int` ever reaches SQL.
 */
export function parseEntryId(raw) {
  if (Array.isArray(raw)) raw = raw[0];                  // a repeated ?b=: the first one
  if (typeof raw === 'number') return Number.isSafeInteger(raw) && raw > 0 && raw <= 2147483647 ? raw : null;
  if (typeof raw !== 'string' || !/^[1-9]\d{0,9}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n <= 2147483647 ? n : null;
}

// JOIN-FIRST (pure, server-safe: the pages call these; ContestsHub is a client module and cannot be called from the server)
export const JOIN_BASE = '/bracket/cfp/join';
export const leagueJoinHref = (id) => `${JOIN_BASE}?league=${id}`;
export const sportsvynJoinHref = `${JOIN_BASE}?to=sportsvyn`;
/** The game page's head words: { title, sub }. */
export const hubHead = (total, locksLabel) => ({ title: `PICK ALL ${total} PLAYOFF GAMES`, sub: locksLabel ? `Free · Locks ${locksLabel}` : 'Free' });
