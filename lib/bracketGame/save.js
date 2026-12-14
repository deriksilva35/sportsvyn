// lib/bracketGame/save.js - the save rules, behind the server action. DB.
//
// EVERY REFUSAL IS SERVER-SIDE: signed out, the flag off (admin preview passes),
// now >= locks_at, an unknown slot, a pick that is not one of its slot's two
// teams, a malformed tiebreak. Flow-forward clears are applied here too (a later
// pick whose team no longer reaches its slot is dropped and reported), so nothing
// impossible is ever stored. Partial saves are allowed; the tiebreak is both
// numbers or neither.

import { sql } from '../db.js';
import { bracketAccess } from './flag.js';
import { bracketContest } from './contest.js';
import { prune, cleanTiebreak, progress } from './picks.js';
import { cfbSeasonOf } from '../football/advance.js';
import { entriesOn, adoptOrphans, mirrorPrimary } from './tables.js';
import { parseEntryId } from './hrefs.js';

export const REFUSAL = Object.freeze({
  signed_out: 'Sign in to fill out your bracket.',
  closed: 'The Bracket is not open yet.',
  no_contest: 'There is no bracket to fill out yet.',
  locked: 'The bracket is locked. Picks closed at the first kickoff.',
  bad_picks: 'That pick is not possible in this bracket.',
  bad_tiebreak: 'The tiebreak is the title game score: whole numbers, the champion higher.',
  not_yours: 'That bracket is not yours.',
});

/**
 * @param uid    the signed-in user id (null = signed out)
 * @param input  { picks: {slotId: teamId}, tiebreak: {champ, opp} | null, entryId?: the bracket being saved (default: the primary, else the oldest) }
 * A save NEVER changes where a bracket plays (placements.js).
 * @param opts   { env, now, contest, season, present } (tests inject; the action passes none; present forces legacy mode)
 * @returns {{ ok: true, picks, tiebreak, made, total, cleared: string[] } | { ok: false, reason, line }}
 */
export async function saveBracketEntry(uid, { picks = {}, tiebreak = null, entryId = null } = {}, { env = process.env, now = new Date(), contest = null, season = null, present } = {}) {
  const refuse = (reason) => ({ ok: false, reason, line: REFUSAL[reason] });
  if (uid == null) return refuse('signed_out');
  if (!bracketAccess({ env, userId: uid }).enter) return refuse('closed');
  const c = contest ?? await bracketContest('cfb', season ?? cfbSeasonOf(now));
  if (!c) return refuse('no_contest');
  if (now >= new Date(c.locksAt)) return refuse('locked');

  if (picks == null || typeof picks !== 'object' || Array.isArray(picks)) return refuse('bad_picks');
  const { picks: clean, cleared, unknown } = prune(c.shape, c.field, picks);
  if (unknown.length) return refuse('bad_picks');
  // A cleared pick in a slot whose sides are both seeds (round 1) was never possible: refuse. A cleared
  // pick LATER in the bracket is flow-forward (its team no longer reaches it): dropped, reported.
  const firstSlots = new Set(c.shape.slots.filter((s) => s.a.seed != null && s.b.seed != null).map((s) => s.id));
  if (cleared.some((id) => firstSlots.has(id))) return refuse('bad_picks');
  const rawTb = tiebreak == null || (tiebreak.champ === '' && tiebreak.opp === '') || (tiebreak.champ == null && tiebreak.opp == null) ? null : tiebreak;
  const tb = rawTb == null ? null : cleanTiebreak(rawTb);
  if (rawTb != null && !tb) return refuse('bad_tiebreak');

  const metaJson = JSON.stringify(tb ? { tiebreak: tb } : {});
  const at = new Date(now).toISOString();
  if (await entriesOn(present)) {
    const u = Number(uid);
    await adoptOrphans(c.id);
    let target = null;
    if (entryId != null && entryId !== '') {
      const id = parseEntryId(entryId);
      if (id == null) return refuse('not_yours');
      [target] = await sql`SELECT id, is_primary FROM bracket_entries WHERE id = ${id} AND contest_id = ${c.id} AND user_id = ${u}`;
      if (!target) return refuse('not_yours');
    } else {
      [target] = await sql`SELECT id, is_primary FROM bracket_entries WHERE contest_id = ${c.id} AND user_id = ${u} ORDER BY is_primary DESC, created_at ASC, id ASC LIMIT 1`;
      if (!target) {
        // A first save with no bracket yet: 'My bracket', in NO contest (join-first: a save never enters one; the
        // pick screen offers the contests). A racing twin loses on the unique index and re-reads.
        await sql`INSERT INTO bracket_entries (contest_id, user_id, name, is_primary) VALUES (${c.id}, ${u}, 'My bracket', false) ON CONFLICT DO NOTHING`;
        [target] = await sql`SELECT id, is_primary FROM bracket_entries WHERE contest_id = ${c.id} AND user_id = ${u} ORDER BY is_primary DESC, created_at ASC, id ASC LIMIT 1`;
      }
    }
    await sql`
      UPDATE bracket_entries
         SET lineup = ${JSON.stringify(clean)}::jsonb, meta = (meta - 'tiebreak') || ${metaJson}::jsonb,
             submitted_at = ${at}, updated_at = now()
       WHERE id = ${target.id}`;
    if (target.is_primary) await mirrorPrimary(c.id, u);
    return { ok: true, picks: clean, tiebreak: tb, ...progress(c.shape, clean), cleared, entryId: Number(target.id) };
  }

  await sql`
    INSERT INTO contest_entries (contest_id, user_id, lineup, meta, submitted_at)
    VALUES (${c.id}, ${Number(uid)}, ${JSON.stringify(clean)}::jsonb, ${metaJson}::jsonb, ${at})
    ON CONFLICT (contest_id, user_id) DO UPDATE
       SET lineup = EXCLUDED.lineup,
           meta = (contest_entries.meta - 'tiebreak') || EXCLUDED.meta,
           submitted_at = EXCLUDED.submitted_at, updated_at = now()`;
  return { ok: true, picks: clean, tiebreak: tb, ...progress(c.shape, clean), cleared };
}
