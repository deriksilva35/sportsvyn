// lib/bracketGame/placements.js - JOIN-FIRST (Derik, 9 Dec): WHICH CONTESTS A BRACKET PLAYS IN. DB (+ PURE helpers).
//
// A bracket counts ONLY in the contests its owner put it in. The Sportsvyn contest is one more contest you
// join - never by a save or a new bracket; a LEAGUE join also places it there (14 Dec, below). A placement is a
// bracket_placements row (migration 161): league_id NULL = THE SPORTSVYN CONTEST, else that league's board.
// The same code path serves both; only the cap differs:
//   the Sportsvyn contest   up to SPORTSVYN_CAP (5) brackets per player
//   a league                up to its owner's "brackets each" (league_bracket_settings.max_entries, default 1)
// EVERY LEAGUE ENTRY ALSO COUNTS IN THE SPORTSVYN CONTEST (Derik, 14 Dec, reversing the 7 Dec opt-in): adding a
// bracket to a league also places it in the Sportsvyn contest when it is not there and the player has room (the cap).
// With no room it stays league-only and the answer carries svFull: true (the UI says so). The lock is the door's: a
// locked contest refuses every placement, so nothing is ever placed into a locked Sportsvyn contest.
// A placement past the cap is refused with a plain line. A bracket with no placement is allowed (the pick
// screen says "Not entered in any contest yet"). After the contest lock placements are frozen: every writer
// here refuses. THE PRIMARY (the prize bracket) is always one placed in the Sportsvyn contest
// (tables.js primaryStatements) and contest_entries mirrors it only while it is (tables.js mirrorPrimary).
//
// Keys: a contest is 'sv' (the Sportsvyn contest) or a league id. Every write runs behind the player's advisory
// lock (withUserLock), and the cap is checked INSIDE the INSERT (... WHERE count < cap), so two taps at once
// never go past it.

import { sql } from '../db.js';
import { entryDoor, createBracket } from './entries.js';
import { MAX_BRACKETS } from './names.js';
import { withUserLock, primaryStatements, mirrorPrimary, entriesOn } from './tables.js';
import { leagueRulesMany } from './leagueRules.js';
import { leaguesForBoard } from '../leagues/boardScope.js';
import { isCrew } from '../leagues/scope.js';
import { PRESET_LABEL } from './scoring.js';
import { parseEntryId } from './hrefs.js';
import { cleanBracketName } from './names.js';
import { SV, placedIn } from './placed.js';
import { svFullLine, COUNTS_LINE } from './lines.js';

export { SV, placedIn };

export const SPORTSVYN_CAP = MAX_BRACKETS;

export const PLACE_REFUSAL = Object.freeze({
  not_member: 'You are not in that league.',
  not_yours: 'That bracket is not yours.',
  sv_cap: `The Sportsvyn contest takes up to ${SPORTSVYN_CAP} brackets each.`,
  none: 'Pick a bracket, or make a new one.',
});
export { svFullLine, COUNTS_LINE };
export const leagueCapLine = (cap) => `This league takes up to ${cap} bracket${Number(cap) === 1 ? '' : 's'} each.`;
const refuse = (reason, line) => ({ ok: false, reason, line: line ?? PLACE_REFUSAL[reason] });

/** PURE. A contest key from a client: 'sv' | null | '' -> 'sv'; a positive integer league id -> that number; junk -> undefined. */
export function contestKey(raw) {
  if (raw == null || raw === '' || raw === SV) return SV;
  const n = parseEntryId(raw);
  return n == null ? undefined : n;
}

/** PURE. "Upset bonus · 2 brackets each" */
export const leagueRulesLine = (rules) => `${PRESET_LABEL[rules?.preset] ?? PRESET_LABEL.standard} · ${Number(rules?.maxEntries ?? 1)} bracket${Number(rules?.maxEntries ?? 1) === 1 ? '' : 's'} each`;

/**
 * The reader's contests for the game page (Join1), the save sheet (Join2) and the league pick (Join3):
 * { sportsvyn: { cap, used, entrants }, leagues: [{ id, name, crew, cap, rules, rulesLine, members, entrants, used }] }
 * `used` = the reader's brackets placed there; `entrants` = distinct players with one placed there (never the house).
 */
export async function contestsFor(uid, contest, { present } = {}) {
  const leagues = uid == null ? [] : await leaguesForBoard(Number(uid), 'bracket', 'cfb');
  const ids = leagues.map((l) => Number(l.id));
  const rules = await leagueRulesMany(ids, contest.id, { present });
  const on = await entriesOn(present);
  const counts = on ? await sql`
    SELECT COALESCE(p.league_id, 0) AS k, count(DISTINCT p.user_id)::int AS entrants,
           count(*) FILTER (WHERE p.user_id = ${uid == null ? null : Number(uid)}::int)::int AS used
      FROM bracket_placements p JOIN users u ON u.id = p.user_id AND u.is_house IS NOT TRUE
     WHERE p.contest_id = ${contest.id}
       AND (p.league_id IS NULL OR (p.league_id = ANY(${ids}::int[])
            AND EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = p.league_id AND m.user_id = p.user_id)))
     GROUP BY 1` : await sql`
    SELECT 0 AS k, count(DISTINCT e.user_id)::int AS entrants,
           count(*) FILTER (WHERE e.user_id = ${uid == null ? null : Number(uid)}::int)::int AS used
      FROM contest_entries e JOIN users u ON u.id = e.user_id AND u.is_house IS NOT TRUE
     WHERE e.contest_id = ${contest.id}`;
  const by = new Map(counts.map((r) => [Number(r.k), r]));
  return {
    sportsvyn: { cap: SPORTSVYN_CAP, used: by.get(0)?.used ?? 0, entrants: by.get(0)?.entrants ?? 0 },
    leagues: leagues.map((l) => {
      const r = rules.get(Number(l.id));
      return {
        id: Number(l.id), name: l.name, crew: isCrew(l), cap: r.maxEntries, rules: r, rulesLine: leagueRulesLine(r),
        members: Number(l.members ?? 0), entrants: by.get(Number(l.id))?.entrants ?? 0, used: by.get(Number(l.id))?.used ?? 0,
      };
    }),
  };
}

/**
 * Add and remove one bracket's placements. `add` / `remove`: contest keys ('sv' | league id).
 * -> { ok: true, entryId, added: [keys], removed: [keys] } | { ok: false, reason, line }
 * Every refusal is checked before anything is written; the cap is re-checked inside each INSERT.
 */
export async function changePlacements(uid, entryId, { add = [], remove = [] } = {}, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const { c, uid: u } = door;
  const id = parseEntryId(entryId);
  if (id == null) return refuse('not_yours');
  const keys = (xs) => [...new Set((Array.isArray(xs) ? xs : []).map(contestKey))];
  const adds = keys(add); const rems = keys(remove).filter((k) => !adds.includes(k));
  if ([...adds, ...rems].some((k) => k === undefined)) return refuse('not_member');
  const [mine] = await sql`SELECT id FROM bracket_entries WHERE id = ${id} AND contest_id = ${c.id} AND user_id = ${u}`;
  if (!mine) return refuse('not_yours');
  const leagueKeys = [...adds, ...rems].filter((k) => k !== SV);
  const rules = new Map();
  if (leagueKeys.length) {
    const ok = new Set((await leaguesForBoard(u, 'bracket', 'cfb')).map((l) => Number(l.id)));
    if (leagueKeys.some((k) => !ok.has(k))) return refuse('not_member');
    for (const [k, r] of await leagueRulesMany(leagueKeys, c.id, opts)) rules.set(k, r);
  }
  const svCap = Number.isInteger(opts.svCap) && opts.svCap > 0 ? opts.svCap : SPORTSVYN_CAP;
  const capOf = (k) => (k === SV ? svCap : rules.get(k).maxEntries);
  const capLine = (k) => (k === SV ? PLACE_REFUSAL.sv_cap : leagueCapLine(capOf(k)));

  // The sentence first: what is already there, and what a cap would refuse.
  const have = await sql`SELECT COALESCE(league_id, 0) AS k, entry_id FROM bracket_placements WHERE contest_id = ${c.id} AND user_id = ${u}`;
  const already = new Set(have.filter((r) => Number(r.entry_id) === id).map((r) => Number(r.k)));
  const kOf = (k) => (k === SV ? 0 : k);
  const todo = adds.filter((k) => !already.has(kOf(k)));
  // A league entry also counts in the Sportsvyn contest - unless the caller is moving it there or away itself.
  const wantsSv = adds.some((k) => k !== SV) && !adds.includes(SV) && !rems.includes(SV) && !already.has(0);
  let svFull = false;
  let autoSv = false;
  if (wantsSv) {
    if (have.filter((r) => Number(r.k) === 0).length >= svCap) svFull = true;
    else { autoSv = true; todo.push(SV); }
  }
  for (const k of todo.filter((x) => !(autoSv && x === SV))) {
    const used = have.filter((r) => Number(r.k) === kOf(k)).length;
    if (used >= capOf(k)) return refuse(k === SV ? 'sv_cap' : 'league_cap', capLine(k));
  }

  const lg = (k) => (k === SV ? null : k);
  const ins = await withUserLock(c.id, u, () => [
    ...rems.map((k) => (k === SV
      ? sql`DELETE FROM bracket_placements WHERE entry_id = ${id} AND user_id = ${u} AND league_id IS NULL`
      : sql`DELETE FROM bracket_placements WHERE entry_id = ${id} AND user_id = ${u} AND league_id = ${k}`)),
    ...todo.map((k) => sql`
      INSERT INTO bracket_placements (entry_id, contest_id, user_id, league_id)
      SELECT ${id}, ${c.id}, ${u}, ${lg(k)}::int
       WHERE (SELECT count(*) FROM bracket_placements
               WHERE contest_id = ${c.id} AND user_id = ${u} AND league_id IS NOT DISTINCT FROM ${lg(k)}::int) < ${capOf(k)}
      ON CONFLICT DO NOTHING RETURNING id`),
    ...primaryStatements(c.id, u),
  ]);
  await mirrorPrimary(c.id, u);
  const results = ins.slice(rems.length, rems.length + todo.length);
  const missed = (k, i) => !results[i]?.length;
  const late = todo.find((k, i) => missed(k, i) && !(autoSv && k === SV));
  if (late !== undefined) return refuse(late === SV ? 'sv_cap' : 'league_cap', capLine(late));
  const svMissed = autoSv && todo.some((k, i) => k === SV && missed(k, i));   // a race took the last room
  if (svMissed) svFull = true;
  return { ok: true, entryId: id, added: svMissed ? todo.filter((k) => k !== SV) : todo, removed: rems, ...(svFull ? { svFull: true, line: svFullLine(svCap) } : {}) };
}

/**
 * JOIN A CONTEST (the game page's JOIN, a league join, Join3's CONTINUE): put a bracket in `leagueId`'s contest
 * (null = the Sportsvyn contest). The bracket is `entryId` (one of yours) or a NEW one named `name`.
 * A league join also places it in the Sportsvyn contest when there is room (changePlacements); `svFull: true`
 * (and a `line`) when there was not. The caps are checked BEFORE a new bracket is made, so a refused join makes nothing.
 * -> { ok: true, entryId, created, svFull? } | { ok: false, reason, line }
 */
export async function enterContest(uid, { leagueId = null, entryId = null, name = null } = {}, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const key = contestKey(leagueId);
  if (key === undefined) return refuse('not_member');
  const keys = [key];
  const ctx = { ...opts, contest: door.c };
  const fresh = entryId == null || entryId === '';
  if (fresh && (name == null || String(name).trim() === '')) return refuse('none');
  if (fresh) {
    const n = cleanBracketName(name);
    if (!n.ok) return n;
    // the caps, before anything is made
    const c = await contestsFor(door.uid, door.c, opts);
    for (const k of keys) {
      if (k === SV) { if (c.sportsvyn.used >= SPORTSVYN_CAP) return refuse('sv_cap'); continue; }
      const l = c.leagues.find((x) => x.id === k);
      if (!l) return refuse('not_member');
      if (l.used >= l.cap) return refuse('league_cap', leagueCapLine(l.cap));
    }
    const made = await createBracket(door.uid, n.name, ctx);
    if (!made.ok) return made;
    const r = await changePlacements(door.uid, made.id, { add: keys }, ctx);
    return r.ok ? { ok: true, entryId: made.id, created: true, ...(r.svFull ? { svFull: true, line: r.line } : {}) } : { ...r, entryId: made.id };
  }
  const r = await changePlacements(door.uid, entryId, { add: keys }, ctx);
  return r.ok ? { ok: true, entryId: r.entryId, created: false, ...(r.svFull ? { svFull: true, line: r.line } : {}) } : r;
}

/**
 * The league board's chooser: exactly these of the reader's brackets play in `leagueId` (up to its cap).
 * [] = none of them (there is no fallback to the primary any more: a bracket counts only where it was put).
 */
export async function setLeagueEntries(uid, leagueId, entryIds, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const lid = contestKey(leagueId);
  if (lid === undefined || lid === SV) return refuse('not_member');
  const ok = (await leaguesForBoard(door.uid, 'bracket', 'cfb')).some((l) => Number(l.id) === lid);
  if (!ok) return refuse('not_member');
  const ids = [...new Set((Array.isArray(entryIds) ? entryIds : []).map((x) => parseEntryId(x)))];
  if (ids.some((n) => n == null)) return refuse('not_yours');
  const [r] = (await leagueRulesMany([lid], door.c.id, opts)).values();
  if (ids.length > r.maxEntries) return refuse('over_cap', leagueCapLine(r.maxEntries));
  const own = await sql`SELECT id FROM bracket_entries WHERE contest_id = ${door.c.id} AND user_id = ${door.uid}`;
  const mine = new Set(own.map((x) => Number(x.id)));
  if (ids.some((n) => !mine.has(n))) return refuse('not_yours');
  const there = await sql`SELECT entry_id FROM bracket_placements WHERE contest_id = ${door.c.id} AND user_id = ${door.uid} AND league_id = ${lid}`;
  const now = new Set(there.map((x) => Number(x.entry_id)));
  const ctx = { ...opts, contest: door.c };
  // removals first, so a swap at the cap never trips it
  for (const n of now) if (!ids.includes(n)) { const x = await changePlacements(door.uid, n, { remove: [lid] }, ctx); if (!x.ok) return x; }
  for (const n of ids) if (!now.has(n)) { const x = await changePlacements(door.uid, n, { add: [lid] }, ctx); if (!x.ok) return x; }
  return { ok: true, entryIds: ids };
}
