// lib/run/sports.js - The Run, per sport. PURE (no database): one registry
// entry per sport, and every lib/run module asks it instead of hardcoding
// baseball. design: docs/design/football-run-seam.md.
//
// ============================================================================
// THE INTERFACE (what the pool / UI / bracket builders call)
// ============================================================================
//
//   runSport(sport = 'mlb') -> spec          throws on an unknown sport
//   RUN_SPORTS                               ['mlb', 'cfb', 'nfl']
//   seasonNowFor(sport, now)                 the season a postseason belongs to
//                                            (cfb / nfl: Jan-Jun is the PREVIOUS year's
//                                            season - the CFP final in Jan 2027 is
//                                            season_year 2026; mlb: UTC year)
//                                            nfl: the Super Bowl in Feb 2027 is season 2026
//
//   spec = {
//     sport, league,               // contests.sport value; leagues.slug for matches
//     rounds,                      // round keys, week 1-4 in order
//                                  //   mlb: wild_card, division, championship, world_series
//                                  //   cfb: first_round, quarterfinal, semifinal, final
//                                  //   nfl: wild_card, divisional, conference, super_bowl
//     roundLabel, roundShort,      // { round: 'Quarterfinal' }, { round: 'QF' }
//     slots, rosterSize,           // mlb: arm1, arm2, bat1..bat7 (9)
//                                  // cfb: qb, rb, wr1, wr2, flex, flex2 (6); nfl: qb, rb, wr1, te, flex, flex2
//     slotLabel,                   // { slot: 'QB' }
//     kindOf(slot),                // mlb 'arm'|'bat'; cfb 'QB'|'RB'|'WR'|'FLEX'
//     eligible(slot, player),      // player { kind } (mlb) / { position } (cfb)
//     maxPerClub,                  // mlb 3; cfb / nfl null (no club cap)
//     dnf,                         // mlb true; cfb false (an empty slot is 0, never DNF)
//     burnOnKickoff,               // cfb: a pick burns once his club kicked off in
//                                  // that round; mlb: once committed
//     bestOf(stage), gamesInRound, // series shape; cfb best-of-1, 4/4/2/1 games
//     stageLabel,                  // bracket column heads
//     seedMax, byeSeeds,           // mlb 6, {wild_card:[1,2]}; cfb 12, {first_round:[1,2,3,4]}
//     scorer: { lineScore(slot, row), lineText(slot, rows), rulesLine },
//     houseFiles,                  // the house fills rosters at round open (mlb only today)
//     settleDays,                  // settles_at = first lock + N days (the void cutoff)
//     statsGate,                   // cfb: a round settles only once every match has
//                                  // CFBD rows; nfl: once every match has its box rows
//                                  // (lib/run/lines.js statsReady)
//   }
//
// THE DB HALF lives beside this file, not in it (this module is imported by the
// pure rules):
//   lib/run/lines.js   readRoundLines(sport, matchIds) -> [{ match_id, player_id,
//                        kickoff_at, source: 'bdl'|'cfbd'|'mlb', ...stat cols }]
//                      statsReady(sport, matchIds) -> { ok, missing: [matchId] }
//   lib/run/pool.js    poolFor(contest, { rebuild }) -> { builtAt, byClub:
//                        { [teamId]: [{ playerId, name, short, position, kind,
//                        teamId, team, ppg }] }, incomplete }
//                      mlb = runPool; cfb = lib/run/footballPool.js cfbPool;
//                      nfl = footballPool.js nflPool (players.id again, reached
//                      from nfl_players through the shared BDL id).
//                      For cfb, playerId is players.id (CFBD id space) and
//                      `position` is what eligible() reads; each row also carries
//                      seed, opponent, nextKickoff, status, depth, group.
//   lib/run/footballPool.js playerCardFor('cfb', playerId, season) -> the card's
//                        last-5 games + season tiles; footballPanel(pool) -> the
//                        'lead'/'depth' cut the house files from.
//   lib/run/create.js  ensureRunRounds(season, { sport, now }),
//                      ensureRunRound({ round, season, sport, now }),
//                      currentRunRound({ sport, now }), settledRounds(season, { sport })
//   lib/run/settle.js  settleDueRun({ sport, now }), scoreRoster(lineup, rows, clubs, { sport })
//   lib/run/entry.js   saveRunPick / clearRunPick read contests.sport off the row;
//                      runView(userId, contest) likewise
//   lib/run/board.js   runBoard(season, { sport, preview, memberIds })
//   lib/run/preview.js ensureRunPreviewDay({ sport, season, day, matchIds?, label? })
//
// A LINEUP is { [slot]: { playerId, teamId, kind, position?, name, team, at } }
// for every sport; contests.sport picks the slots it is read against.

import { slotPoints, batLine, armLine, RULES_LINE as MLB_RULES_LINE } from '../mlb/fantasyPoints.js';
import { BEST_OF as MLB_BEST_OF, SERIES_IN_ROUND as MLB_SERIES_IN_ROUND, STAGE_LABEL as MLB_STAGE_LABEL } from '../mlb/postseason.js';
import {
  FOOTBALL_SLOTS, NFL_FOOTBALL_SLOTS, FOOTBALL_SLOT_LABEL, footballKindOf, footballEligible,
  footballLineScore, footballLineText, nflLineScore, FOOTBALL_RULES_LINE,
} from './football.js';
import { STAGES as CFP_STAGES, GAMES_IN_STAGE as CFP_GAMES_IN_STAGE } from '../football/bracket.js';
import { NFL_STAGES, NFL_GAMES_IN_STAGE } from '../football/nflBracket.js';

// ---- baseball -------------------------------------------------------------

export const MLB_ARM_SLOTS = Object.freeze(['arm1', 'arm2']);
export const MLB_BAT_SLOTS = Object.freeze(['bat1', 'bat2', 'bat3', 'bat4', 'bat5', 'bat6', 'bat7']);
const MLB_SLOTS = Object.freeze([...MLB_ARM_SLOTS, ...MLB_BAT_SLOTS]);
const mlbKindOf = (s) => (MLB_ARM_SLOTS.includes(s) ? 'arm' : MLB_BAT_SLOTS.includes(s) ? 'bat' : null);

const n = (v) => (v == null || v === '' ? 0 : Number(v) || 0);

/** The mock's own sub-line: a round's worth of a bat, or of an arm. */
export function mlbLineText(slot, games) {
  if (!games.length) return null;
  if (mlbKindOf(slot) === 'arm') {
    const s = games.reduce((a, g) => ({
      outs_recorded: n(a.outs_recorded) + n(g.outs_recorded),
      strikeouts_pitched: n(a.strikeouts_pitched) + n(g.strikeouts_pitched),
      earned_runs: n(a.earned_runs) + n(g.earned_runs),
      wins: n(a.wins) + n(g.wins),
    }), {});
    return armLine(s);
  }
  const s = games.reduce((a, g) => ({
    at_bats: n(a.at_bats) + n(g.at_bats), hits: n(a.hits) + n(g.hits),
    doubles: n(a.doubles) + n(g.doubles), triples: n(a.triples) + n(g.triples),
    home_runs: n(a.home_runs) + n(g.home_runs), rbi: n(a.rbi) + n(g.rbi),
    runs: n(a.runs) + n(g.runs), walks: n(a.walks) + n(g.walks),
    stolen_bases: n(a.stolen_bases) + n(g.stolen_bases),
  }), {});
  return batLine(s);
}

const MLB = Object.freeze({
  sport: 'mlb',
  league: 'mlb',
  rounds: Object.freeze(['wild_card', 'division', 'championship', 'world_series']),
  roundLabel: Object.freeze({
    wild_card: 'Wild Card', division: 'Division', championship: 'LCS', world_series: 'World Series',
  }),
  roundShort: Object.freeze({ wild_card: 'WC', division: 'DIV', championship: 'LCS', world_series: 'WS' }),
  slots: MLB_SLOTS,
  rosterSize: MLB_SLOTS.length,
  slotLabel: Object.freeze(Object.fromEntries(MLB_SLOTS.map((s) => [s, mlbKindOf(s) === 'arm' ? 'ARM' : 'BAT']))),
  kindOf: mlbKindOf,
  eligible: (slot, player) => mlbKindOf(slot) != null && mlbKindOf(slot) === player?.kind,
  maxPerClub: 3,
  dnf: true,
  burnOnKickoff: false,
  bestOf: (stage) => MLB_BEST_OF[stage] ?? null,
  gamesInRound: MLB_SERIES_IN_ROUND,
  stageLabel: MLB_STAGE_LABEL,
  seedMax: 6,
  byeSeeds: Object.freeze({ wild_card: Object.freeze([1, 2]) }),
  scorer: Object.freeze({
    lineScore: (slot, row) => slotPoints(mlbKindOf(slot), row),
    lineText: mlbLineText,
    rulesLine: MLB_RULES_LINE,
  }),
  houseFiles: true,
  settleDays: 14,
  statsGate: false,
});

// ---- college football (the CFP) -------------------------------------------

/**
 * matches.stage values for the CFP, league 'cfb' - THE BRACKET'S OWN LIST
 * (lib/football/bracket.js STAGES, which maps CFBD's 'championship' to
 * 'final'), imported so the stager and the Run cannot disagree on a key.
 */
export const CFB_STAGES = CFP_STAGES;

const CFB = Object.freeze({
  sport: 'cfb',
  league: 'cfb',
  rounds: CFB_STAGES,
  roundLabel: Object.freeze({
    first_round: 'First Round', quarterfinal: 'Quarterfinal', semifinal: 'Semifinal', final: 'Championship',
  }),
  roundShort: Object.freeze({ first_round: 'R1', quarterfinal: 'QF', semifinal: 'SF', final: 'NC' }),
  slots: FOOTBALL_SLOTS,
  rosterSize: FOOTBALL_SLOTS.length,
  slotLabel: FOOTBALL_SLOT_LABEL,
  kindOf: footballKindOf,
  eligible: footballEligible,
  // RULED 30 Nov: no club cap for the CFP.
  maxPerClub: null,
  // An empty slot at lock scores 0. There is no DNF round: a six with nothing
  // in it settles 'short' on 0 and still ranks.
  dnf: false,
  burnOnKickoff: true,
  // ONE GAME PER CLUB PER ROUND: a "series" is best-of-1, so "every series has
  // a winner" reads "every game final with a score".
  bestOf: (stage) => (CFB_STAGES.includes(stage) ? 1 : null),
  gamesInRound: CFP_GAMES_IN_STAGE,    // 4 / 4 / 2 / 1
  stageLabel: Object.freeze({
    first_round: 'CFP First Round', quarterfinal: 'CFP Quarterfinal', semifinal: 'CFP Semifinal', final: 'CFP National Championship',
  }),
  seedMax: 12,
  // Seeds 1-4 sit the first round out and enter at the quarterfinal.
  byeSeeds: Object.freeze({ first_round: Object.freeze([1, 2, 3, 4]) }),
  scorer: Object.freeze({
    lineScore: footballLineScore,
    lineText: footballLineText,
    rulesLine: FOOTBALL_RULES_LINE,
  }),
  // The house files the CFP too: lib/house/pickRun.js reads the slots and
  // eligibility off this entry (FLEX = RB/WR/TE) and lib/house/run.js fileRun
  // cuts the football pool by position (footballPanel). Personas are house
  // accounts (users.is_house), so they never count for prizes in any sport.
  houseFiles: true,
  settleDays: 14,
  statsGate: true,
});

// ---- the NFL playoffs ------------------------------------------------------

/** matches.stage values for the NFL postseason, league 'nfl' (lib/football/nflBracket.js). */
export const NFL_ROUNDS = NFL_STAGES;

const NFL = Object.freeze({
  sport: 'nfl',
  league: 'nfl',
  rounds: NFL_ROUNDS,
  roundLabel: Object.freeze({
    wild_card: 'Wild Card', divisional: 'Divisional', conference: 'Conference Championship', super_bowl: 'Super Bowl LXI',
  }),
  // The strip reads "SB LXI".
  roundShort: Object.freeze({ wild_card: 'WC', divisional: 'DIV', conference: 'CONF', super_bowl: 'SB LXI' }),
  // QB, RB, WR, TE, FLEX, FLEX (each FLEX = RB/WR/TE): the CFP's six with its second WR a TE (3 Dec).
  slots: NFL_FOOTBALL_SLOTS,
  rosterSize: NFL_FOOTBALL_SLOTS.length,
  slotLabel: FOOTBALL_SLOT_LABEL,
  kindOf: footballKindOf,
  eligible: footballEligible,
  maxPerClub: null,
  dnf: false,
  burnOnKickoff: true,
  // ONE GAME PER CLUB PER ROUND, as the CFP.
  bestOf: (stage) => (NFL_ROUNDS.includes(stage) ? 1 : null),
  gamesInRound: NFL_GAMES_IN_STAGE,    // 6 / 4 / 2 / 1
  stageLabel: Object.freeze({
    wild_card: 'NFL Wild Card', divisional: 'NFL Divisional', conference: 'NFL Conference Championship', super_bowl: 'Super Bowl LXI',
  }),
  // Seeds 1-7 in each conference (team_records.playoff_seed, written hourly by
  // standings-nfl); the 1 seed in each conference sits the Wild Card out.
  seedMax: 7,
  byeSeeds: Object.freeze({ wild_card: Object.freeze([1]) }),
  scorer: Object.freeze({
    // THE WEEKLY'S POINTS: fantasyPoints(toStatLine(row), 'ppr') on the NFL box row.
    lineScore: nflLineScore,
    lineText: footballLineText,
    rulesLine: FOOTBALL_RULES_LINE,
  }),
  houseFiles: true,
  settleDays: 14,
  // A round settles once every match is final AND has box rows
  // (nfl_player_game_stats) - lib/run/lines.js statsReady. There is no second
  // provider to wait for: the live and the final rows are one table.
  statsGate: true,
});

const SPORTS = Object.freeze({ mlb: MLB, cfb: CFB, nfl: NFL });
export const RUN_SPORTS = Object.freeze(Object.keys(SPORTS));

/** The registry entry. Default 'mlb' so every pre-football caller is unchanged. */
export function runSport(sport = 'mlb') {
  const s = SPORTS[sport ?? 'mlb'];
  if (!s) throw new Error(`The Run: unknown sport '${sport}'`);
  return s;
}

/** The registry entry, or baseball's for a sport The Run does not know (readers
 *  that only label things, never score them). */
export const runSportOrMlb = (sport) => SPORTS[sport] ?? SPORTS.mlb;

/** The sport a contest row belongs to; a row without the column is baseball. */
export const sportOf = (contest) => contest?.sport ?? 'mlb';

/**
 * THE SEASON A POSTSEASON BELONGS TO (Risk 8). Football's January games are
 * the previous calendar year's season; baseball's postseason is in its own year.
 */
export function seasonNowFor(sport = 'mlb', now = new Date()) {
  const d = new Date(now);
  const y = d.getUTCFullYear();
  if (sport === 'mlb') return y;
  // lib/football/advance.js cfbSeasonOf's rule, exactly: Jan-Jun -> last season
  // (the NFL's Divisional round in Jan 2027 and Super Bowl LXI on 14 Feb are season 2026).
  return d.getUTCMonth() <= 5 ? y - 1 : y;
}

/** The round key for week 1-4. */
export const roundOfFor = (sport, week) => runSport(sport).rounds[Number(week) - 1] ?? null;
/** Week 1-4 for a round key. */
export const weekOfFor = (sport, round) => { const i = runSport(sport).rounds.indexOf(round); return i < 0 ? null : i + 1; };
