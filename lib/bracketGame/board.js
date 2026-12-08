// lib/bracketGame/board.js - the board and the tree, as DATA, with the privacy
// rule applied ON THE SERVER. DB.
//
// BEFORE THE LOCK nobody else's picks or tiebreak leave this module: another
// player's row carries no champion, no tiebreak and no link target, and
// entryView() answers { hidden: true } for anyone but the reader. After the lock
// everyone's are returned. Points and ranks are computed at read time from the
// live results (and match what settleBracket writes), so a page is never stale.
//
// EVERY BRACKET IS ITS OWN ROW ("handle · name"; a player can hold up to five). Rows carry `primary`: only the
// primary will ever count for a prize (nothing is paid yet). A league or crew board scores with ITS rules
// (leagueRules.js: points per right pick, tiebreak, brackets per member) - the same picks, different points;
// the Sportsvyn board is always standard scoring and the title tiebreak.
//
// SCOPE IS JOIN-FIRST (migration 161): a board ranks ONLY the brackets placed in its contest. The Sportsvyn
// board holds the brackets entered in the Sportsvyn contest (house included); a league or crew board
// (?league=) holds its members' brackets placed in that league (up to its cap) - the house is never a member,
// and the is_house filter says so again. A bracket is a row once it has at least ONE pick (unpicked games
// score 0). `you` is the reader's bracket ON THIS BOARD ("N of 11"), null when they have not joined it.

import { sql } from '../db.js';
import { boardScope } from '../leagues/boardScope.js';
import { houseMark } from '../house/mark.js';
import { bracketResults } from './results.js';
import { score, rankEntries, eliminated, actualTitle } from './score.js';
import { entriesFor, entryByHandle, myEntry } from './contest.js';
import { DEFAULT_RULES, pointsFor, perfectPoints } from './scoring.js';
import { leagueRules, selectLeagueEntries } from './leagueRules.js';
import { placedIn, SV } from './placed.js';
import { champion as championOf } from './picks.js';
import { titleSlot } from './shape.js';

const isLocked = (contest, now) => now >= new Date(contest.locksAt);

function championCell(contest, picks, out) {
  const id = championOf(contest.shape, picks);
  if (id == null) return null;
  const t = contest.teams.get(Number(id));
  return { teamId: Number(id), abbr: t?.abbr ?? null, name: t?.name ?? null, colors: t?.colors ?? null, eliminated: out.has(String(id)) };
}

const keyOf = (e) => (e.entryId != null ? `b${e.entryId}` : `u${e.userId}`);
/** A row's tree link: ?b for a non-primary bracket, ?league so the tree is scored with the league's rules, as the board is. */
const hrefOf = (e, leagueId = null) => {
  const q = [];
  if (e.entryId != null && e.primary === false) q.push(`b=${e.entryId}`);
  if (leagueId != null) q.push(`league=${leagueId}`);
  return `/bracket/cfp/${e.handle}${q.length ? `?${q.join('&')}` : ''}`;
};

/**
 * @param uid      the reader (null = signed out)
 * @param contest  bracketContest()
 * @param opts     { leagueId, now, results, entries, scope, rules }  (the last three are for tests)
 * @returns {{ missing?: true } | { locked, titleFinal, rows, you, joined, scope, perfectScore, leagues, picked, rules }}
 *   row: { rank, handle, entryId, bracketName, primary, isHouse, isYou, champion, points, maxLeft, complete, tiebreak, href, house, persona, personaName, method }
 */
export async function bracketBoard(uid, contest, { leagueId = null, now = new Date(), results = null, entries = null, scope = null, rules: rulesIn = null } = {}) {
  const sc = scope ?? await boardScope(uid, leagueId, { game: 'bracket', sport: 'cfb' });
  if (sc.missing) return { missing: true };
  const res = results ?? await bracketResults(contest);
  const all = entries ?? await entriesFor(contest);
  const members = sc.memberIds == null ? null : new Set(sc.memberIds.map(Number));
  const locked = isLocked(contest, now);
  const out = eliminated(res);
  const title = titleSlot(contest.shape);
  const titleFinal = res?.[title.id]?.final === true;

  // THE RULES: a league board's own; the Sportsvyn board is standard scoring, title tiebreak.
  // THE ROWS: only the brackets placed in this board's contest.
  const rules = sc.picked ? (rulesIn ?? await leagueRules(sc.picked.id, contest.id)) : { ...DEFAULT_RULES };
  const inScope = sc.picked
    ? selectLeagueEntries(all, members, sc.picked.id, rules.maxEntries)
    : all.filter((e) => placedIn(e, SV));
  const points = pointsFor(rules, contest.shape, contest.field);

  const mine = uid == null ? [] : inScope.filter((e) => e.userId === Number(uid));
  const mineMain = mine.find((e) => e.primary !== false) ?? mine[0] ?? null;
  const scored = inScope.filter((e) => e.made >= 1).map((e) => ({ e, s: score(contest.shape, e.picks, res, { points }) }));
  const ranked = rankEntries(
    scored.map(({ e, s }) => ({ id: keyOf(e), name: `${e.handle ?? ''} ${e.bracketName ?? ''}`, points: s.points, maxLeft: s.maxLeft, tiebreak: e.tiebreak })),
    res, { titleFinal, shape: contest.shape, tiebreak: rules.tiebreak });
  const byId = new Map(scored.map(({ e }) => [keyOf(e), e]));

  const rows = ranked.map((r) => {
    const e = byId.get(r.id);
    const isYou = uid != null && e.userId === Number(uid);
    const open = isYou || locked;                    // PRIVACY: others' picks and tiebreak only after the lock
    return {
      rank: locked ? r.rank : null,
      userId: e.userId, handle: e.handle ?? e.name ?? 'player', entryId: e.entryId ?? null, bracketName: e.bracketName ?? null, primary: e.primary !== false,
      isHouse: e.isHouse, isYou,
      champion: open ? championCell(contest, e.picks, out) : null,
      points: r.points, maxLeft: r.maxLeft, complete: e.complete,
      tiebreak: open && e.tiebreak ? { champ: e.tiebreak.champ, opp: e.tiebreak.opp, total: e.tiebreak.champ + e.tiebreak.opp } : null,
      href: open && e.handle ? hrefOf(e, sc.picked?.id ?? null) : null,
      ...houseMark({ isHouse: e.isHouse, handle: e.handle }, 'bracket'),
    };
  });

  // YOU: the reader's best-ranked bracket on THIS board; else their primary (scored the same way).
  let you = null;
  const best = ranked.find((x) => mine.some((m) => keyOf(m) === x.id));
  const youEntry = best ? byId.get(best.id) : mineMain;
  if (youEntry) {
    const s = score(contest.shape, youEntry.picks, res, { points });
    const r = ranked.find((x) => x.id === keyOf(youEntry));
    you = {
      made: youEntry.made, total: youEntry.total, complete: youEntry.complete,
      points: s.points, maxLeft: s.maxLeft, rank: youEntry.made >= 1 && locked ? r?.rank ?? null : null,
      champion: championCell(contest, youEntry.picks, out),
      tiebreak: youEntry.tiebreak ? { ...youEntry.tiebreak, total: youEntry.tiebreak.champ + youEntry.tiebreak.opp } : null,
      onBoard: !!r, bracketName: youEntry.bracketName ?? null,
    };
  }
  return {
    locked, titleFinal, rows, you, joined: mine.length > 0, perfectScore: perfectPoints(rules, contest.shape), field: rows.length,
    // field = BRACKETS on this board; players = distinct people (up to five brackets each)
    players: new Set(scored.map(({ e }) => e.userId)).size,
    scope: sc.picked ? { id: sc.picked.id, name: sc.picked.name } : null,
    rules: sc.picked ? rules : null,
    leagues: sc.leagues, actual: titleFinal && rules.tiebreak !== 'none' ? actualTitle(contest.shape, res) : null,
  };
}

/**
 * ONE BRACKET FOR THE TREE PAGE. `handle` may be 'me'.
 * -> null (no such player) | { hidden: true, handle } (someone else's, before the lock)
 *  | { handle, isYou, isHouse, picks, tiebreak, complete, made, total, points, maxLeft, perSlot, champion, results }
 */
export async function entryView(viewerUid, contest, handle, { now = new Date(), results = null, entry = null, entryId = null, leagueId = null, rules: rulesIn = null, scope = null } = {}) {
  let e = entry;
  if (!e) {
    if (String(handle).toLowerCase() === 'me') {
      if (viewerUid == null) return null;
      e = await myEntry(viewerUid, contest, entryId);
      if (e) { const [u] = await sql`SELECT handle, name, is_house FROM users WHERE id = ${Number(viewerUid)}`; e = { ...e, handle: u?.handle ?? null, name: u?.name ?? null, isHouse: u?.is_house === true }; }
    } else e = await entryByHandle(contest, handle, entryId);
  }
  if (!e) return null;
  const isYou = viewerUid != null && e.userId === Number(viewerUid);
  // ?league MUST BE A BOARD THE READER HAS: a league they are not in, or of another game, is no view at all (404),
  // and another player's bracket opened through it must be one PLACED in that league and counted by it
  // (selectLeagueEntries, the board's own rule). Without ?league another player's bracket must be in the
  // Sportsvyn contest. The reader's own brackets are always theirs to open.
  let sc = null; let lgRules = null;
  if (leagueId != null && leagueId !== '') {
    sc = scope ?? await boardScope(viewerUid, leagueId, { game: 'bracket', sport: 'cfb' });
    if (sc.missing || !sc.picked) return null;
    lgRules = rulesIn ?? await leagueRules(sc.picked.id, contest.id);
    if (!isYou) {
      const members = new Set((sc.memberIds ?? []).map(Number));
      const counted = selectLeagueEntries(await entriesFor(contest), members, sc.picked.id, lgRules.maxEntries);
      const same = (x) => x.userId === e.userId && String(x.entryId ?? '') === String(e.entryId ?? '');
      if (!counted.some(same)) return null;
    }
  } else if (!isYou && !placedIn(e, SV)) {
    // No ?league: the public view - another player's bracket opens only if it is in the Sportsvyn contest.
    return null;
  }
  if (!isYou && !isLocked(contest, now)) return { hidden: true, handle: e.handle };
  const res = results ?? await bracketResults(contest);
  // SCORED LIKE THE BOARD THE READER CAME FROM: a league link carries ?league, and the tree uses that league's
  // rules when the reader is in it (the board's own member check, boardScope); anything else - signed out, not a
  // member, a league of another game - is the plain Sportsvyn view.
  const league = sc?.picked ? { id: sc.picked.id, name: sc.picked.name } : null;
  const rules = league ? lgRules : null;
  const s = score(contest.shape, e.picks, res, rules ? { points: pointsFor(rules, contest.shape, contest.field) } : {});
  const out = eliminated(res);
  return {
    league, rules,
    handle: e.handle, entryId: e.entryId ?? null, bracketName: e.bracketName ?? null, primary: e.primary !== false,
    isYou, isHouse: e.isHouse, picks: e.picks, tiebreak: e.tiebreak, complete: e.complete,
    made: e.made, total: e.total, points: s.points, maxLeft: s.maxLeft, perSlot: s.perSlot,
    champion: championCell(contest, e.picks, out), results: res, shape: contest.shape,
    ...houseMark({ isHouse: e.isHouse, handle: e.handle }, 'bracket'),
  };
}
