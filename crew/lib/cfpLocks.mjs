// crew/lib/cfpLocks.mjs - cfp-locks (no arguments): the lock times of the open and next CFP Run round.
// Read only, PROD through crew_reader, probe-safe (one SELECT, nothing written, nothing fetched).
// Output: ONE line of JSON, [{match_id, teams, lock_at_utc}] (lock_at_utc null = kickoff TBD or the
// game postponed: it locks nothing yet), then
//   SUMMARY cfp-locks status=ok rounds=<n> matches=<n> next_lock=<iso|->
// The lock rule (moved kickoffs, TBD, postponed) is in cfpRound.mjs. CrewOS schedules the pre-lock
// cfp-status run from contests.locks_at (kept current by lib/run/relock.js), which is the round's FIRST
// lock only; this script lists EVERY club's lock (a CFP round spans two days: Fri + Sat, Dec 30 + Jan 1).
import { parseArgs, requireReaderUrl } from './common.mjs';
import { query } from './db.mjs';
import { MATCHES_SQL, ROUNDS_SQL, locksFrom } from './cfpRound.mjs';

export function summarize(locks, rounds, now = new Date()) {
  const next = locks.find((l) => l.lock_at_utc && new Date(l.lock_at_utc) > now)?.lock_at_utc ?? null;
  return { status: 'ok', rounds, matches: locks.length, next_lock: next };
}

export async function main({ argv, env }) {
  parseArgs(argv, []);
  const url = requireReaderUrl(env);
  const [rounds, rows] = await Promise.all([query(url, ROUNDS_SQL), query(url, MATCHES_SQL)]);
  const locks = locksFrom(rows);
  return { lines: [JSON.stringify(locks)], summary: summarize(locks, rounds.length), code: 0 };
}
