// lib/run/footballLast5.js - the player card's LAST 5 GAMES, PURE.
//
// THE SEASON TAB is the same selection without the cap (selectSeason). A COMPLETED TEAM GAME WITH BOX
// ROWS BUT NO LINE FOR HIM IS DNP: the selection never keys off HIS rows (a player-keyed list showed
// Toney five October games for a team that had played four more since).
//
// THE LAST FIVE ARE HIS TEAM'S, not his own box rows: the team's last five
// COMPLETED games (status final) that have box rows, newest first. A game the
// team played and he has no offensive line in is "DNP" (points null), so a
// reader sees the gap instead of a quietly different five games.
//
// SOURCE PER GAME is lines.js cfbSourceFor (CFBD once final and CFBD has the
// game, else BDL's live lines) - the choice the round's scorer makes, not a
// second one. "Has box rows" means the chosen source holds any row for the game.
//
//   selectLast5({ teamId, matches, cfbdMatchIds, liveMatchIds, cfbdRows, liveRows, cap })
//     matches       [{ id, status, kickoff_at, home_team_id, away_team_id, home_abbr, away_abbr, home_name, away_name }]
//     cfbdMatchIds  match ids with ANY cfb_player_game_stats row (all players)
//     liveMatchIds  match ids with ANY cfb_live_player_lines row
//     cfbdRows / liveRows   THIS player's rows, keyed by match_id (live rows already mapped to him)
//   NFL (sport 'nfl'): BDL only - no CFBD, no source choice. nflMatchIds / nflRows play the part of
//     the box-row set and his rows (nfl_player_game_stats); source is 'nfl'.
//   -> [{ matchId, kickoffAt, home, opponent, source, dnp, points, line }]

import { cfbSourceFor } from './lines.js';
import { footballLineScore, nflLineScore, footballLineText } from './football.js';

const n = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const hasOffense = (r) => n(r.pass_att) > 0 || n(r.pass_yds) !== 0 || n(r.rush_car ?? r.rush_att) > 0 || n(r.rush_yds) !== 0
  || n(r.rec) > 0 || n(r.rec_yds) !== 0 || n(r.fum_lost ?? r.fumbles_lost) > 0;

export const LAST5_CAP = 5;

/**
 * THE OPPONENT IS ALWAYS AN ABBREVIATION. 105 FCS clubs have none on file yet (the fill is queued),
 * so a club without one reads as its initials ("Florida A&M" -> FAM) or its first four letters
 * ("Citadel" -> CITA) rather than "null" or a full name.
 */
export function abbrOrFallback(abbr, name) {
  if (abbr) return String(abbr);
  const words = String(name ?? '').replace(/[^A-Za-z ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  return (words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 4) : words[0].slice(0, 4)).toUpperCase();
}
/** Every completed team game this season: the card's Season tab and the availability rule's input. */
export const selectSeason = (o = {}) => selectLast5({ ...o, cap: Infinity });

export function selectLast5({
  sport = 'cfb', teamId, matches = [], cfbdMatchIds = [], liveMatchIds = [], cfbdRows = [], liveRows = [],
  nflMatchIds = [], nflRows = [], cap = LAST5_CAP,
} = {}) {
  const nfl = sport === 'nfl';
  const withNfl = new Set([...nflMatchIds].map(Number));
  const mineNfl = new Map(nflRows.map((r) => [Number(r.match_id), r]));
  const tid = String(teamId);
  const withCfbd = new Set([...cfbdMatchIds].map(Number));
  const withLive = new Set([...liveMatchIds].map(Number));
  const mine = new Map(cfbdRows.map((r) => [Number(r.match_id), r]));
  const mineLive = new Map(liveRows.map((r) => [Number(r.match_id), r]));
  const time = (m) => { const t = new Date(m.kickoff_at).getTime(); return Number.isFinite(t) ? t : 0; };
  const out = [];
  const played = matches
    .filter((m) => m.status === 'final' && (String(m.home_team_id) === tid || String(m.away_team_id) === tid))
    .sort((a, b) => (time(b) - time(a)) || (Number(b.id) - Number(a.id)));
  for (const m of played) {
    const source = nfl ? 'nfl' : cfbSourceFor(m, withCfbd);
    if (nfl ? !withNfl.has(Number(m.id)) : !(source === 'cfbd' || withLive.has(Number(m.id)))) continue;   // no box rows for the game at all
    const home = String(m.home_team_id) === tid;
    const row = (nfl ? mineNfl : source === 'cfbd' ? mine : mineLive).get(Number(m.id));
    const played5 = Boolean(row) && hasOffense(row);
    out.push({
      matchId: String(m.id),
      kickoffAt: m.kickoff_at ? new Date(m.kickoff_at).toISOString() : null,
      home, opponent: home ? abbrOrFallback(m.away_abbr, m.away_name) : abbrOrFallback(m.home_abbr, m.home_name),
      source, dnp: !played5,
      points: played5 ? (nfl ? nflLineScore(null, row) : footballLineScore(null, row)) : null,
      line: played5 ? footballLineText(null, [row]) : null,
    });
    if (out.length >= cap) break;
  }
  return out;
}
