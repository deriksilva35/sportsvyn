// lib/live/liveChangedAt.js - the G6 clock's change rule, for writers that decide in JS.
// metadata.live_changed_at is stamped (TOP-LEVEL, UTC 'YYYY-MM-DDTHH:MM:SSZ') only when the
// status, a score, or the live_state period/clock really changes. The win-probability keys ride
// live_state and move every poll, so both sides of the comparison drop them.
// lib/live/write.js applies the same rule inline in its one atomic UPDATE (the droplet poller);
// lib/soccer/eplLive.js (Vercel cron) calls this. liveChangedAt.test.mjs holds both to the same cases.

export const IGNORED_LIVE_STATE_KEYS = Object.freeze(['win_prob', 'win_prob_at']);

const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));

/** live_state as the comparison sees it: null unless live, win-prob keys removed. */
export function comparableLiveState(status, liveState) {
  if (status !== 'live' || liveState == null) return null;
  if (typeof liveState !== 'object' || Array.isArray(liveState)) return liveState;
  const o = { ...liveState };
  for (const k of IGNORED_LIVE_STATE_KEYS) delete o[k];
  return o;
}

/**
 * PURE. prev = the row as held { status, home_score, away_score, metadata }; next = { status,
 * homeScore, awayScore, liveState }. A null incoming score preserves (write.js's COALESCE).
 */
export function liveChanged(prev, next) {
  const status = next.status ?? prev.status;
  const home = next.homeScore ?? prev.home_score ?? null;
  const away = next.awayScore ?? prev.away_score ?? null;
  const md = prev.metadata && typeof prev.metadata === 'object' ? prev.metadata : {};
  return prev.status !== status
    || (prev.home_score ?? null) !== home
    || (prev.away_score ?? null) !== away
    || stable(comparableLiveState(prev.status, md.live_state ?? null))
       !== stable(comparableLiveState(status, next.liveState ?? null));
}

export const liveChangedStamp = (now = new Date()) => now.toISOString().replace(/\.\d{3}Z$/, 'Z');
