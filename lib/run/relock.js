// lib/run/relock.js - KEEP A ROUND'S locks_at CURRENT WHEN ITS KICKOFFS MOVE.
//
// contests.locks_at for a Run round is written ONCE, at creation (lib/run/create.js: the round's first
// pitch / kickoff). The game itself never reads it - each club locks at its own first game, read live
// from matches (lib/run/rules.js clubLockAt) - but other readers do: board-state (the Watcher's pre-lock
// trigger) and CrewOS, which schedules a cfp-status run 3 h before each CFP round's locks_at (watcher
// v1.5.11). A kickoff that moves, or a TBD that gets its time, left that column stale.
//
// THE RULE IS CREATION'S, re-read from the live rows: the round's lock is its earliest real kickoff
// among the games still to be played (postponed / cancelled / not-needed are not played), EXCEPT that
// a TBD kickoff (metadata.kickoff_tbd, or the midnight-ET placeholder) on the round's earliest day
// means there is no first kickoff yet - locking on a later day would lock late - so the row is left as
// it is until the time posts. In a CFP round (one game per club) that is the earliest club lock.
//
// NEVER AFTER THE FACT. A round whose locks_at has passed, or with any game live or final, has had its
// first lock; it is not moved again (nothing downstream wants a lock that already happened rewritten).
// Settled rounds are never touched. Idempotent: an unchanged lock writes nothing.
//
// Called by the CFB games syncs (/api/cron/gridiron-games every 5 min for games inside its window,
// /api/cron/gridiron-season daily at 09:00Z for the whole schedule), right after kickoffs are written.
import { sql as defaultSql } from '../db.js';
import { isPlaceholderKickoff } from '../mlb/kickoffTbd.js';

const NOT_PLAYED = ['postponed', 'cancelled', 'canceled', 'not_needed'];
const STARTED = ['live', 'final'];
// The ET day a kickoff belongs to, as create.js reads it (UTC-4: a late Saturday kickoff stays Saturday).
const dayOf = (ms) => new Date(ms - 4 * 3_600_000).toISOString().slice(0, 10);

/**
 * PURE. The round's lock from its live match rows, or null when there is none to set.
 * @param games [{ status, kickoff_at, kickoff_tbd }]
 * @returns {{ lock: string|null, reason: string }}
 */
export function roundLockFrom(games = []) {
  const playing = games.filter((g) => !NOT_PLAYED.includes(String(g?.status ?? '')));
  const timed = playing
    .map((g) => ({ ms: new Date(g?.kickoff_at ?? NaN).getTime(), tbd: g?.kickoff_tbd === true || isPlaceholderKickoff(g?.kickoff_at) }))
    .filter((g) => Number.isFinite(g.ms));
  if (!timed.length) return { lock: null, reason: 'no-games' };
  const firstDay = timed.map((g) => dayOf(g.ms)).sort()[0];
  if (timed.some((g) => g.tbd && dayOf(g.ms) === firstDay)) return { lock: null, reason: 'tbd-first-day' };
  const real = timed.filter((g) => !g.tbd).map((g) => g.ms);
  if (!real.length) return { lock: null, reason: 'all-tbd' };
  return { lock: new Date(Math.min(...real)).toISOString(), reason: 'ok' };
}

/**
 * PURE. What to do with one round: { action: 'update', from, to } | { action: 'keep', reason }.
 */
export function relockDecision({ locksAt, settled = false, games = [] }, now = new Date()) {
  if (settled) return { action: 'keep', reason: 'settled' };
  const t = new Date(now).getTime();
  if (locksAt && new Date(locksAt).getTime() <= t) return { action: 'keep', reason: 'locked' };
  if (games.some((g) => STARTED.includes(String(g?.status ?? '')))) return { action: 'keep', reason: 'started' };
  const { lock, reason } = roundLockFrom(games);
  if (!lock) return { action: 'keep', reason };
  const from = locksAt ? new Date(locksAt).toISOString() : null;
  if (from === lock) return { action: 'keep', reason: 'current' };
  return { action: 'update', from, to: lock };
}

/**
 * Re-read every unsettled Run round of `sport` and move its locks_at to the rule's value.
 * -> [{ id, from, to }] for the rows it changed.
 */
export async function relockRunRounds({ sport = 'cfb', now = new Date(), sql = defaultSql } = {}) {
  const rounds = await sql`
    SELECT id, locks_at, settled, COALESCE(meta->'matchIds', '[]'::jsonb) AS match_ids
      FROM contests
     WHERE game_type = 'run' AND sport = ${sport} AND NOT settled
       AND (locks_at IS NULL OR locks_at > ${new Date(now).toISOString()})`;
  const out = [];
  for (const r of rounds) {
    // ids, absences dropped BEFORE the coercion (lib/util/scoresOf.test.mjs census: null is not a 0)
    const ids = (Array.isArray(r.match_ids) ? r.match_ids : []).flatMap((v) => (v == null || v === '' || !Number.isInteger(Number(v)) ? [] : [Number(v)]));
    if (!ids.length) continue;
    const games = await sql`
      SELECT status, kickoff_at, COALESCE((metadata->>'kickoff_tbd')::boolean, false) AS kickoff_tbd
        FROM matches WHERE id = ANY(${ids})`;
    const d = relockDecision({ locksAt: r.locks_at, settled: r.settled, games }, now);
    if (d.action !== 'update') continue;
    // The WHERE re-asserts the guard at write time: a round that locked or settled since the read stays.
    const done = await sql`
      UPDATE contests SET locks_at = ${d.to}
       WHERE id = ${r.id} AND NOT settled AND (locks_at IS NULL OR locks_at > ${new Date(now).toISOString()})
       RETURNING id`;
    if (done.length) out.push({ id: r.id, from: d.from, to: d.to });
  }
  return out;
}
