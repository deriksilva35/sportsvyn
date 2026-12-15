// lib/leagues/boardScope.js - ?league=<id> on a board, resolved for ONE reader.
//
// The rule every league-filtered board follows: the chips are the reader's own
// leagues THAT BELONG ON THIS BOARD (lib/leagues/scope.js boardLeagues: a crew
// everywhere, a league only on the boards of its own games), and ?league= can
// only ever pick one of them. Anything else - signed out, a guessed id, a league
// the reader is not in, a league of another game - is `missing: true`, and the
// CALLER MUST notFound() (404). A non-member never learns who is in a private
// league by putting its id in a URL, and a wrong-game id is no board at all.
//
// memberIds is sorted numbers (null on the national board); an EMPTY array (the
// member read failed) is an empty league board, never the nation - the house
// rule, lib/leagues/core.test.

import { myLeagues, leagueMemberIds } from './core.js';
import { boardLeagues } from './scope.js';
import { pickLeague } from '../boards/view.js';
import { isCrew } from './scope.js';
import { defaultBoard } from '../boards/defaultBoard.js';

/** The reader's leagues that belong on the board of (game, sport). */
export async function leaguesForBoard(uid, game, sport = null) {
  if (uid == null) return [];
  const all = await myLeagues(Number(uid)).catch(() => []);
  return boardLeagues(all, game, sport);
}

/**
 * @param wanted  the raw ?league= value (or null)
 * @param opts    { game, sport } - the board's key in lib/leagues/gameTypes.js
 * @returns {{leagues, picked, memberIds, missing}} missing = a league was asked for and is not on this board's list
 */
export async function boardScope(uid, wanted = null, { game, sport = null, known = null } = {}) {
  if (!game) throw new Error('boardScope needs the board\'s { game }');
  const leagues = known ?? await leaguesForBoard(uid, game, sport);
  const picked = pickLeague(leagues, wanted);
  const asked = wanted != null && wanted !== '';
  const memberIds = picked
    ? (await leagueMemberIds(picked.id).catch(() => [])).map(Number).sort((a, b) => a - b)
    : null;
  return { leagues, picked, memberIds, missing: asked && !picked };
}

/**
 * THE CFP GAMES' DEFAULT BOARD (15 Dec): the ?league= value a page should read, from the link, the remembered
 * choice, or the reader's newest private league for this game (lib/boards/defaultBoard.js). Also returns the
 * leagues it read, so the page does not read them twice.
 */
export async function resolveBoard(uid, wanted, { game, sport = null, remembered = null } = {}) {
  const leagues = await leaguesForBoard(uid, game, sport);
  return { ...defaultBoard(leagues, { wanted, remembered, isCrew }), leagues };
}
