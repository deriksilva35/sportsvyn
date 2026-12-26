// lib/run/previewSet.js - WHICH TEST RUN a preview round belongs to. PURE.
//
// A football preview round is keyed by its own puzzle_date, but everything that
// groups rounds - the burn, the board's columns and totals, the house's earlier
// picks, a league six's carry-forward, "in the Sportsvyn contest" - grouped them
// by (sport, season, preview) alone. So every preview round of a season was ONE
// test run: NFL TEST RD 1/RD 2 (264/263, Dec 3/10) and a later rehearsal would
// share one burn list and one board.
//
// meta.preview_set names the run. A round without it is in the '' set, which is
// where every round filed before this lived (263/264 and every MLB preview), so
// nothing that exists moves. A real round is never a preview and is always ''.
//
// Every query that groups by (sport, season, preview) also groups by
//     COALESCE(c.meta->>'preview_set', '') = ${previewSetOf(contest)}

/** The test run a contest belongs to: '' for a real round and for an unnamed preview. */
export function previewSetOf(contest) {
  const meta = contest?.meta ?? {};
  if (meta.preview !== true) return '';
  const s = meta.preview_set;
  return s == null ? '' : String(s);
}
