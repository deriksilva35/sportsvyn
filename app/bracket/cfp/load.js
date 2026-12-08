// app/bracket/cfp/load.js - the pages' reads, and THE ONE PLACE the screens meet the engine's data
// layer (lib/bracketGame/{contest,board,shape}.js). Everything it returns is plain JSON for the
// components. The privacy rule is the ENGINE's (board.js / entryView): this file draws no line of
// its own - it only passes on what bracketBoard and entryView returned, and never reads another
// reader's picks itself.

import { sql } from '@/lib/db';
import { bracketContest, myEntry } from '@/lib/bracketGame/contest';
import { listBrackets, pickCurrent } from '@/lib/bracketGame/entries';
import { MAX_BRACKETS, shownBracketName } from '@/lib/bracketGame/names';
import { entriesOn } from '@/lib/bracketGame/tables';
import { contestsFor } from '@/lib/bracketGame/placements';
import { rulesLabel, tiebreakLabel } from '@/lib/bracketGame/scoring';
import { bracketBoard, entryView } from '@/lib/bracketGame/board';
import { entrants } from '@/lib/bracketGame/shape';
import { stripOf, announcedAt } from '@/lib/bracketGame/schedule';
import { cfbSeasonOf } from '@/lib/football/advance';
import { dateTimeKickoffLabel } from '@/lib/time/display';
import { contestLockLabel } from '@/lib/time/contestLock';
import { buildBoardOptions } from '@/lib/run/boardRanks';

export const SPORT = 'cfb';

/** The season's contest, or null (no seeds yet, or a failed read - never a thrown page). */
export async function readContest(now = new Date()) {
  return bracketContest(SPORT, cfbSeasonOf(now)).catch((e) => { console.error('[bracket] contest', e?.message); return null; });
}

export const isLocked = (contest, now = new Date()) => contest != null && now >= new Date(contest.locksAt);

/** { [teamId]: { name, abbr, seed } } - the field, for the components. */
export const teamsOf = (contest) => Object.fromEntries((contest.clubs ?? []).map((c) => [c.teamId, { name: c.name ?? c.abbr, abbr: c.abbr, seed: c.seed, colors: c.colors ?? null }]));

/** "Fri Dec 18 · 5:00 PM PT" - THE lock line (lib/time/contestLock.js): the same for every reader, cookie or not. */
export const lockLabel = (contest) => (contest ? contestLockLabel(contest.locksAt) : null);

/**
 * { [slotId]: { bowl, when, strip } } for every slot. A staged match finds its slot by its two clubs'
 * seeds (the engine's entrants(): the slot where one seed enters on each side) - the same rule results.js
 * uses. Round one: the round label on the left, the kickoff (match, else announced) on the right. Every
 * later round: the strip "Peach Bowl · Jan 1" (match, else the announced schedule, else TBD; date in PT,
 * lib/bracketGame/schedule.js) and nothing on the right.
 */
export async function gamesBySlot(contest, tz) {
  const rows = await sql`
    SELECT m.home_team_id, m.away_team_id, m.kickoff_at,
           COALESCE((m.metadata->>'kickoff_tbd')::boolean, false) AS tbd,
           COALESCE(m.metadata->'cfbd_playoff'->>'bowlName', m.metadata->>'bowl') AS bowl
      FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = ${SPORT}
     WHERE m.season_year = ${Number(contest.season)} AND m.season_phase = 'POST' AND m.stage IS NOT NULL`
    .catch((e) => { console.error('[bracket] games', e?.message); return []; });
  return gamesFrom(contest, rows, tz);
}

/** PURE half of gamesBySlot: the staged rows -> every slot's card header. */
export function gamesFrom(contest, rows = [], tz) {
  const seedOf = new Map([...contest.field].map(([seed, team]) => [String(team), seed]));
  const ent = entrants(contest.shape);
  const bySlot = {};
  for (const m of rows) {
    const h = seedOf.get(String(m.home_team_id)); const a = seedOf.get(String(m.away_team_id));
    if (h == null || a == null) continue;
    const slot = contest.shape.slots.find((s) => { const e = ent.get(s.id); return (e.a.has(h) && e.b.has(a)) || (e.a.has(a) && e.b.has(h)); });
    if (slot) bySlot[slot.id] = m;
  }
  const out = {};
  for (const s of contest.shape.slots) {
    const m = bySlot[s.id] ?? null;
    const match = m ? { bowl: m.bowl ?? null, kickoffAt: m.kickoff_at ? new Date(m.kickoff_at).toISOString() : null, tbd: m.tbd === true } : null;
    if (s.round === 0) {
      const at = match?.kickoffAt ?? announcedAt(contest.season, s.id);
      out[s.id] = { bowl: match?.bowl ?? null, when: at ? dateTimeKickoffLabel(at, { tz, generic: true, tbd: match?.tbd === true }) : null, strip: null };
    } else {
      out[s.id] = { bowl: match?.bowl ?? null, when: null, strip: stripOf(contest.season, s.id, match, tz) };
    }
  }
  return out;
}

/**
 * The pick screen's data. `wanted` = ?b=<entryId>: the bracket being edited (default: the primary).
 * `multi` is false until migration 160 is applied (one bracket, the switcher stays hidden).
 */
export async function loadPick(g, contest, now = new Date(), wanted = null) {
  const multi = await entriesOn().catch((e) => { console.error('[bracket] tables', e?.message); return false; });
  const brackets = g.uid != null ? await listBrackets(g.uid, contest, { present: multi }).catch((e) => { console.error('[bracket] list', e?.message); return []; }) : [];
  const cur = pickCurrent(brackets, wanted);
  const [entry, games] = await Promise.all([
    g.uid != null ? myEntry(g.uid, contest, cur?.id ?? null, { present: multi }).catch((e) => { console.error('[bracket] my entry', e?.message); return null; }) : null,
    gamesBySlot(contest, g.tz).catch((e) => { console.error('[bracket] games', e?.message); return {}; }),
  ]);
  return {
    shape: contest.shape, fieldPairs: [...contest.field], teams: teamsOf(contest), games,
    picks: entry?.picks ?? {}, tb: entry?.tiebreak ?? null,
    locksLabel: lockLabel(contest), nudgeWhen: lockLabel(contest), canEdit: g.access.enter && !isLocked(contest, now),
    multi, brackets, current: cur, max: MAX_BRACKETS,
  };
}

const guessOf = (tb) => (tb ? `${tb.champ}-${tb.opp} · ${tb.total ?? tb.champ + tb.opp}` : null);

/** One engine board -> the component's rows. Nothing is added that the engine did not send. */
export function boardRowsOf(board) {
  const noTb = board.rules?.tiebreak === 'none';           // a league with no tiebreak shows no title guess
  return board.rows.map((r) => ({
    handle: r.handle, entryId: r.entryId ?? null, bracketName: shownBracketName(r.bracketName, r.isHouse === true || r.house === true), primary: r.primary !== false,
    isYou: r.isYou, house: r.isHouse === true || r.house === true, rank: r.rank, points: r.points, maxLeft: r.maxLeft,
    champ: r.champion ? { name: r.champion.name ?? r.champion.abbr, abbr: r.champion.abbr ?? null, colors: r.champion.colors ?? null, out: r.champion.eliminated === true } : null,
    guess: noTb ? null : guessOf(r.tiebreak), href: r.href ?? null,
  }));
}

/** The board page's data: the board in view, and a standing on every board the control lists. */
export async function loadBoard(g, contest, leagueParam, now = new Date()) {
  const board = await bracketBoard(g.uid, contest, { leagueId: leagueParam ?? null, now });
  if (board.missing) return { missing: true };
  const locked = board.locked;
  // THE CONTROL'S STANDINGS: a rank exists only from the lock. Before it, an entered reader reads "ranked at the lock".
  const standingOf = (b) => {
    if (g.uid == null || !b.you) return null;
    if (b.you.rank != null) return { rank: b.you.rank, total: b.field };
    return b.you.complete ? { label: 'ranks at lock' } : null;
  };
  const standings = { [board.scope ? `league-${board.scope.id}` : 'sportsvyn']: standingOf(board) };
  const others = board.scope ? [null, ...board.leagues.filter((l) => l.id !== board.scope.id).map((l) => l.id)]
    : board.leagues.map((l) => l.id);
  await Promise.all(others.map(async (id) => {
    const b = await bracketBoard(g.uid, contest, { leagueId: id, now }).catch((e) => { console.error('[bracket] board', e?.message); return null; });
    if (b && !b.missing) standings[id == null ? 'sportsvyn' : `league-${id}`] = standingOf(b);
  }));
  return {
    // JOIN-FIRST: the reader has no bracket in THIS contest -> the board offers its JOIN (before the lock).
    join: !locked && g.uid != null && g.access.enter && board.joined === false
      ? { href: board.scope ? `/bracket/cfp/join?league=${board.scope.id}` : '/bracket/cfp/join?to=sportsvyn', name: board.scope?.name ?? 'the Sportsvyn contest' }
      : null,
    rows: boardRowsOf(board), total: board.field, players: board.players, locked, maxPoints: board.perfectScore ?? board.maxPoints, picked: board.scope,
    me: board.you ? { rank: board.you.rank, points: board.you.points, maxLeft: board.you.maxLeft } : null,
    boards: buildBoardOptions(board.leagues, standings, '/bracket/cfp'),
    rules: board.rules ? { label: rulesLabel(board.rules), tiebreak: tiebreakLabel(board.rules), tiebreakKey: board.rules.tiebreak, maxEntries: board.rules.maxEntries } : null,
    chooser: await chooserFor(g, contest, board, now),
  };
}

/**
 * THE LEAGUE ENTRY CHOOSER (before the lock, signed in, on a league board, the reader has a bracket): which of
 * their brackets play in this league - exactly the ones placed in it (join-first: none placed = none play).
 */
async function chooserFor(g, contest, board, now) {
  if (!board.scope || g.uid == null || isLocked(contest, now) || !g.access.enter) return null;
  const present = await entriesOn().catch((e) => { console.error('[bracket] tables', e?.message); return false; });
  if (!present) return null;
  const brackets = await listBrackets(g.uid, contest, { present }).catch((e) => { console.error('[bracket] chooser list', e?.message); return []; });
  if (!brackets.length) return null;
  const lid = board.scope.id;
  return {
    leagueId: lid, leagueName: board.scope.name, cap: board.rules.maxEntries,
    brackets: brackets.map(({ id, name, primary }) => ({ id, name, primary })),
    chosenIds: brackets.filter((b) => b.leagueIds.includes(lid)).map((b) => b.id),
  };
}

/**
 * THE GAME PAGE'S CONTESTS (Join1) and the pick screen's "playing in" strip (Join2): the Sportsvyn contest and
 * every league the reader is in that plays The Bracket, with entrants and how many of the reader's brackets
 * each holds. Never throws: a failed read is an empty list (the page still draws the Sportsvyn card).
 */
export async function loadContests(g, contest) {
  const multi = await entriesOn().catch((e) => { console.error('[bracket] tables', e?.message); return false; });
  const c = await contestsFor(g.uid, contest, { present: multi }).catch((e) => {
    console.error('[bracket] contests', e?.message);
    return { sportsvyn: { cap: MAX_BRACKETS, used: 0, entrants: 0 }, leagues: [] };
  });
  return { ...c, multi, total: contest.shape.slots.length, locksLabel: lockLabel(contest) };
}

/** The tree page's data: 'missing' | 'hidden' | { ...tree props }. */
export async function loadTree(g, contest, handle, now = new Date(), entryId = null, leagueId = null) {
  const v = await entryView(g.uid, contest, handle, { now, entryId, leagueId }).catch((e) => { console.error('[bracket] entryView', e?.message); return null; });
  if (!v) return { kind: 'missing' };
  if (v.hidden) return { kind: 'hidden', handle: v.handle };
  const house = v.house === true || v.isHouse === true;
  return {
    // the PRINTED name: only one the player chose - never the house's, never the default 'My bracket'
    kind: 'ok', isYou: v.isYou, handle: v.handle, house, entryId: v.entryId ?? null, bracketName: shownBracketName(v.bracketName, house),
    props: {
      shape: contest.shape, picks: v.picks, teams: teamsOf(contest), per: v.perSlot, points: v.points, maxLeft: v.maxLeft,
      rulesLine: v.rules && v.league ? `Scored with ${v.league.name}'s rules: ${rulesLabel(v.rules)}` : null,
      champId: v.champion?.teamId ?? null, guess: guessOf(v.tiebreak ? { ...v.tiebreak, total: v.tiebreak.champ + v.tiebreak.opp } : null),
      whose: `${v.isYou ? 'YOUR BRACKET' : `${v.handle}${house ? ' · house' : ''}`.toUpperCase()}${shownBracketName(v.bracketName, house) ? ` · ${v.bracketName.toUpperCase()}` : ''}`,
    },
  };
}

/** The reader's brackets for the pick-a-bracket step (Join3): listBrackets + the champion's name. Never throws. */
export async function bracketsForStep(uid, contest, present) {
  const teams = teamsOf(contest);
  const list = await listBrackets(uid, contest, { present }).catch((e) => { console.error('[bracket] join list', e?.message); return []; });
  return list.filter((b) => b.id != null).map((b) => ({ ...b, champ: b.champId != null ? teams[b.champId]?.name ?? null : null }));
}
