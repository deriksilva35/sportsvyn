// crew/lib/cfpRound.mjs - the open and next CFP Run round, and THE LOCK RULE, for cfp-locks and cfp-status.
//
// THE ROUNDS. contests rows with game_type 'run', sport 'cfb', not settled, and NOT the preview round
// (meta.preview, the Dec 5 conference-championship trial): `open` is the opened round with the soonest
// lock, `next` the soonest round not opened yet. crew_reader reads contests / matches / teams directly
// (SELECT only, the same as cfp-status in Watcher v1.5.10); no view, no migration.
//
// THE LOCK RULE is the game's own (lib/run/rules.js clubLockAt / koMs), mirrored here because crew/lib
// is installed on its own (~/crew/lib) and cannot import the app; cfpLocks.test.mjs runs both on the
// same rows so the two cannot drift:
//   - the kickoff is matches.kickoff_at AS IT IS NOW (a moved kickoff is a new kickoff_at; nothing is
//     cached on the contest),
//   - a TBD kickoff locks nothing: metadata.kickoff_tbd, or the midnight-Eastern placeholder instant,
//   - a postponed game locks nothing (its clubs move out to their next game of the round),
//   - a club locks at its earliest remaining game of the round. In the CFP a club plays once a round,
//     so a match's lock IS its kickoff, and both clubs lock at it.
export const ROUNDS_SQL = `WITH r AS (
    SELECT id, week, opens_at, locks_at, board, meta FROM contests
     WHERE game_type = 'run' AND sport = 'cfb' AND NOT settled
       AND COALESCE((meta->>'preview')::boolean, false) = false),
  o AS (SELECT 'open'::text AS which, r.* FROM r WHERE opens_at <= now() ORDER BY locks_at ASC NULLS LAST, id LIMIT 1),
  n AS (SELECT 'next'::text AS which, r.* FROM r WHERE opens_at > now() ORDER BY opens_at ASC, id LIMIT 1)
SELECT which, id, week, board, meta->'matchIds' AS match_ids FROM o
UNION ALL SELECT which, id, week, board, meta->'matchIds' FROM n`;

export const MATCHES_SQL = `WITH r AS (${ROUNDS_SQL})
SELECT r.which, r.id AS contest_id, m.id AS match_id, m.status, m.kickoff_at,
       COALESCE((m.metadata->>'kickoff_tbd')::boolean, false) AS kickoff_tbd,
       m.home_team_id, m.away_team_id,
       COALESCE(ht.abbreviation, ht.name) AS home, COALESCE(at.abbreviation, at.name) AS away
  FROM r
  CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(r.match_ids, '[]'::jsonb)) AS mid(v)
  JOIN matches m ON m.id = mid.v::int
  LEFT JOIN teams ht ON ht.id = m.home_team_id
  LEFT JOIN teams at ON at.id = m.away_team_id`;

const ET_HMS = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** The provider's "no time yet": exactly 00:00:00 Eastern (lib/mlb/kickoffTbd.js isPlaceholderKickoff). */
export function isPlaceholderKickoff(iso) {
  if (iso == null) return false;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return false;
  return ET_HMS.format(d).replace(/^24/, '00') === '00:00:00';
}

/** PURE. A game's lock instant in ms, NaN when it locks nothing (TBD or postponed). */
export function gameLockMs(g) {
  if (String(g?.status ?? '') === 'postponed') return NaN;
  if (g?.kickoff_tbd === true || isPlaceholderKickoff(g?.kickoff_at)) return NaN;
  return new Date(g?.kickoff_at ?? NaN).getTime();
}

/** PURE. A club's lock: its earliest game of the round that locks (lib/run/rules.js clubLockAt). */
export function clubLockMs(teamId, games = []) {
  const ms = games.filter((g) => String(g.home_team_id) === String(teamId) || String(g.away_team_id) === String(teamId))
    .map(gameLockMs).filter(Number.isFinite);
  return ms.length ? Math.min(...ms) : NaN;
}

/**
 * PURE. Match rows -> [{ match_id, teams, lock_at_utc }], soonest first, TBD (null) last. A match locks
 * at the EARLIER of its two clubs' locks, which in a one-game-per-club round is its own kickoff.
 */
export function locksFrom(rows = []) {
  const byRound = new Map();
  for (const r of rows) (byRound.get(r.contest_id) ?? byRound.set(r.contest_id, []).get(r.contest_id)).push(r);
  const out = [];
  for (const games of byRound.values()) {
    for (const g of games) {
      const own = gameLockMs(g);
      const ms = Number.isFinite(own) ? Math.min(own, clubLockMs(g.home_team_id, games), clubLockMs(g.away_team_id, games)) : NaN;
      out.push({ match_id: Number(g.match_id), teams: `${g.away ?? '?'} @ ${g.home ?? '?'}`, lock_at_utc: Number.isFinite(ms) ? new Date(ms).toISOString() : null });
    }
  }
  return out.sort((a, b) => (a.lock_at_utc ?? '9') .localeCompare(b.lock_at_utc ?? '9') || a.match_id - b.match_id);
}
