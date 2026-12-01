// lib/run/footballPool.js - the CFP pool: who is pickable this round.
//
// poolFor(contest) (lib/run/pool.js) dispatches here for sport 'cfb' (cfbPool)
// and 'nfl' (nflPool). The contract it returns (lib/run/sports.js):
//
//   { builtAt, byClub: { [teamId]: [row] }, incomplete }
//   row = { playerId (players.id as a string), name, short, position, kind (=position),
//           teamId, team, ppg, games, depth, group, seed, opponent, matchId,
//           nextKickoff, status, statusNote, blocked }
//
// WHO IS IN IT: every QB / RB / WR / TE rostered at a club ALIVE in the round
// (a bye club is on the board, dimmed, but not pickable, so it is not here) who
// has an offensive game on the books this season - capped per club and position
// (POOL_CAPS) so depth is there (backup QB, RB3, WR4+, TE) without the panel
// being a roster dump. Round 1 is seeds 5-12 only; seeds 1-4 enter at the
// quarterfinal because that is when the board stops marking them bye.
//
// WHERE PPG COMES FROM: cfb_player_game_stats (078), summed per player over the
// contest's season and scored through the Weekly's own PPR table
// (football.js footballLineScore -> fantasyPoints). Not 077's season rows: they
// carry no games column (so no per-game average) and the CFBD season import
// lags the games (PROD, 30 Nov: 0 season rows for 2026, 61,610 game rows).
// POSITION is players.position (the 076 roster), else 077's position.
//
// THE POOL STAYS LIGHT. Three queries, no per-player work. The last-5 and the
// season tiles are playerCardFor(), asked for one player when his card opens.
// NOTHING IS CACHED ONTO THE CONTEST: status is an admin write and a kickoff
// moves, and a cached pool would serve yesterday's "OUT".

import { sql as defaultSql } from '../db.js';
import { runSport } from './sports.js';
import { cfbStatLine, nflStatLine, nflLineScore, footballLineScore, footballLineText, positionOf } from './football.js';
import { fantasyPoints } from '../fantasy/scoring.js';
import { statusFor, isBlocking } from './status.js';
import { selectSeason } from './footballLast5.js';
import { availabilityOf } from './footballAvailability.js';

export const POOL_POSITIONS = Object.freeze(['QB', 'RB', 'WR', 'TE']);
/** Per club, per position: how deep the pool goes (by PPG). */
export const POOL_CAPS = Object.freeze({ QB: 3, RB: 5, WR: 8, TE: 4 });
/** "What a reader sees first" (and all the house files from): the top N of each position per club. */
export const FIRST_CUT = Object.freeze({ QB: 2, RB: 3, WR: 4, TE: 2 });

const shortName = (full) => {
  const parts = String(full ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
};
const r1 = (v) => Math.round(v * 10) / 10;

/** A summed-stat row (column names of 078) -> total PPR points. */
export const pprOf = (r) => footballLineScore(null, r);

/**
 * PURE. Which clubs are pickable: on the board, not on a bye, and - round 1 -
 * only the seeds that play it (the spec's byeSeeds; a bad board that lists a
 * bye seed as playing still does not put him in the pool). The sport is the
 * contest's own; a contest with none is the CFP's.
 */
export function aliveClubs(contest) {
  const spec = runSport(contest?.sport ?? 'cfb');
  const round = contest?.meta?.round ?? null;
  const byeSeeds = new Set(spec.byeSeeds[round] ?? []);
  return (contest?.board ?? []).filter((c) => !c.bye && !(c.seed != null && byeSeeds.has(Number(c.seed))));
}

/**
 * PURE. Rows for one club from its players' summed lines, ranked within position.
 * @param players [{ id, full_name, pos, games, ...summed 078 columns }]
 */
export function clubPoolRows(players, club, { gameBy = new Map(), statusBy = new Map(), score = pprOf } = {}) {
  const game = gameBy.get(String(club.teamId)) ?? null;
  const out = [];
  for (const pos of POOL_POSITIONS) {
    const rows = players
      .filter((p) => positionOf({ position: p.pos }) === pos && Number(p.games) > 0)
      .map((p) => ({ p, ppg: r1(score(p) / Number(p.games)) }))
      .sort((a, b) => b.ppg - a.ppg || Number(b.p.games) - Number(a.p.games) || String(a.p.full_name).localeCompare(String(b.p.full_name)))
      .slice(0, POOL_CAPS[pos]);
    rows.forEach(({ p, ppg }, i) => {
      const st = statusBy.get(String(p.id)) ?? null;
      out.push({
        playerId: String(p.id), name: p.full_name, short: shortName(p.full_name),
        position: pos, kind: pos,
        teamId: club.teamId, team: club.abbr,
        ppg, games: Number(p.games),
        depth: i + 1,
        group: i + 1 <= FIRST_CUT[pos] ? 'lead' : 'depth',
        seed: club.seed ?? null,
        opponent: club.opponent ?? null,
        matchId: game ? String(game.id) : null,
        nextKickoff: game?.kickoff_at ? new Date(game.kickoff_at).toISOString() : null,
        status: st?.status ?? 'active',
        statusNote: st?.note ?? null,
        blocked: isBlocking(st?.status),
      });
    });
  }
  return out;
}


export async function cfbPool(contest, { sql = defaultSql } = {}) {
  const clubs = aliveClubs(contest);
  const teamIds = clubs.map((c) => Number(c.teamId));
  const byClub = {};
  for (const c of clubs) byClub[String(c.teamId)] = [];
  if (!teamIds.length) return { builtAt: new Date().toISOString(), byClub, incomplete: true };

  // One row per player: his summed offensive games this season. "Offensive game"
  // = a row with a pass, rush, catch or lost fumble; a defender's tackle row is not one.
  const players = await sql`
    SELECT p.id, p.full_name, p.current_team_id AS team_id,
           COALESCE(p.position, ss.position) AS pos,
           g.games, g.pass_cmp, g.pass_att, g.pass_yds, g.pass_td, g.pass_int,
           g.rush_car, g.rush_yds, g.rush_td, g.rec, g.rec_yds, g.rec_td, g.fum_lost
      FROM players p
      JOIN (SELECT player_id, count(*)::int games,
                   sum(COALESCE(pass_cmp,0))::int pass_cmp, sum(COALESCE(pass_att,0))::int pass_att,
                   sum(COALESCE(pass_yds,0))::int pass_yds, sum(COALESCE(pass_td,0))::int pass_td,
                   sum(COALESCE(pass_int,0))::int pass_int, sum(COALESCE(rush_car,0))::int rush_car,
                   sum(COALESCE(rush_yds,0))::int rush_yds, sum(COALESCE(rush_td,0))::int rush_td,
                   sum(COALESCE(rec,0))::int rec, sum(COALESCE(rec_yds,0))::int rec_yds,
                   sum(COALESCE(rec_td,0))::int rec_td, sum(COALESCE(fum_lost,0))::int fum_lost
              FROM cfb_player_game_stats
             WHERE season = ${contest.season_year}
               AND (COALESCE(pass_att,0) > 0 OR COALESCE(pass_yds,0) <> 0 OR COALESCE(rush_car,0) > 0
                    OR COALESCE(rec,0) > 0 OR COALESCE(fum_lost,0) > 0)
             GROUP BY player_id) g ON g.player_id = p.id
      LEFT JOIN cfb_player_season_stats ss ON ss.player_id = p.id AND ss.season = ${contest.season_year}
     WHERE p.current_team_id = ANY(${teamIds})`;

  const matchIds = contest?.meta?.matchIds ?? [];
  const games = matchIds.length ? await sql`
    SELECT id, status, kickoff_at, home_team_id, away_team_id FROM matches
     WHERE id = ANY(${matchIds}) ORDER BY kickoff_at ASC` : [];
  const gameBy = new Map();
  for (const m of games) {
    for (const t of [m.home_team_id, m.away_team_id]) {
      if (t != null && !gameBy.has(String(t))) gameBy.set(String(t), m);   // earliest = this round's one game
    }
  }

  const statusBy = await statusFor('cfb', players.map((p) => p.id), { sql });

  let empty = 0;
  for (const c of clubs) {
    const mine = players.filter((p) => Number(p.team_id) === Number(c.teamId));
    byClub[String(c.teamId)] = clubPoolRows(mine, c, { gameBy, statusBy });
    if (!byClub[String(c.teamId)].length) empty += 1;
  }
  await attachAvailability(sql, 'cfb', contest.season_year, byClub);
  return { builtAt: new Date().toISOString(), byClub, incomplete: empty > 0 };
}

/**
 * THE NFL POOL. Same contract as cfbPool, same row shape, from the NFL's own
 * data: nfl_players (position, club) + nfl_player_game_stats (the Weekly's
 * table), summed over this season's regular-season AND postseason games and
 * scored with the Weekly's call (nflStatLine -> fantasyPoints 'ppr').
 *
 * playerId IS players.id, not nfl_players.id: player_status keys on players(id)
 * (migration 156), and the player pages are players rows. A player is reached
 * through the BDL id both tables carry
 * (players.external_ids->>'bdl_player_id' = nfl_players.bdl_player_id); an
 * nfl_players row with no players row cannot be picked here (the inner join),
 * for the same reason lib/run/lines.js drops his box row - no guessed identity.
 *
 * "Offensive game" = a stat row with a pass attempt, rush, catch or lost fumble.
 */
export async function nflPool(contest, { sql = defaultSql } = {}) {
  const clubs = aliveClubs({ ...contest, sport: 'nfl' });
  const teamIds = clubs.map((c) => Number(c.teamId));
  const byClub = {};
  for (const c of clubs) byClub[String(c.teamId)] = [];
  if (!teamIds.length) return { builtAt: new Date().toISOString(), byClub, incomplete: true };

  const players = await sql`
    SELECT p.id, np.full_name, np.team_id, np.position AS pos,
           g.games, g.pass_cmp, g.pass_att, g.pass_yds, g.pass_td, g.pass_int,
           g.rush_att, g.rush_yds, g.rush_td, g.tgt, g.rec, g.rec_yds, g.rec_td, g.fumbles_lost
      FROM nfl_players np
      JOIN players p ON p.external_ids->>'bdl_player_id' = np.bdl_player_id::text
      JOIN (SELECT s.nfl_player_id, count(*)::int games,
                   sum(COALESCE(s.pass_cmp,0))::int pass_cmp, sum(COALESCE(s.pass_att,0))::int pass_att,
                   sum(COALESCE(s.pass_yds,0))::int pass_yds, sum(COALESCE(s.pass_td,0))::int pass_td,
                   sum(COALESCE(s.pass_int,0))::int pass_int, sum(COALESCE(s.rush_att,0))::int rush_att,
                   sum(COALESCE(s.rush_yds,0))::int rush_yds, sum(COALESCE(s.rush_td,0))::int rush_td,
                   sum(COALESCE(s.tgt,0))::int tgt, sum(COALESCE(s.rec,0))::int rec,
                   sum(COALESCE(s.rec_yds,0))::int rec_yds, sum(COALESCE(s.rec_td,0))::int rec_td,
                   sum(COALESCE(s.fumbles_lost,0))::int fumbles_lost
              FROM nfl_player_game_stats s
              JOIN matches m ON m.id = s.match_id
              JOIN leagues l ON l.id = m.league_id AND l.slug = 'nfl'
             WHERE m.season_year = ${contest.season_year} AND m.season_phase IN ('REG', 'POST')
               AND (COALESCE(s.pass_att,0) > 0 OR COALESCE(s.rush_att,0) > 0
                    OR COALESCE(s.rec,0) > 0 OR COALESCE(s.fumbles_lost,0) > 0)
             GROUP BY s.nfl_player_id) g ON g.nfl_player_id = np.id
     WHERE np.team_id = ANY(${teamIds}) AND NOT np.is_team_defense
       AND np.position IN ('QB', 'RB', 'WR', 'TE')`;

  const matchIds = contest?.meta?.matchIds ?? [];
  const games = matchIds.length ? await sql`
    SELECT id, status, kickoff_at, home_team_id, away_team_id FROM matches
     WHERE id = ANY(${matchIds}) ORDER BY kickoff_at ASC` : [];
  const gameBy = new Map();
  for (const m of games) {
    for (const t of [m.home_team_id, m.away_team_id]) {
      if (t != null && !gameBy.has(String(t))) gameBy.set(String(t), m);   // earliest = this round's one game
    }
  }

  const statusBy = await statusFor('nfl', players.map((p) => p.id), { sql });
  const score = (r) => fantasyPoints(nflStatLine(r), 'ppr');

  let empty = 0;
  for (const c of clubs) {
    const mine = players.filter((p) => Number(p.team_id) === Number(c.teamId));
    byClub[String(c.teamId)] = clubPoolRows(mine, c, { gameBy, statusBy, score });
    if (!byClub[String(c.teamId)].length) empty += 1;
  }
  await attachAvailability(sql, 'nfl', contest.season_year, byClub);
  return { builtAt: new Date().toISOString(), byClub, incomplete: empty > 0 };
}

/**
 * PURE. A pool -> the panel's cut: the same pool with the rows a reader sees
 * first marked group 'lead' (top FIRST_CUT of each position per club) and the
 * rest 'depth'. Order within a club: position (QB, RB, WR, TE), then PPG.
 */
export function footballPanel(pool) {
  if (!pool?.byClub) return { pool };
  const byClub = {};
  for (const [k, rows] of Object.entries(pool.byClub)) {
    byClub[k] = (rows ?? []).map((r) => ({ ...r, group: r.depth <= (FIRST_CUT[r.position] ?? 0) ? 'lead' : 'depth' }));
  }
  return { pool: { ...pool, byClub } };
}

/**
 * THE SEASON LOGS, for many players in a handful of queries: Map playerId -> his TEAM's completed games
 * this season with box rows, newest first, each with his line or DNP (footballLast5.js selectSeason).
 * The card slices it (last 5 / season / availability); the pool rows carry the availability.
 * @param entries [{ pid, teamId }]  players.id and the club he is on now
 */
export async function seasonLogs(sql, sport, season, entries = []) {
  const out = new Map();
  const mine = entries.filter((e) => e.teamId != null && Number.isInteger(Number(e.pid)));
  if (!mine.length) return out;
  const teamIds = [...new Set(mine.map((e) => Number(e.teamId)))];
  const pids = [...new Set(mine.map((e) => Number(e.pid)))];
  const nfl = sport === 'nfl';
  const matches = nfl ? await sql`
    SELECT m.id, m.status, m.kickoff_at, m.home_team_id, m.away_team_id,
           ht.abbreviation AS home_abbr, at.abbreviation AS away_abbr, ht.short_name AS home_name, at.short_name AS away_name
      FROM matches m
      JOIN leagues l ON l.id = m.league_id AND l.slug = 'nfl'
      LEFT JOIN teams ht ON ht.id = m.home_team_id
      LEFT JOIN teams at ON at.id = m.away_team_id
     WHERE m.season_year = ${season} AND m.season_phase IN ('REG', 'POST') AND m.status = 'final'
       AND (m.home_team_id = ANY(${teamIds}) OR m.away_team_id = ANY(${teamIds}))` : await sql`
    SELECT m.id, m.status, m.kickoff_at, m.home_team_id, m.away_team_id,
           ht.abbreviation AS home_abbr, at.abbreviation AS away_abbr, ht.short_name AS home_name, at.short_name AS away_name
      FROM matches m
      LEFT JOIN teams ht ON ht.id = m.home_team_id
      LEFT JOIN teams at ON at.id = m.away_team_id
     WHERE m.season_year = ${season} AND m.status = 'final'
       AND (m.home_team_id = ANY(${teamIds}) OR m.away_team_id = ANY(${teamIds}))`;
  const ids = matches.map((m) => Number(m.id));
  if (!ids.length) { for (const pid of pids) out.set(String(pid), []); return out; }
  const byPlayer = (rows, key) => {
    const m = new Map();
    for (const r of rows) { const k = String(r[key]); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    return m;
  };
  if (nfl) {
    const [xref, boxIds] = await Promise.all([
      sql`SELECT p.id AS pid, np.id AS nfl_id FROM nfl_players np
            JOIN players p ON p.external_ids->>'bdl_player_id' = np.bdl_player_id::text
           WHERE p.id = ANY(${pids})`,
      sql`SELECT DISTINCT match_id FROM nfl_player_game_stats WHERE match_id = ANY(${ids})`,
    ]);
    const nflIds = xref.map((r) => r.nfl_id);
    const rows = nflIds.length ? await sql`
      SELECT nfl_player_id, match_id, pass_cmp, pass_att, pass_yds, pass_td, pass_int, rush_att, rush_yds, rush_td,
             tgt, rec, rec_yds, rec_td, fumbles_lost
        FROM nfl_player_game_stats WHERE nfl_player_id = ANY(${nflIds}) AND match_id = ANY(${ids})` : [];
    const rowsBy = byPlayer(rows, 'nfl_player_id');
    const nflOf = new Map(xref.map((r) => [String(r.pid), r.nfl_id]));
    for (const e of mine) {
      out.set(String(e.pid), selectSeason({
        sport: 'nfl', teamId: e.teamId, matches, nflMatchIds: boxIds.map((r) => r.match_id),
        nflRows: rowsBy.get(String(nflOf.get(String(e.pid)))) ?? [],
      }));
    }
    return out;
  }
  const [cfbdIds, liveIds, cfbdRows, liveRows] = await Promise.all([
    sql`SELECT DISTINCT match_id FROM cfb_player_game_stats WHERE match_id = ANY(${ids})`,
    sql`SELECT DISTINCT match_id FROM cfb_live_player_lines WHERE match_id = ANY(${ids})`,
    sql`SELECT player_id, match_id, pass_cmp, pass_att, pass_yds, pass_td, pass_int, rush_car, rush_yds, rush_td,
               rec, rec_yds, rec_td, fum_lost
          FROM cfb_player_game_stats WHERE player_id = ANY(${pids}) AND match_id = ANY(${ids})`,
    sql`SELECT p.id AS player_id, l.match_id, l.pass_cmp, l.pass_att, l.pass_yds, l.pass_td, l.pass_int, l.rush_car,
               l.rush_yds, l.rush_td, l.rec, l.rec_yds, l.rec_td
          FROM cfb_live_player_lines l
          JOIN players p ON p.external_ids->>'bdl_ncaaf' = l.bdl_player_id::text
         WHERE p.id = ANY(${pids}) AND l.match_id = ANY(${ids})`,
  ]);
  const cfbdBy = byPlayer(cfbdRows, 'player_id');
  const liveBy = byPlayer(liveRows, 'player_id');
  for (const e of mine) {
    out.set(String(e.pid), selectSeason({
      teamId: e.teamId, matches, cfbdMatchIds: cfbdIds.map((r) => r.match_id), liveMatchIds: liveIds.map((r) => r.match_id),
      cfbdRows: cfbdBy.get(String(e.pid)) ?? [], liveRows: liveBy.get(String(e.pid)) ?? [],
    }));
  }
  return out;
}

/** Stamp every pool row with his availability (footballAvailability.js), so the pick list can warn. */
async function attachAvailability(sql, sport, season, byClub) {
  const rows = Object.values(byClub).flat();
  if (!rows.length) return;
  const logs = await seasonLogs(sql, sport, season, rows.map((r) => ({ pid: r.playerId, teamId: r.teamId })));
  for (const r of rows) r.availability = availabilityOf(logs.get(String(r.playerId)) ?? []);
}

/** The card's three views of one log: last5, season (the whole log) and the availability facts. */
function cardLog(logs, pid) {
  const season = logs.get(String(pid)) ?? [];
  return { last5: season.slice(0, 5), season, availability: availabilityOf(season) };
}

const TILES = Object.freeze({
  QB: [['pass_yds', 'Pass YDS'], ['pass_td', 'Pass TD'], ['pass_int', 'INT'], ['rush_yds', 'Rush YDS']],
  RB: [['rush_yds', 'Rush YDS'], ['rush_td', 'Rush TD'], ['rec', 'Rec'], ['rec_yds', 'Rec YDS']],
  WR: [['rec', 'Rec'], ['rec_yds', 'Rec YDS'], ['rec_td', 'Rec TD'], ['rush_yds', 'Rush YDS']],
  TE: [['rec', 'Rec'], ['rec_yds', 'Rec YDS'], ['rec_td', 'Rec TD'], ['rush_yds', 'Rush YDS']],
});

/**
 * The player card's data, for ONE player: the last five games and the season tiles.
 *   { playerId, name, position, team: { id, abbr }, status, statusNote, games, ppg,
 *     tiles: [{ key, label, value }],        // PPR avg and GP first, then the position's stats
 *     last5: [{ matchId, kickoffAt, home, opponent, source, dnp, points, line }] }  // his TEAM's last five completed games, newest first (footballLast5.js)
 * null when the player is unknown. Offensive games only, like the pool's PPG.
 */
export async function playerCardFor(sport, playerId, season, { sql = defaultSql } = {}) {
  if (sport === 'nfl') return nflPlayerCard(playerId, season, { sql });
  if (sport !== 'cfb') throw new Error(`playerCardFor: no card for '${sport}'`);
  const pid = Number(playerId);
  if (!Number.isInteger(pid)) return null;
  const [p] = await sql`
    SELECT p.id, p.full_name, p.current_team_id AS team_id, t.abbreviation AS abbr,
           COALESCE(p.position, ss.position) AS pos
      FROM players p
      LEFT JOIN teams t ON t.id = p.current_team_id
      LEFT JOIN cfb_player_season_stats ss ON ss.player_id = p.id AND ss.season = ${season}
     WHERE p.id = ${pid}`;
  if (!p) return null;
  const rows = await sql`
    SELECT g.match_id, g.week, g.opponent, g.result, m.kickoff_at,
           g.pass_cmp, g.pass_att, g.pass_yds, g.pass_td, g.pass_int,
           g.rush_car, g.rush_yds, g.rush_td, g.rec, g.rec_yds, g.rec_td, g.fum_lost
      FROM cfb_player_game_stats g
      LEFT JOIN matches m ON m.id = g.match_id
     WHERE g.player_id = ${pid} AND g.season = ${season}
       AND (COALESCE(g.pass_att,0) > 0 OR COALESCE(g.pass_yds,0) <> 0 OR COALESCE(g.rush_car,0) > 0
            OR COALESCE(g.rec,0) > 0 OR COALESCE(g.fum_lost,0) > 0)
     ORDER BY m.kickoff_at DESC NULLS LAST, g.week DESC NULLS LAST`;
  const pos = positionOf({ position: p.pos });
  const tot = {};
  for (const r of rows) for (const k of Object.keys(r)) if (typeof r[k] === 'number') tot[k] = (tot[k] ?? 0) + r[k];
  const games = rows.length;
  const ppg = games ? r1(fantasyPoints(cfbStatLine(tot), 'ppr') / games) : null;
  const st = (await statusFor('cfb', [pid], { sql })).get(String(pid)) ?? null;
  const lg = cardLog(await seasonLogs(sql, 'cfb', season, [{ pid, teamId: p.team_id }]), pid);
  const gp = lg.availability.total > 0 ? lg.availability : null;   // team games when the log has them
  const spec = TILES[pos] ?? TILES.WR;
  return {
    playerId: String(p.id), name: p.full_name, position: pos,
    team: { id: p.team_id, abbr: p.abbr ?? null },
    status: st?.status ?? 'active', statusNote: st?.note ?? null,
    games, ppg,
    tiles: [
      { key: 'ppg', label: 'PPR / G', value: ppg == null ? null : ppg.toFixed(1) },
      { key: 'gp', label: 'GP', value: String(gp ? gp.played : games), sub: gp ? `of ${gp.total} team games` : null },
      ...spec.map(([key, label]) => ({ key, label, value: String(tot[key] ?? 0) })),
    ],
    ...lg,
  };
}

/**
 * The NFL card: the same shape as the CFP's, from nfl_player_game_stats. The
 * opponent reads "BUF" at home and "@BUF" away (the Weekly's oppFor), the
 * result "W 27-20" from the player's side.
 */
async function nflPlayerCard(playerId, season, { sql = defaultSql } = {}) {
  const pid = Number(playerId);
  if (!Number.isInteger(pid)) return null;
  const [p] = await sql`
    SELECT p.id, np.id AS nfl_id, np.full_name, np.team_id, np.position AS pos, t.abbreviation AS abbr
      FROM players p
      JOIN nfl_players np ON np.bdl_player_id::text = p.external_ids->>'bdl_player_id'
      LEFT JOIN teams t ON t.id = np.team_id
     WHERE p.id = ${pid}`;
  if (!p) return null;
  const rows = await sql`
    SELECT s.match_id, m.week, m.kickoff_at, m.home_team_id, m.home_score, m.away_score, m.status,
           s.team_id, ha.abbreviation AS home_abbr, aa.abbreviation AS away_abbr,
           s.pass_cmp, s.pass_att, s.pass_yds, s.pass_td, s.pass_int,
           s.rush_att, s.rush_yds, s.rush_td, s.tgt, s.rec, s.rec_yds, s.rec_td, s.fumbles_lost
      FROM nfl_player_game_stats s
      JOIN matches m ON m.id = s.match_id
      JOIN leagues l ON l.id = m.league_id AND l.slug = 'nfl'
      LEFT JOIN teams ha ON ha.id = m.home_team_id
      LEFT JOIN teams aa ON aa.id = m.away_team_id
     WHERE s.nfl_player_id = ${p.nfl_id} AND m.season_year = ${season} AND m.season_phase IN ('REG', 'POST')
       AND (COALESCE(s.pass_att,0) > 0 OR COALESCE(s.rush_att,0) > 0
            OR COALESCE(s.rec,0) > 0 OR COALESCE(s.fumbles_lost,0) > 0)
     ORDER BY m.kickoff_at DESC NULLS LAST`;
  const pos = positionOf({ position: p.pos });
  const tot = {};
  for (const r of rows) for (const k of Object.keys(r)) if (typeof r[k] === 'number') tot[k] = (tot[k] ?? 0) + r[k];
  const games = rows.length;
  const ppg = games ? r1(fantasyPoints(nflStatLine(tot), 'ppr') / games) : null;
  const st = (await statusFor('nfl', [pid], { sql })).get(String(pid)) ?? null;
  const lg = cardLog(await seasonLogs(sql, 'nfl', season, [{ pid, teamId: p.team_id }]), pid);
  const gp = lg.availability.total > 0 ? lg.availability : null;   // team games when the log has them
  const spec = TILES[pos] ?? TILES.WR;
  return {
    playerId: String(p.id), name: p.full_name, position: pos,
    team: { id: p.team_id, abbr: p.abbr ?? null },
    status: st?.status ?? 'active', statusNote: st?.note ?? null,
    games, ppg,
    tiles: [
      { key: 'ppg', label: 'PPR / G', value: ppg == null ? null : ppg.toFixed(1) },
      { key: 'gp', label: 'GP', value: String(gp ? gp.played : games), sub: gp ? `of ${gp.total} team games` : null },
      ...spec.map(([key, label]) => ({ key, label, value: String(tot[key] ?? 0) })),
    ],
    ...lg,
  };
}
