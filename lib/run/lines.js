// lib/run/lines.js - the round's stat rows, per sport: the DB half of the
// scorer interface (lib/run/sports.js documents the contract).
//
//   readRoundLines(sport, matchIds) -> [{ match_id, player_id, kickoff_at, source, ...cols }]
//   statsReady(sport, matchIds)     -> { ok, missing: [matchId] }
//
// BASEBALL: mlb_player_game_stats, player_id = bdl_player_id (both carried).
//
// COLLEGE FOOTBALL, per match, by status - lib/cfb/boxScore.js's switch:
//   final AND CFBD rows present -> cfb_player_game_stats (078), player_id =
//     players.id, fumbles included. source 'cfbd'.
//   otherwise (live, or final inside CFBD's ~35 min lag) ->
//     cfb_live_player_lines (080), BDL, no fumbles, no kicking. Each row is
//     mapped bdl_player_id -> players.id through players.external_ids->>
//     'bdl_ncaaf' (migration 155, lib/cfb/playerXref.js). An UNMAPPED row is
//     DROPPED AND COUNTED, never scored to a guessed player. source 'bdl'.
// The two tables are never blended within one match.

import { sql } from '../db.js';
import { runSport } from './sports.js';
import { numbersOf } from '../util/scoresOf.js';

const CFB_COLS = ['pass_cmp', 'pass_att', 'pass_yds', 'pass_td', 'pass_int', 'rush_car', 'rush_yds',
  'rush_td', 'rec', 'rec_yds', 'rec_td'];

/**
 * PURE. THE ONE SOURCE CHOICE for a college-football match: CFBD once the game
 * is final AND CFBD has rows for it, else BDL's live lines. The player card's
 * last five (lib/run/footballLast5.js) asks this too, so the two never differ.
 * @param withCfbd  Set of match ids (numbers) that have cfb_player_game_stats rows
 */
export function cfbSourceFor(match, withCfbd) {
  return match?.status === 'final' && withCfbd.has(Number(match.id)) ? 'cfbd' : 'bdl';
}

/**
 * PURE. Choose each match's source and map the live rows.
 *
 * @param matches    [{ id, status }]
 * @param cfbdRows   cfb_player_game_stats rows (player_id = players.id), with kickoff_at
 * @param liveRows   cfb_live_player_lines rows, with player_id = the xref's players.id
 *                   or null when unmapped, and kickoff_at
 * @returns { rows, unmapped, sourceBy: { [matchId]: 'cfbd'|'bdl' } }
 */
export function pickCfbLines({ matches = [], cfbdRows = [], liveRows = [] } = {}) {
  const withCfbd = new Set(cfbdRows.map((r) => Number(r.match_id)));
  const sourceBy = {};
  for (const m of matches) sourceBy[Number(m.id)] = cfbSourceFor(m, withCfbd);
  const rows = [];
  let unmapped = 0;
  for (const r of cfbdRows) {
    if (sourceBy[Number(r.match_id)] !== 'cfbd') continue;
    rows.push({ ...r, player_id: String(r.player_id), source: 'cfbd' });
  }
  for (const r of liveRows) {
    if (sourceBy[Number(r.match_id)] !== 'bdl') continue;
    if (r.player_id == null) { unmapped += 1; continue; }
    rows.push({ ...r, player_id: String(r.player_id), source: 'bdl' });
  }
  return { rows, unmapped, sourceBy };
}

/** Every stat row for these matches, with a count of live rows that could not be mapped. */
export async function readRoundLinesDetailed(sport = 'mlb', matchIds = []) {
  const ids = [...new Set(numbersOf(matchIds ?? []))];
  if (!ids.length) return { rows: [], unmapped: 0, sourceBy: {} };
  runSport(sport);   // an unknown sport throws here, never reads baseball
  if (sport === 'mlb') {
    // THE KICKOFF RIDES WITH EVERY ROW - scoreRoster needs it to know which of a
    // club's games began after a pick was made.
    const rows = await sql`
      SELECT s.match_id, s.bdl_player_id, s.at_bats, s.hits, s.doubles, s.triples, s.home_runs,
             s.rbi, s.runs, s.walks, s.stolen_bases,
             s.outs_recorded, s.strikeouts_pitched, s.wins, s.earned_runs, s.hits_allowed, s.walks_allowed,
             m.kickoff_at
        FROM mlb_player_game_stats s JOIN matches m ON m.id = s.match_id
       WHERE s.match_id = ANY(${ids})`.catch(() => []);
    return {
      rows: rows.map((r) => ({ ...r, player_id: String(r.bdl_player_id), source: 'mlb' })),
      unmapped: 0, sourceBy: {},
    };
  }
  if (sport === 'cfb') {
    const [matches, cfbdRows] = await Promise.all([
      sql`SELECT id, status FROM matches WHERE id = ANY(${ids})`,
      sql`
        SELECT s.match_id, s.player_id, s.team_name, s.pass_cmp, s.pass_att, s.pass_yds, s.pass_td, s.pass_int,
               s.rush_car, s.rush_yds, s.rush_td, s.rec, s.rec_yds, s.rec_td, s.fum_lost, s.fgm, s.fga, s.xpm,
               m.kickoff_at
          FROM cfb_player_game_stats s JOIN matches m ON m.id = s.match_id
         WHERE s.match_id = ANY(${ids})`,
    ]);
    const withCfbd = new Set(cfbdRows.map((r) => Number(r.match_id)));
    const liveIds = matches.filter((m) => !(m.status === 'final' && withCfbd.has(Number(m.id)))).map((m) => Number(m.id));
    const liveRows = liveIds.length ? await sql`
      SELECT l.match_id, l.bdl_player_id, l.team_id, l.team_name, l.position,
             l.pass_cmp, l.pass_att, l.pass_yds, l.pass_td, l.pass_int,
             l.rush_car, l.rush_yds, l.rush_td, l.rec, l.rec_yds, l.rec_td,
             p.id AS player_id, m.kickoff_at
        FROM cfb_live_player_lines l
        JOIN matches m ON m.id = l.match_id
        LEFT JOIN players p ON p.external_ids->>'bdl_ncaaf' = l.bdl_player_id::text
       WHERE l.match_id = ANY(${liveIds})` : [];
    return pickCfbLines({ matches, cfbdRows, liveRows });
  }
  throw new Error(`readRoundLines: no reader for '${sport}'`);
}

/** The scorer's rows. */
export async function readRoundLines(sport = 'mlb', matchIds = []) {
  return (await readRoundLinesDetailed(sport, matchIds)).rows;
}

/**
 * PURE. Which matches still lack their complete stat rows.
 * @param withRows  the match ids that have them
 */
export function statsGateFrom(matchIds = [], withRows = []) {
  const have = new Set(withRows.map(Number));
  const missing = [...new Set(matchIds.map(Number))].filter((id) => !have.has(id));
  return { ok: missing.length === 0, missing };
}

/**
 * THE SETTLE'S STATS GATE. Baseball has none beyond its series. College
 * football settles only on CFBD rows, never on BDL's live lines (no fumbles):
 * every round match must have at least one cfb_player_game_stats row.
 */
export async function statsReady(sport = 'mlb', matchIds = []) {
  const spec = runSport(sport);
  if (!spec.statsGate) return { ok: true, missing: [] };
  const ids = [...new Set(numbersOf(matchIds ?? []))];
  if (!ids.length) return { ok: false, missing: [] };
  const rows = await sql`
    SELECT DISTINCT match_id FROM cfb_player_game_stats WHERE match_id = ANY(${ids})`;
  return statsGateFrom(ids, rows.map((r) => r.match_id));
}

export { CFB_COLS };
