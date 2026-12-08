// lib/bracketGame/placed.js - where a bracket plays, as data. PURE (no DB, no imports), so the settle job and the
// board can ask it without pulling placements.js's league reads into their import graphs.
//
// An entry's placedIn (contest.js shapeEntry): 0 = THE SPORTSVYN CONTEST, else league ids; null = a legacy row
// (one bracket per player, before migrations 160 + 161), which plays everywhere it did before.

export const SV = 'sv';

/** Is this entry placed in the contest `key` ('sv' | null = the Sportsvyn contest; else a league id)? */
export function placedIn(e, key) {
  if (e?.placedIn == null) return true;
  return e.placedIn.includes(key === SV || key == null ? 0 : Number(key));
}
