// lib/bracketGame/score.js - scoring, max-left, elimination and the tiebreak. PURE.
//
// results = { [slotId]: { winner, loser, final: true, champPts?, oppPts? } }
// (results.js resolves slot ids from matches by the two teams' seeds). Only a
// FINAL result decides anything.

import { titleSlot } from './shape.js';
import { cleanTiebreak } from './picks.js';

const same = (a, b) => a != null && b != null && String(a) === String(b);

/** Teams out of the bracket: the loser of every final game. */
export function eliminated(results) {
  return new Set(Object.values(results ?? {}).filter((r) => r?.final && r.loser != null).map((r) => String(r.loser)));
}

/**
 * -> { points, maxLeft, perSlot: { [slotId]: 'right'|'wrong'|'dead'|'open' } }
 * right / wrong: the game is final. open: not final and the picked team is alive.
 * dead: not final and the picked team is already out (or nothing is picked).
 * maxLeft = the most the bracket can still finish with: points earned + every open slot's points.
 * `points` (optional) = (roundIndex, winnerTeamId) => points, from scoring.js pointsFor; the default is the
 * shape's own round points. The picked team's seed is what an open slot is worth under a seed-based rule.
 */
export function score(shape, picks, results, { points: pointsOf = null } = {}) {
  const out = eliminated(results);
  const worth = pointsOf ?? ((ri) => shape.rounds[ri].points);
  let points = 0; let maxLeft = 0; const perSlot = {};
  for (const s of shape.slots) {
    const r = results?.[s.id];
    const p = picks?.[s.id];
    if (r?.final) {
      if (same(p, r.winner)) { const pts = worth(s.round, p); perSlot[s.id] = 'right'; points += pts; maxLeft += pts; } else perSlot[s.id] = 'wrong';
    } else if (p != null && !out.has(String(p))) { perSlot[s.id] = 'open'; maxLeft += worth(s.round, p); } else perSlot[s.id] = 'dead';
  }
  return { points, maxLeft, perSlot };
}

/** The title game's actual score, or null until it is final (and scored). */
export function actualTitle(shape, results) {
  const r = results?.[titleSlot(shape).id];
  if (!r?.final || r.champPts == null || r.oppPts == null) return null;
  return { total: Number(r.champPts) + Number(r.oppPts), margin: Number(r.champPts) - Number(r.oppPts) };
}

/** A guess's distance from the title game: [|total error|, |margin error|]; worst when there is no valid guess. */
export function tiebreakMiss(tb, actual) {
  const t = cleanTiebreak(tb);
  if (!t || !actual) return [Infinity, Infinity];
  return [Math.abs(t.champ + t.opp - actual.total), Math.abs(t.champ - t.opp - actual.margin)];
}

/**
 * Rank entries. entries: [{ id, name, points, maxLeft, tiebreak }]. Competition ranking (1, 1, 3).
 *   Before the title game is final: points descending; a tie SHARES the rank and is listed by maxLeft,
 *   then name. The tiebreak plays no part.
 *   Once it is final (titleFinal, with its score in results): a tie on points is broken ONLY by the
 *   closest guess of the title game's total, then of its margin; still tied = the same rank. A MISSING (or invalid) tiebreak loses every tie: it sorts behind every
 *   tied player who has one, and several with none stay tied with each other.
 * `shape` names the title slot (default 'F').
 * `tiebreak`: 'title' (above, the default) | 'total' (only the total's error counts) | 'none' (a tie is always shared).
 */
export function rankEntries(entries, results, { titleFinal = false, shape = null, tiebreak = 'title' } = {}) {
  const actual = titleFinal && tiebreak !== 'none' ? actualTitle(shape ?? { slots: [{ id: 'F' }] }, results) : null;
  const useTb = titleFinal && actual != null;
  const kOf = (e) => { const k = tiebreakMiss(e.tiebreak, actual); return tiebreak === 'total' ? [k[0], 0] : k; };
  const rows = entries.map((e) => ({ e, k: useTb ? kOf(e) : [0, 0] }));
  rows.sort((x, y) => (y.e.points - x.e.points)
    || (x.k[0] - y.k[0] || 0) || (x.k[1] - y.k[1] || 0)
    || (y.e.maxLeft - x.e.maxLeft)
    || String(x.e.name ?? '').localeCompare(String(y.e.name ?? ''))
    || String(x.e.id).localeCompare(String(y.e.id)));
  let prev = null; let rank = 0;
  return rows.map(({ e, k }, i) => {
    const tied = prev && prev.points === e.points && (!useTb || (prev.k[0] === k[0] && prev.k[1] === k[1]));
    if (!tied) rank = i + 1;
    prev = { points: e.points, k };
    return { ...e, rank };
  });
}
