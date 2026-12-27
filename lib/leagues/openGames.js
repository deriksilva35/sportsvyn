// lib/leagues/openGames.js - the games a league could be run back into: the ONE place
// that says "this game is open to join and locks at X", and when a Run league is over.
//
// COVERED: The Run football (run:cfb, run:nfl) - a contest with a lock still ahead of now
// that has not settled, not a preview round (a named PRACTICE round counts). The lock time is that round's locks_at (the
// earliest still ahead). NOT COVERED: every game whose "open" is many contests (Pick'em's
// games, the nightly Six and October, the Daily) - their lock time is not one reliable
// instant, so they are never offered here (they still appear on a crew's switcher once
// played; see lib/leagues/crewBoard.js).
//
// PURE halves (shapeOpenGames, runFinal, runBackTargets) are tested without a database;
// openGames() / runLeagueFinal() read contests.

import { sql } from '../db.js';
import { runSport } from '../run/sports.js';
import { isPracticeRound } from '../run/practice.js';
import { footballFlagOn } from '../run/footballScreens.js';
import { gameKey, gameName, gameHref, gameVersion } from './leagueType.js';

export const OPEN_RUN_SPORTS = Object.freeze(['cfb', 'nfl']);

/**
 * PURE. contests rows -> one open game per sport, the soonest lock still ahead.
 * rows: { sport, season_year, week, locks_at, settled, id, meta? }. `flagOn(sport)` gates a sport
 * whose flag is off (a game nobody can open is not "open").
 */
export function shapeOpenGames(rows = [], { now = new Date(), flagOn = () => true } = {}) {
  const t = new Date(now).getTime();
  const bySport = new Map();
  for (const r of rows) {
    if (!OPEN_RUN_SPORTS.includes(r.sport) || r.settled) continue;
    // A PREVIEW ROUND IS NOT A REAL GAME - except a named PRACTICE round (meta.preview_set), which is public (26 Dec).
    if (r.meta?.preview === true && !isPracticeRound(r)) continue;
    const lock = r.locks_at ? new Date(r.locks_at).getTime() : NaN;
    if (!Number.isFinite(lock) || lock <= t || !flagOn(r.sport)) continue;
    const have = bySport.get(r.sport);
    if (!have || lock < new Date(have.locks_at).getTime()) bySport.set(r.sport, r);
  }
  return [...bySport.values()]
    .sort((a, b) => new Date(a.locks_at) - new Date(b.locks_at))
    .map((r) => ({
      game: 'run', sport: r.sport, key: gameKey('run', r.sport), name: gameName('run', r.sport),
      version: gameVersion('run', r.sport), href: gameHref('run', r.sport),
      lockAt: new Date(r.locks_at).toISOString(), season: Number(r.season_year), contestId: r.id ?? null,
    }));
}

/** Open games now. A DB read of the one table; callers catch. */
export async function openGames({ now = new Date(), flagOn = (s) => footballFlagOn(s) } = {}) {
  const iso = new Date(now).toISOString();
  const rows = await sql`
    SELECT id, sport, season_year, week, locks_at, settled, meta
      FROM contests
     WHERE game_type = 'run' AND sport = ANY(${[...OPEN_RUN_SPORTS]}) AND NOT settled AND locks_at > ${iso}::timestamptz
       AND (NOT COALESCE((meta->>'preview')::boolean, false) OR COALESCE(meta->>'preview_set', '') <> '')`;
  return shapeOpenGames(rows, { now, flagOn });
}

/**
 * PURE. A Run season is FINAL when it has contests, none is unsettled, and the last round
 * of the sport's bracket has settled. rows: { week, settled }.
 */
export function runFinal(rows = [], sport = 'cfb') {
  if (!rows.length) return false;
  const last = runSport(sport).rounds.length;
  return rows.every((r) => r.settled === true) && rows.some((r) => Number(r.week) === last);
}

/** Is the Run (sport, season) over? */
export async function runLeagueFinal(sport, season) {
  if (!OPEN_RUN_SPORTS.includes(sport) || season == null) return false;
  const rows = await sql`
    SELECT week, settled FROM contests
     WHERE game_type = 'run' AND sport = ${sport} AND season_year = ${Number(season)}
       AND NOT COALESCE((meta->>'preview')::boolean, false)`;
  return runFinal(rows, sport);
}

/**
 * PURE. The open games a league could be run back into: open, and not a game it already
 * plays (gameRows: { game_type, sport }), and not one a run-back child already covers
 * (`taken`: Set of gameKey).
 */
/**
 * PURE. Is one of the league's own games open to pick right now? Then RUN IT BACK is not offered: it is for
 * after a league's game, never while its own round is open (27 Dec 2026: league 22 "NFL Test", whose game is
 * the NFL practice round, was run back into the CFP Run and Derik had two "NFL Test" leagues).
 */
export function ownGameOpen(open = [], gameRows = []) {
  const plays = new Set(gameRows.map((g) => gameKey(g.game_type, g.sport)));
  return open.some((g) => plays.has(g.key));
}

export function runBackTargets(open = [], gameRows = [], taken = new Set()) {
  const plays = new Set(gameRows.map((g) => gameKey(g.game_type, g.sport)));
  return open.filter((g) => !plays.has(g.key) && !taken.has(g.key));
}
