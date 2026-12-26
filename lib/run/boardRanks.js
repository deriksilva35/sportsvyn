// lib/run/boardRanks.js - the options of the "YOUR BOARDS" control, with the reader's rank on each.
//
// ONE SOURCE OF RANKS: a board's standing is runLive()'s ranked rows, filtered to
// the league's members exactly as the Board page does it (memberIds + joinedAt).
// Nothing here ranks anybody: it reads the row the Board page would show the
// reader, and N is that board's own row count ("N playing").
//
// ORDER: Sportsvyn (the national board) first, then leagues, then crews.

import { runLive } from '../boards/mlb.js';
import { leagueMemberIds, leagueMemberJoins } from '../leagues/core.js';
import { isCrew, chipLabel } from '../leagues/scope.js';
import { rankText } from './rankText.js';

export { rankText };

/** PURE. The reader's standing on one board's rows: { rank, total } or null (no entry yet). */
export function standingIn(rows, uid) {
  if (uid == null || !Array.isArray(rows)) return null;
  const me = rows.find((r) => String(r.userId) === String(uid));
  return me ? { rank: me.rank, total: rows.length } : null;
}

/**
 * PURE. leagues: leaguesForBoard()'s list; standings: { [key]: {rank,total}|null } keyed 'sportsvyn' / `league-<id>`.
 * @returns [{ key, name, crew, href, standing }] Sportsvyn, leagues, crews
 */
export function buildBoardOptions(leagues = [], standings = {}, base = '/run/cfp') {
  const one = (l) => ({ key: `league-${l.id}`, name: chipLabel(l), crew: isCrew(l), href: `${base}/board?league=${l.id}`, standing: standings[`league-${l.id}`] ?? null });
  return [
    { key: 'sportsvyn', name: 'Sportsvyn', crew: false, href: `${base}/board?league=sportsvyn`, standing: standings.sportsvyn ?? null },
    ...leagues.filter((l) => !isCrew(l)).map(one),
    ...leagues.filter((l) => isCrew(l)).map(one),
  ];
}

/**
 * The options for one reader on one Run board. `known` = { [key]: rows } the caller already read (the Board page's own).
 * A read that fails is "no entry yet", never a thrown page.
 */
export async function runBoardOptions(uid, leagues, { sport, base, season, preview = false, previewSet = '', now = new Date(), known = {} } = {}) {
  const rowsOf = async (key, memberIds, joinedAt, leagueId = null) => {
    if (known[key]) return known[key];
    const live = await runLive(season, { sport, preview, previewSet, memberIds, joinedAt, now, leagueId }).catch((e) => { console.error('[boards control] standings', e?.message); return null; });
    return live?.rows ?? null;
  };
  const standings = {};
  if (uid != null) {
    standings.sportsvyn = standingIn(await rowsOf('sportsvyn', null, null), uid);
    await Promise.all(leagues.map(async (l) => {
      const key = `league-${l.id}`;
      const [ids, joinedAt] = await Promise.all([leagueMemberIds(l.id).catch((e) => { console.error('[boards control] members', e?.message); return []; }),
      leagueMemberJoins(l.id).catch((e) => { console.error('[boards control] joins', e?.message); return null; })]);
      standings[key] = standingIn(await rowsOf(key, ids.map(Number).sort((a, b) => a - b), joinedAt, l.id), uid);
    }));
  }
  return buildBoardOptions(leagues, standings, base);
}
