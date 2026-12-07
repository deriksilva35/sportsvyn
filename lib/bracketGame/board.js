// lib/bracketGame/board.js - the board and the tree, as DATA, with the privacy
// rule applied ON THE SERVER. DB.
//
// BEFORE THE LOCK nobody else's picks or tiebreak leave this module: another
// player's row carries no champion, no tiebreak and no link target, and
// entryView() answers { hidden: true } for anyone but the reader. After the lock
// everyone's are returned. Points and ranks are computed at read time from the
// live results (and match what settleBracket writes), so a page is never stale.
//
// SCOPE: the Sportsvyn board holds everyone, house included. A league or crew
// board (?league=) holds its members only - the house is never a member, and the
// is_house filter says so again. A bracket is a row once it has at least ONE pick
// (unpicked games score 0); the reader's own entry is also returned in `you` ("N of 11").

import { boardScope } from '../leagues/boardScope.js';
import { houseMark } from '../house/mark.js';
import { bracketResults } from './results.js';
import { score, rankEntries, eliminated, actualTitle } from './score.js';
import { entriesFor, entryByHandle } from './contest.js';
import { champion as championOf } from './picks.js';
import { titleSlot, perfectScore } from './shape.js';

const isLocked = (contest, now) => now >= new Date(contest.locksAt);

function championCell(contest, picks, out) {
  const id = championOf(contest.shape, picks);
  if (id == null) return null;
  const t = contest.teams.get(Number(id));
  return { teamId: Number(id), abbr: t?.abbr ?? null, name: t?.name ?? null, colors: t?.colors ?? null, eliminated: out.has(String(id)) };
}

/**
 * @param uid      the reader (null = signed out)
 * @param contest  bracketContest()
 * @param opts     { leagueId, now, results, entries, scope }  (the last three are for tests)
 * @returns {{ missing?: true } | { locked, titleFinal, rows, you, scope, perfectScore, leagues, picked }}
 *   row: { rank, handle, isHouse, isYou, champion, points, maxLeft, complete, tiebreak, href, house, persona, personaName, method }
 */
export async function bracketBoard(uid, contest, { leagueId = null, now = new Date(), results = null, entries = null, scope = null } = {}) {
  const sc = scope ?? await boardScope(uid, leagueId, { game: 'bracket', sport: 'cfb' });
  if (sc.missing) return { missing: true };
  const res = results ?? await bracketResults(contest);
  const all = entries ?? await entriesFor(contest);
  const members = sc.memberIds == null ? null : new Set(sc.memberIds.map(Number));
  const locked = isLocked(contest, now);
  const out = eliminated(res);
  const title = titleSlot(contest.shape);
  const titleFinal = res?.[title.id]?.final === true;

  const mine = uid == null ? null : all.find((e) => e.userId === Number(uid)) ?? null;
  const inScope = all.filter((e) => (members == null ? true : members.has(e.userId) && !e.isHouse));
  const scored = inScope.filter((e) => e.made >= 1).map((e) => {
    const s = score(contest.shape, e.picks, res);
    return { e, s };
  });
  const ranked = rankEntries(
    scored.map(({ e, s }) => ({ id: e.userId, name: e.handle, points: s.points, maxLeft: s.maxLeft, tiebreak: e.tiebreak })),
    res, { titleFinal, shape: contest.shape });
  const byId = new Map(scored.map(({ e }) => [e.userId, e]));

  const rows = ranked.map((r) => {
    const e = byId.get(r.id);
    const isYou = uid != null && e.userId === Number(uid);
    const open = isYou || locked;                    // PRIVACY: others' picks and tiebreak only after the lock
    return {
      rank: locked ? r.rank : null,
      handle: e.handle ?? e.name ?? 'player', isHouse: e.isHouse, isYou,
      champion: open ? championCell(contest, e.picks, out) : null,
      points: r.points, maxLeft: r.maxLeft, complete: e.complete,
      tiebreak: open && e.tiebreak ? { champ: e.tiebreak.champ, opp: e.tiebreak.opp, total: e.tiebreak.champ + e.tiebreak.opp } : null,
      href: open && e.handle ? `/bracket/cfp/${e.handle}` : null,
      ...houseMark({ isHouse: e.isHouse, handle: e.handle }, 'bracket'),
    };
  });

  let you = null;
  if (mine) {
    const s = score(contest.shape, mine.picks, res);
    const r = ranked.find((x) => x.id === mine.userId);
    you = {
      made: mine.made, total: mine.total, complete: mine.complete,
      points: s.points, maxLeft: s.maxLeft, rank: mine.made >= 1 && locked ? r?.rank ?? null : null,
      champion: championCell(contest, mine.picks, out),
      tiebreak: mine.tiebreak ? { ...mine.tiebreak, total: mine.tiebreak.champ + mine.tiebreak.opp } : null,
      onBoard: !!r,
    };
  }
  return {
    locked, titleFinal, rows, you, perfectScore: perfectScore(contest.shape), field: rows.length,
    scope: sc.picked ? { id: sc.picked.id, name: sc.picked.name } : null,
    leagues: sc.leagues, actual: titleFinal ? actualTitle(contest.shape, res) : null,
  };
}

/**
 * ONE BRACKET FOR THE TREE PAGE. `handle` may be 'me'.
 * -> null (no such player) | { hidden: true, handle } (someone else's, before the lock)
 *  | { handle, isYou, isHouse, picks, tiebreak, complete, made, total, points, maxLeft, perSlot, champion, results }
 */
export async function entryView(viewerUid, contest, handle, { now = new Date(), results = null, entry = null } = {}) {
  let e = entry;
  if (!e) {
    if (String(handle).toLowerCase() === 'me') {
      if (viewerUid == null) return null;
      const all = await entriesFor(contest);
      e = all.find((x) => x.userId === Number(viewerUid)) ?? null;
    } else e = await entryByHandle(contest, handle);
  }
  if (!e) return null;
  const isYou = viewerUid != null && e.userId === Number(viewerUid);
  if (!isYou && !isLocked(contest, now)) return { hidden: true, handle: e.handle };
  const res = results ?? await bracketResults(contest);
  const s = score(contest.shape, e.picks, res);
  const out = eliminated(res);
  return {
    handle: e.handle, isYou, isHouse: e.isHouse, picks: e.picks, tiebreak: e.tiebreak, complete: e.complete,
    made: e.made, total: e.total, points: s.points, maxLeft: s.maxLeft, perSlot: s.perSlot,
    champion: championCell(contest, e.picks, out), results: res, shape: contest.shape,
    ...houseMark({ isHouse: e.isHouse, handle: e.handle }, 'bracket'),
  };
}
