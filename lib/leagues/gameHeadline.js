// lib/leagues/gameHeadline.js - NAME THE GAME, LOUDLY (join-roundtrip, 6 Dec). PURE.
//
// The receipt: a friend opened a Run CFP league's invite, signed up, made a CFB
// Pick'em entry and never joined - the invite never said WHICH game he was being
// asked to play. A league that plays The Run now says so in one big line on
// /j/<key> and on the screen a join lands on, with the one next step:
//
//   THE RUN · CFP
//   Pick 6 players each round          [ Set your six ] -> /run/cfp/pick
//
// After a join the reader lands on Your six (`${base}?joined=<id>`), not the
// board: the board is empty until they have a six.
//
// Only The Run's football games have a headline today. Any other league gets
// null, and its page renders as it did.

import { screenOf, isFootballSport } from '../run/footballScreens.js';
import { runSport } from '../run/sports.js';
import { bracketCfpOn } from '../bracketGame/flag.js';
import { runCfpOn } from '../run/cfpFlag.js';
import { runNflOn } from '../run/nflFlag.js';

/** A crew by the same rule as lib/leagues/scope.js: scope 'crew', or no scope and a Daily game row (pre-scope crews). */
export const isCrewLeague = (scope, games = []) => scope === 'crew'
  || (scope == null && (games ?? []).some((r) => r?.game_type === 'daily'));

/** The league's Run football game row ({ game_type: 'run', sport }), or null. */
export function runGameOf(games = []) {
  return (games ?? []).find((r) => r?.game_type === 'run' && isFootballSport(r?.sport)) ?? null;
}

const WORD = Object.freeze({ 5: 'five', 6: 'six', 7: 'seven' });

/**
 * games: player_league_games rows. -> { sport, title, line, cta, pickHref, homeHref } | null
 */
export function gameHeadline(games = []) {
  const g = runGameOf(games);
  if (!g) return null;
  const sc = screenOf(g.sport);
  const n = runSport(g.sport).slots.length;
  return {
    sport: g.sport,
    title: sc.eyebrow,
    line: `Pick ${n} players each round`,
    cta: `Set your ${WORD[n] ?? n}`,
    pickHref: `${sc.base}/pick`,
    homeHref: sc.base,
  };
}

/**
 * Where a join lands: for a Run league, ITS JOIN STEP (`${base}/join?league=<id>`, join-first Part B, 8 Dec: "Add my
 * six" / "Pick a different six" and the Sportsvyn opt-in - the page sends the reader to Your six with the joined banner
 * while migration 162 is not on); for a league that plays THE BRACKET (a (bracket, cfb) row,
 * no Run) its pick-a-bracket step, /bracket/cfp/join?league=<id> (join-first, 9 Dec: a league join never enters a
 * bracket by itself - the member picks one, and says yes or no to the Sportsvyn contest); else null (the league
 * home). The bracket step only while BRACKET_CFP is on: off, that page is a 404.
 */
export function joinedHref(leagueId, games = [], env = process.env, { crew = false } = {}) {
  const h = gameHeadline(games);
  if (h) return `${h.homeHref}/join?league=${encodeURIComponent(String(leagueId))}`;
  // A CREW plays every game, The Run included (lib/leagues/scope.js): its invite lands on the live football Run's join
  // step too ("Add my six" / "Pick a different six"), join-first Part B. CFP first, while it is on; else the NFL Run.
  if (crew) {
    const sport = runCfpOn(env) ? 'cfb' : runNflOn(env) ? 'nfl' : null;
    if (sport) return `${screenOf(sport).base}/join?league=${encodeURIComponent(String(leagueId))}`;
  }
  const bracket = (games ?? []).some((r) => r?.game_type === 'bracket' && (r?.sport == null || r?.sport === 'cfb'));
  if (bracket && bracketCfpOn(env)) return `/bracket/cfp/join?league=${encodeURIComponent(String(leagueId))}`;
  return null;
}

/** The ?joined= league among the reader's leagues on this board, or null. Never trusts the id alone. */
export function joinedLeague(raw, leagues = []) {
  const id = Number(Array.isArray(raw) ? raw[0] : raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return (leagues ?? []).find((l) => Number(l?.id) === id) ?? null;
}
