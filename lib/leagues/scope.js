// lib/leagues/scope.js - LEAGUE vs CREW, and which boards a league shows on. PURE.
//
// THE RULING (Derik, 5 Dec): a LEAGUE is one game - it shows only on the boards
// of its own games (a multi-game league on each of its own games' boards). A
// CREW is every game - it shows on every board, and on each board it ranks only
// the members WITH AN ENTRY in that game (board rows are built from entries, so
// a member with none is never a row).
//
// ONE RULE, ONE PLACE: every board's chip row and ?league= pick goes through
// boardLeagues() (lib/leagues/boardScope.js wraps it with the reader's leagues).
//
// player_leagues.scope (migration 157) may not exist on PROD yet when this code
// deploys, so the column is read as to_jsonb(l)->>'scope' and a NULL scope is
// resolved here: a league that plays The Daily is a crew (the 157 backfill),
// everything else is a league.

/** The (game_type, sport) rows of a league. `gameRows` is the full pair list; `games` (keys only) is the older shape. */
function rowsOf(l) {
  if (Array.isArray(l?.gameRows)) return l.gameRows;
  return (l?.games ?? []).map((g) => (typeof g === 'string' ? { game_type: g, sport: null } : g));
}

/** @returns {'league'|'crew'} */
export function leagueScope(l) {
  if (l?.scope === 'league' || l?.scope === 'crew') return l.scope;
  return rowsOf(l).some((g) => g.game_type === 'daily') ? 'crew' : 'league';
}

export const isCrew = (l) => leagueScope(l) === 'crew';

/** Does a league's own game list include this board's (game, sport)? A row or board with no sport matches any. */
export function playsGame(l, game, sport = null) {
  const has = (gm, sp) => rowsOf(l).some((g) => g.game_type === gm && (g.sport == null || sp == null || g.sport === sp));
  if (has(game, sport)) return true;
  // ONE ALIAS RULE: a league that plays one of these also plays this one.
  return (GAME_ALIASES[`${game}:${sport}`] ?? []).some((a) => { const [gm, sp] = a.split(':'); return has(gm, sp); });
}

// THE BRACKET RIDES THE RUN'S LEAGUES (7 Dec): a league whose games include (run, cfb) also plays
// (bracket, cfb), so it shows on both boards. Keyed 'game:sport' -> the 'game:sport' it is an alias of.
export const GAME_ALIASES = Object.freeze({ 'bracket:cfb': Object.freeze(['run:cfb']) });

/** The leagues that may show on the board of (game, sport): every crew, plus each league that plays it. */
export function boardLeagues(leagues = [], game, sport = null) {
  return leagues.filter((l) => isCrew(l) || playsGame(l, game, sport));
}

/** A chip label: a crew says so, using the chip row's existing text styling. */
export const chipLabel = (l) => (isCrew(l) ? `${l.name} · Crew` : l.name);

/**
 * WHICH GAME SECTIONS A LEAGUE'S SETTINGS SHOW (Derik, 15 Dec): a game's section only when the league
 * itself plays that game. NO ALIAS here - GAME_ALIASES puts a Run CFP league on the bracket BOARD, but its
 * settings must not offer bracket rules for a game it does not play. A crew plays everything, so it gets
 * the bracket section. PURE.
 */
export function settingsSections(l) {
  const rows = rowsOf(l);
  const has = (gm, sp) => rows.some((g) => g.game_type === gm && (g.sport == null || g.sport === sp));
  return { bracket: isCrew(l) || has('bracket', 'cfb'), runCfp: !isCrew(l) && has('run', 'cfb') };
}

/** The read-only Run CFP block's one line. */
export const RUN_CFP_SETTINGS_LINE = 'One six per round · each player locks at kickoff · burned players are gone for the playoffs.';

/** A member's name on the settings list: display name, else @handle, else "A member". PURE. */
export function memberLabel(m) {
  const name = String(m?.name ?? '').trim();
  if (name) return name;
  return m?.handle ? `@${m.handle}` : 'A member';
}
