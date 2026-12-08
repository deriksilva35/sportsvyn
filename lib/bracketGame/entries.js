// lib/bracketGame/entries.js - A PLAYER'S BRACKETS: create, rename, delete, set primary, list. DB.
//
// Up to MAX_BRACKETS per player per contest, each named (names.js), one PRIMARY (the first created; the one
// that counts for prizes later). EVERY REFUSAL IS SERVER-SIDE: signed out, the flag off (admin passes), no
// contest, locked, the table missing (legacy mode: one bracket), the 5-cap, a bad or duplicate name, a bracket
// that is not yours. The cap is enforced in the INSERT itself (INSERT ... SELECT ... WHERE count < 5) and
// re-counted after, so two taps at once cannot make a sixth. contest_entries keeps a copy of the primary
// (tables.js mirrorPrimary) after every move that touches it.

import { sql } from '../db.js';
import { bracketAccess } from './flag.js';
import { bracketContest } from './contest.js';
import { cfbSeasonOf } from '../football/advance.js';
import { cleanBracketName, MAX_BRACKETS, NAME_LINES } from './names.js';
import { adoptOrphans, mirrorPrimary, entriesOn } from './tables.js';
import { progress } from './picks.js';

export const REFUSAL = Object.freeze({
  signed_out: 'Sign in to fill out your bracket.',
  closed: 'The Bracket is not open yet.',
  no_contest: 'There is no bracket to fill out yet.',
  locked: 'The bracket is locked. Brackets cannot change after the first kickoff.',
  not_yet: 'More than one bracket opens shortly. Check back soon.',
  cap: `You can have up to ${MAX_BRACKETS} brackets.`,
  not_yours: 'That bracket is not yours.',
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
  const w = wanted == null || wanted === '' ? null : Number(Array.isArray(wanted) ? wanted[0] : wanted);
  return (w != null && list.find((b) => b.id === w)) || list.find((b) => b.primary) || list[0];
}

/** The reader's brackets, primary first then oldest: [{ id, name, primary, made, total, submittedAt }]. Legacy: one 'My bracket' (id null). */
export async function listBrackets(uid, contest, { present } = {}) {
  if (uid == null || !contest) return [];
  const on = await entriesOn(present);
  if (on) await adoptOrphans(contest.id);
  const rows = on
    ? await sql`SELECT id, name, is_primary, lineup, submitted_at FROM bracket_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(uid)} ORDER BY is_primary DESC, created_at ASC, id ASC`
    : await sql`SELECT NULL::int AS id, 'My bracket' AS name, true AS is_primary, lineup, submitted_at FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(uid)}`;
  return rows.map((r) => {
    const picks = r.lineup && typeof r.lineup === 'object' ? r.lineup : {};
    const { made, total } = progress(contest.shape, picks);
    return { id: r.id == null ? null : Number(r.id), name: r.name, primary: r.is_primary === true, made, total, submittedAt: r.submitted_at ?? null };
  });
}

const dupOf = (e) => e?.code === '23505' && /name_uq/.test(String(e.constraint ?? e.message ?? ''));

/** @returns {{ ok: true, id: number, primary: boolean } | { ok: false, reason, line }} */
export async function createBracket(uid, rawName, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const n = cleanBracketName(rawName);
  if (!n.ok) return n;
  const { c } = door; const u = door.uid;
  const attempt = async (forceSecondary) => sql`
    INSERT INTO bracket_entries (contest_id, user_id, name, is_primary)
    SELECT ${c.id}, ${u}, ${n.name},
           (NOT ${forceSecondary}::boolean) AND NOT EXISTS (SELECT 1 FROM bracket_entries WHERE contest_id = ${c.id} AND user_id = ${u})
     WHERE (SELECT count(*) FROM bracket_entries WHERE contest_id = ${c.id} AND user_id = ${u}) < ${MAX_BRACKETS}
    RETURNING id, is_primary`;
  let rows;
  try { rows = await attempt(false); } catch (e) {
    if (dupOf(e)) return refuse('dup_name');
    if (e?.code === '23505') { try { rows = await attempt(true); } catch (e2) { if (dupOf(e2)) return refuse('dup_name'); throw e2; } } else throw e;
  }
  if (!rows.length) return refuse('cap');
  const id = Number(rows[0].id);
  // Re-count: a racing second insert may have slipped under the WHERE. The newer row backs out.
  const [{ n: total }] = await sql`SELECT count(*)::int AS n FROM bracket_entries WHERE contest_id = ${c.id} AND user_id = ${u}`;
  if (total > MAX_BRACKETS) { await sql`DELETE FROM bracket_entries WHERE id = ${id}`; return refuse('cap'); }
  return { ok: true, id, primary: rows[0].is_primary === true };
}

/** Rename one of your brackets (before the lock). */
export async function renameBracket(uid, entryId, rawName, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const n = cleanBracketName(rawName);
  if (!n.ok) return n;
  let rows;
  try {
    rows = await sql`UPDATE bracket_entries SET name = ${n.name}, updated_at = now()
                      WHERE id = ${Number(entryId)} AND contest_id = ${door.c.id} AND user_id = ${door.uid} RETURNING id`;
  } catch (e) { if (dupOf(e)) return refuse('dup_name'); throw e; }
  return rows.length ? { ok: true, id: Number(entryId), name: n.name } : refuse('not_yours');
}

/** Delete one of your brackets (before the lock). Deleting the primary promotes the OLDEST remaining; deleting the last removes the contest_entries copy. */
export async function deleteBracket(uid, entryId, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const { c, uid: u } = door;
  const [d] = await sql`DELETE FROM bracket_entries WHERE id = ${Number(entryId)} AND contest_id = ${c.id} AND user_id = ${u} RETURNING is_primary`;
  if (!d) return refuse('not_yours');
  let promoted = null;
  if (d.is_primary) {
    const [p] = await sql`
      UPDATE bracket_entries SET is_primary = true, updated_at = now()
       WHERE id = (SELECT id FROM bracket_entries WHERE contest_id = ${c.id} AND user_id = ${u} ORDER BY created_at ASC, id ASC LIMIT 1)
      RETURNING id`;
    promoted = p ? Number(p.id) : null;
  }
  await mirrorPrimary(c.id, u);
  return { ok: true, promoted };
}

/** Make one of your brackets the primary (before the lock). */
export async function setPrimaryBracket(uid, entryId, opts = {}) {
  const door = await entryDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const { c, uid: u } = door;
  const [mine] = await sql`SELECT id FROM bracket_entries WHERE id = ${Number(entryId)} AND contest_id = ${c.id} AND user_id = ${u}`;
  if (!mine) return refuse('not_yours');
  // Two statements: the partial unique index (one primary per player) is checked row by row.
  await sql`UPDATE bracket_entries SET is_primary = false, updated_at = now() WHERE contest_id = ${c.id} AND user_id = ${u} AND is_primary AND id <> ${mine.id}`;
  await sql`UPDATE bracket_entries SET is_primary = true, updated_at = now() WHERE id = ${mine.id}`;
  await mirrorPrimary(c.id, u);
  return { ok: true, id: Number(mine.id) };
}
