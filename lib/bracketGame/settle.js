// lib/bracketGame/settle.js - write score, max_score and ranks for every entry. DB.
//
// Idempotent: the same results write the same rows. Scoring and ranking are the
// pure engine (score.js); this only reads the results and writes. A bracket that
// with no picks at all is scored (0) but not ranked; any bracket with at least one pick is ranked,
// a missing tiebreak simply losing every tie.
// contests.settled flips once the title game is final.

import { sql } from '../db.js';
import { bracketResults } from './results.js';
import { score, rankEntries } from './score.js';
import { titleSlot } from './shape.js';
import { entriesFor } from './contest.js';

/** PURE. entries (entriesFor rows) + results -> [{ userId, points, maxLeft, rank|null, complete }] */
export function scoreEntries(contest, entries, results) {
  const titleFinal = results?.[titleSlot(contest.shape).id]?.final === true;
  const scored = entries.map((e) => ({ e, s: score(contest.shape, e.picks, results) }));
  const ranked = rankEntries(
    scored.filter(({ e }) => e.made >= 1).map(({ e, s }) => ({ id: e.userId, name: e.handle, points: s.points, maxLeft: s.maxLeft, tiebreak: e.tiebreak })),
    results, { titleFinal, shape: contest.shape });
  const rankOf = new Map(ranked.map((r) => [r.id, r.rank]));
  return {
    titleFinal, field: ranked.length,
    rows: scored.map(({ e, s }) => ({
      userId: e.userId, points: s.points, maxLeft: s.maxLeft, complete: e.complete,
      rank: e.made >= 1 ? rankOf.get(e.userId) ?? null : null,
    })),
  };
}

export async function settleBracket(contest, { results = null, entries = null, now = new Date() } = {}) {
  if (!contest) return { ok: false, reason: 'no contest' };
  const res = results ?? await bracketResults(contest);
  const es = entries ?? await entriesFor(contest);
  const { rows, titleFinal, field } = scoreEntries(contest, es, res);
  if (rows.length) {
    await sql`
      UPDATE contest_entries e
         SET score = v.points, max_score = v.max_left, ranks = NULLIF(v.ranks, 'null')::jsonb, updated_at = e.updated_at
        FROM (SELECT unnest(${rows.map((r) => r.userId)}::int[]) AS user_id,
                     unnest(${rows.map((r) => r.points)}::numeric[]) AS points,
                     unnest(${rows.map((r) => r.maxLeft)}::numeric[]) AS max_left,
                     unnest(${rows.map((r) => (r.rank == null ? 'null' : JSON.stringify({ rank: r.rank, of: field })))}::text[]) AS ranks) v
       WHERE e.contest_id = ${contest.id} AND e.user_id = v.user_id`;
  }
  if (titleFinal) {
    await sql`UPDATE contests SET settled = true, settled_at = COALESCE(settled_at, ${new Date(now).toISOString()}) WHERE id = ${contest.id}`;
  }
  return { ok: true, entries: rows.length, ranked: field, settled: titleFinal };
}
