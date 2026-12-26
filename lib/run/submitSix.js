// lib/run/submitSix.js - the "Submit six" button's state. PURE (no database).
//
// SUBMITTING IS A RECEIPT, NOT A GATE. A full six counts exactly as it always has - scoring, settle and every
// board read the lineup, never this marker. The marker only answers "did the reader tap Submit on THIS six?".
//
// WHERE IT LIVES (no migration): meta.six_submit = { at, sig } on the six's own row - contest_entries.meta for
// the Sportsvyn six (and a league linked to it), run_league_sixes.meta for a league's own six. `at` is the
// server's clock at the tap; `sig` is the six's signature (slot:playerId, slots in order). It is NOT
// contest_entries.submitted_at, which is the reader's LAST WRITE and orders ties on every board (migration 127).
//
// "CHANGED SINCE" IS READ, NOT STORED: the six's signature now vs the one submitted. A save, a clear or a swap
// changes it; putting the same players back does not - the six the reader submitted is the six that counts.

import { runSport } from './sports.js';

/** The six's identity: 'qb:123|rb:456|...' over the sport's slots in order; an empty slot reads 'qb:-'. */
export function sixSignature(lineup, slots) {
  return slots.map((s) => `${s}:${lineup?.[s]?.playerId ?? '-'}`).join('|');
}

/**
 * -> { state, filled, empty, label, enabled, submittedAt }
 *   state 'pick_more'      fewer than all slots filled: "Pick N more" (disabled)
 *   state 'submit'         full, never submitted: "Submit six"
 *   state 'submitted'      full, submitted, unchanged: "Submitted ✓" (disabled)
 *   state 'submit_changes' submitted before, edited since (or no longer full-and-same): "Submit changes"
 * A submitted six that lost a player is 'pick_more' first - the six must be full to be (re)submitted.
 */
export function submitState({ lineup, sport = 'cfb', marker = null } = {}) {
  const slots = runSport(sport).slots;
  const filled = slots.filter((s) => lineup?.[s]?.playerId != null).length;
  const empty = slots.length - filled;
  const submittedAt = marker?.at ?? null;
  if (empty > 0) return { state: 'pick_more', filled, empty, label: `Pick ${empty} more`, enabled: false, submittedAt };
  if (!marker?.sig) return { state: 'submit', filled, empty: 0, label: 'Submit six', enabled: true, submittedAt: null };
  if (marker.sig === sixSignature(lineup, slots)) {
    return { state: 'submitted', filled, empty: 0, label: 'Submitted \u2713', enabled: false, submittedAt };
  }
  return { state: 'submit_changes', filled, empty: 0, label: 'Submit changes', enabled: true, submittedAt };
}

export const SUBMITTED_LINE = 'Your six is in \u2713. You can still swap players until each kickoff.';

/** The marker as stored, or null. */
export function markerOf(meta) {
  const m = meta?.six_submit;
  return m && typeof m === 'object' && typeof m.sig === 'string' ? { at: m.at ?? null, sig: m.sig } : null;
}
