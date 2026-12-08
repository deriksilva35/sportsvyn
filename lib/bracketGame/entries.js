// lib/bracketGame/entries.js - A PLAYER'S BRACKETS: create, rename, delete, set primary, list. DB.
//
// Up to MAX_BRACKETS per player per contest, each named (names.js). A new bracket plays NOWHERE until its owner
// puts it in a contest (placements.js - join-first, migration 161). The PRIMARY is the prize bracket in the
// Sportsvyn contest, so only a bracket placed there can be it (tables.js primaryStatements keeps that true
// after every move). EVERY REFUSAL IS SERVER-SIDE: signed out, the flag off (admin passes), no
// contest, locked, the table missing (legacy mode: one bracket), the 5-cap, a bad or duplicate name, a bracket
// that is not yours. The cap is enforced in the INSERT itself (INSERT ... SELECT ... WHERE count < 5) and
// re-counted after, so two taps at once cannot make a sixth. contest_entries keeps a copy of the primary
// (tables.js mirrorPrimary) after every move that touches it.

import { sql } from '../db.js';
import { bracketAccess } from './flag.js';
import { bracketContest } from './contest.js';
import { cfbSeasonOf } from '../football/advance.js';
import { cleanBracketName, MAX_BRACKETS, NAME_LINES } from './names.js';
import { adoptOrphans, adoptOnce, mirrorPrimary, entriesOn, withUserLock, primaryStatements } from './tables.js';
import { progress, champion } from './picks.js';
import { parseEntryId } from './hrefs.js';

export const REFUSAL = Object.freeze({
  signed_out: 'Sign in to fill out your bracket.',
  closed: 'The Bracket is not open yet.',
  no_contest: 'There is no bracket to fill out yet.',
  locked: 'The bracket is locked. Brackets cannot change after the first kickoff.',
  not_yet: 'More than one bracket opens shortly. Check back soon.',
  cap: `You can have up to ${MAX_BRACKETS} brackets.`,
  not_yours: 'That bracket is not yours.',
  not_in_sportsvyn: 'Only a bracket in the Sportsvyn contest can be your primary. Enter it there first.',
  ...NAME_LINES,
});

const refuse = (reason) => ({ ok: false, reason, line: REFUSAL[reason] });

/** The shared front door: who, flag, contest, lock, table. -> { c, uid } | { refusal } */
export async function entryDoor(uid, { env = process.env, now = new Date(), contest = null, season = null, present } = {}) {
  if (uid == null) return { refusal: refuse('signed_out') };
  if (!bracketAccess({ env, userId: uid }).enter) return { refusal: refuse('closed') };
  const c = contest ?? await bracketContest('cfb', season ?? cfbSeasonOf(now));
  if (!c) return { refusal: refuse('no_contest') };
  if (now >= new Date(c.locksAt)) return { refusal: refuse('locked') };
  if (!(await entriesOn(present))) return { refusal: refuse('not_yet') };
  await adoptOrphans(c.id);
  return { c, uid: Number(uid) };
}

/** PURE. Which bracket is being edited: ?b if it is one of theirs, else the primary, else the first. */
export function pickCurrent(list, wanted = null) {
  if (!list?.length) return null;
  const w = parseEntryId(wanted);
  return (w != null && list.find((b) => b.id === w)) || list.find((b) => b.primary) || list[0];
}

/**
 * The reader's brackets, primary first then oldest: [{ id, name, primary, made, total, submittedAt, champId, inSportsvyn, leagueIds }].
 * inSportsvyn / leagueIds: where each plays. Legacy: one 'My bracket' (id null), in the Sportsvyn contest.
 */
export async function listBrackets(uid, contest, { present } = {}) {
  if (uid == null || !contest) return [];
  const on = await entriesOn(present);
  if (on) await adoptOnce(contest.id);
  const rows = on
    ? await sql`SELECT e.id, e.name, e.is_primary, e.lineup, e.submitted_at,
                       COALESCE((SELECT array_agg(COALESCE(p.league_id, 0) ORDER BY p.league_id NULLS FIRST) FROM bracket_placements p WHERE p.entry_id = e.id), '{}'::int[]) AS placed
                  FROM bracket_entries e WHERE e.contest_id = ${contest.id} AND e.user_id = ${Number(uid)} ORDER BY e.is_primary DESC, e.created_at ASC, e.id ASC`
    : await sql`SELECT NULL::int AS id, 'My bracket' AS name, true AS is_primary, lineup, submitted_at, ARRAY[0]::int[] AS placed FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(uid)}`;
  return rows.map((r) => {
    const picks = r.lineup && typeof r.lineup === 'object' ? r.lineup : {};
    const { made, total } = progress(contest.shape, picks);
    const placed = (r.placed ?? []).map(Number);
    return {
      id: r.id == null ? null : Number(r.id), name: r.name, primary: r.is_primary === true, made, total, submittedAt: r.submitted_at ?? null,
      champId: champion(contest.shape, picks) ?? null, inSportsvyn: placed.includes(0), leagueIds: placed.filter((x) => x !== 0),
    };
  });
}

const dupOf = (e) => e?.code === '23505' && /name_uq/.test(String(e.constraint ?? e.message ?? ''));

/**
 * @returns {{ ok: true, id: number, primary: false } | { ok: false, reason, line }}
 * A new bracket plays nowhere and is never the primary: entering it in a contest is placements.js's move.
 * ONE TRANSACTION behind the player's advisory lock: the count and the insert cannot interleave with another
 * create (or a set-primary), so a sixth is impossible and two racing creates at four give exactly one a row.
 */
export async function createBracket(uid, rawName, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const n = cleanBracketName(rawName);
  if (!n.ok) return n;
  const { c } = door; const u = door.uid;
  let rows;
  try {
    [rows] = await withUserLock(c.id, u, () => [sql`
      INSERT INTO bracket_entries (contest_id, user_id, name, is_primary)
      SELECT ${c.id}, ${u}, ${n.name}, false
       WHERE (SELECT count(*) FROM bracket_entries WHERE contest_id = ${c.id} AND user_id = ${u}) < ${MAX_BRACKETS}
      RETURNING id, is_primary`]);
  } catch (e) {
    if (dupOf(e)) return refuse('dup_name');
    throw e;
  }
  if (!rows.length) return refuse('cap');
  return { ok: true, id: Number(rows[0].id), primary: rows[0].is_primary === true };
}

/** Rename one of your brackets (before the lock). */
export async function renameBracket(uid, entryId, rawName, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const id = parseEntryId(entryId);
  if (id == null) return refuse('not_yours');
  const n = cleanBracketName(rawName);
  if (!n.ok) return n;
  let rows;
  try {
    rows = await sql`UPDATE bracket_entries SET name = ${n.name}, updated_at = now()
                      WHERE id = ${id} AND contest_id = ${door.c.id} AND user_id = ${door.uid} RETURNING id`;
  } catch (e) { if (dupOf(e)) return refuse('dup_name'); throw e; }
  return rows.length ? { ok: true, id, name: n.name } : refuse('not_yours');
}

/** Delete one of your brackets (before the lock); its placements go with it. Deleting the primary promotes the OLDEST
 *  remaining bracket in the Sportsvyn contest; with none left there, the contest_entries copy is removed. */
export async function deleteBracket(uid, entryId, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const id = parseEntryId(entryId);
  if (id == null) return refuse('not_yours');
  const { c, uid: u } = door;
  // The delete and the promotion are one transaction, so there is never a moment with brackets and no primary.
  const [del] = await withUserLock(c.id, u, () => [
    sql`DELETE FROM bracket_entries WHERE id = ${id} AND contest_id = ${c.id} AND user_id = ${u} RETURNING is_primary`,
    ...primaryStatements(c.id, u),
  ]);
  if (!del.length) return refuse('not_yours');
  await mirrorPrimary(c.id, u);
  const [now] = del[0].is_primary ? await sql`SELECT id FROM bracket_entries WHERE contest_id = ${c.id} AND user_id = ${u} AND is_primary` : [];
  return { ok: true, promoted: now ? Number(now.id) : null };
}

/** Make one of your brackets the primary (before the lock) - only one placed in the Sportsvyn contest. One
 *  transaction, so there is never more than one. */
export async function setPrimaryBracket(uid, entryId, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const id = parseEntryId(entryId);
  if (id == null) return refuse('not_yours');
  const { c, uid: u } = door;
  const [own] = await sql`SELECT EXISTS (SELECT 1 FROM bracket_placements p WHERE p.entry_id = b.id AND p.league_id IS NULL) AS sv
                            FROM bracket_entries b WHERE b.id = ${id} AND b.contest_id = ${c.id} AND b.user_id = ${u}`;
  if (!own) return refuse('not_yours');
  if (own.sv !== true) return refuse('not_in_sportsvyn');
  // The partial unique index (one primary per player) is checked row by row, so it is two UPDATEs, in order,
  // inside one transaction behind the player's lock. Both only run on a bracket that is theirs AND in the
  // Sportsvyn contest (re-checked inside, so a removal racing this cannot leave a primary outside it).
  const [, made] = await withUserLock(c.id, u, () => [
    sql`UPDATE bracket_entries SET is_primary = false, updated_at = now()
         WHERE contest_id = ${c.id} AND user_id = ${u} AND is_primary AND id <> ${id}
           AND EXISTS (SELECT 1 FROM bracket_entries b JOIN bracket_placements p ON p.entry_id = b.id AND p.league_id IS NULL
                        WHERE b.id = ${id} AND b.contest_id = ${c.id} AND b.user_id = ${u})`,
    sql`UPDATE bracket_entries e SET is_primary = true, updated_at = now()
         WHERE e.id = ${id} AND e.contest_id = ${c.id} AND e.user_id = ${u}
           AND EXISTS (SELECT 1 FROM bracket_placements p WHERE p.entry_id = e.id AND p.league_id IS NULL) RETURNING e.id`,
  ]);
  if (!made.length) return refuse('not_in_sportsvyn');
  await mirrorPrimary(c.id, u);
  return { ok: true, id };
}
