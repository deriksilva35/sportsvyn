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
