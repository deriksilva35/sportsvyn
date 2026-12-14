// lib/bracketGame/settle.js - write score, max_score and ranks for every entry. DB.
//
// Idempotent: the same results write the same rows. Scoring and ranking are the
// pure engine (score.js); this only reads the results and writes. A bracket that
// with no picks at all is scored (0) but not ranked; any bracket with at least one pick is ranked,
// a missing tiebreak simply losing every tie.
// contests.settled flips once the title game is final.
//
// EVERY BRACKET is scored on its own (Sportsvyn standard scoring: the league boards re-score at read time with
// their own rules) and written to bracket_entries; only the brackets PLACED IN THE SPORTSVYN CONTEST are ranked
// (join-first: a bracket that plays only in leagues has a score and no Sportsvyn rank); the PRIMARY's numbers are then mirrored
// onto contest_entries, which is what /my pages and prizes read. With migration 160 not applied the old
// one-row-per-player path writes contest_entries directly.

import { sql } from '../db.js';
import { bracketResults } from './results.js';
import { score, rankEntries } from './score.js';
import { titleSlot } from './shape.js';
import { entriesFor } from './contest.js';
import { entriesOn, adoptOrphans, mirrorSettled } from './tables.js';
import { placedIn, SV } from './placed.js';

const keyOf = (e) => (e.entryId != null ? `b${e.entryId}` : `u${e.userId}`);

/** PURE. entries (entriesFor rows) + results -> [{ userId, entryId, points, maxLeft, rank|null, complete }]. Ranked: Sportsvyn-placed brackets with a pick. */
export function scoreEntries(contest, entries, results) {
  const titleFinal = results?.[titleSlot(contest.shape).id]?.final === true;
  const scored = entries.map((e) => ({ e, s: score(contest.shape, e.picks, results) }));
  const ranked = rankEntries(
    scored.filter(({ e }) => e.made >= 1 && placedIn(e, SV)).map(({ e, s }) => ({ id: keyOf(e), name: `${e.handle ?? ''} ${e.bracketName ?? ''}`, points: s.points, maxLeft: s.maxLeft, tiebreak: e.tiebreak })),
    results, { titleFinal, shape: contest.shape });
  const rankOf = new Map(ranked.map((r) => [r.id, r.rank]));
  return {
    titleFinal, field: ranked.length,
    rows: scored.map(({ e, s }) => ({
      userId: e.userId, entryId: e.entryId ?? null, points: s.points, maxLeft: s.maxLeft, complete: e.complete,
      rank: rankOf.get(keyOf(e)) ?? null,
    })),
  };
}

export async function settleBracket(contest, { results = null, entries = null, now = new Date() } = {}) {
  if (!contest) return { ok: false, reason: 'no contest' };
  const res = results ?? await bracketResults(contest);
  const on = await entriesOn();
  if (on) await adoptOrphans(contest.id);
  const es = entries ?? await entriesFor(contest);
  const { rows, titleFinal, field } = scoreEntries(contest, es, res);
  // `of` = the number of RANKED BRACKETS (every bracket with a pick is its own rank), not the number of players.
  const rankJson = (r) => (r.rank == null ? 'null' : JSON.stringify({ rank: r.rank, of: field }));
  if (rows.length && on && rows.every((r) => r.entryId != null)) {
    await sql`
      UPDATE bracket_entries e
         SET score = v.points, max_score = v.max_left, ranks = NULLIF(v.ranks, 'null')::jsonb
        FROM (SELECT unnest(${rows.map((r) => r.entryId)}::int[]) AS id,
                     unnest(${rows.map((r) => r.points)}::numeric[]) AS points,
                     unnest(${rows.map((r) => r.maxLeft)}::numeric[]) AS max_left,
                     unnest(${rows.map(rankJson)}::text[]) AS ranks) v
       WHERE e.contest_id = ${contest.id} AND e.id = v.id`;
    await mirrorSettled(contest.id);
  } else if (rows.length) {
    await sql`
      UPDATE contest_entries e
         SET score = v.points, max_score = v.max_left, ranks = NULLIF(v.ranks, 'null')::jsonb, updated_at = e.updated_at
        FROM (SELECT unnest(${rows.map((r) => r.userId)}::int[]) AS user_id,
                     unnest(${rows.map((r) => r.points)}::numeric[]) AS points,
                     unnest(${rows.map((r) => r.maxLeft)}::numeric[]) AS max_left,
                     unnest(${rows.map(rankJson)}::text[]) AS ranks) v
       WHERE e.contest_id = ${contest.id} AND e.user_id = v.user_id`;
  }
  if (titleFinal) {
    await sql`UPDATE contests SET settled = true, settled_at = COALESCE(settled_at, ${new Date(now).toISOString()}) WHERE id = ${contest.id}`;
  }
  return { ok: true, entries: rows.length, ranked: field, settled: titleFinal };
}
