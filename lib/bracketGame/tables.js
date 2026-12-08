// lib/bracketGame/tables.js - is migration 160 (bracket_entries) on THIS database, and the two moves that keep
// contest_entries in step with it. DB.
//
// THE GAP. The code deploys at merge; the migration is applied later, from the Approvals card. Until then
// every path runs in LEGACY mode: one bracket per player, on contest_entries, exactly as before. The probe is
// cached - a positive answer forever (a table does not go away), a negative one for 30 seconds - and a probe
// that ERRORS is thrown, never read as "absent": a save must not quietly take the legacy path on a flap.
//
// ADOPTION. A contest_entries row of a bracket contest with no bracket_entries row for that (contest, user)
// is a bracket that landed before the migration (or in the gap): it becomes 'My bracket', primary, before any
// read or settle. MIRROR. contest_entries holds a copy of the PRIMARY bracket (lineup, meta, submitted_at and,
// once settled, score / max_score / ranks); an empty primary has no copy.

import { sql } from '../db.js';

export const NEGATIVE_MS = 30_000;

/** A cached "does this table exist" probe. `check` -> boolean; `now` is injectable. */
export function makeProbe(check, { now = () => Date.now(), negativeMs = NEGATIVE_MS } = {}) {
  let positive = false; let negativeAt = -Infinity;
  return async function present() {
    if (positive) return true;
    if (now() - negativeAt < negativeMs) return false;
    const ok = (await check()) === true;
    if (ok) positive = true; else negativeAt = now();
    return ok;
  };
}

export const bracketEntriesPresent = makeProbe(async () => {
  const [r] = await sql`SELECT to_regclass('public.bracket_entries') IS NOT NULL AS ok`;
  return r?.ok === true;
});

/** `override` (tests) wins; else the cached probe. */
export const entriesOn = async (override) => (typeof override === 'boolean' ? override : bracketEntriesPresent());

/** contest_entries rows with no bracket_entries row -> bracket #1 'My bracket', primary. Cheap and idempotent. */
export async function adoptOrphans(contestId) {
  await sql`
    INSERT INTO bracket_entries (contest_id, user_id, name, is_primary, lineup, meta, score, max_score, ranks, submitted_at, created_at)
    SELECT e.contest_id, e.user_id, 'My bracket', true, COALESCE(e.lineup, '{}'::jsonb), COALESCE(e.meta, '{}'::jsonb),
           e.score, e.max_score, e.ranks, e.submitted_at, e.created_at
      FROM contest_entries e
     WHERE e.contest_id = ${Number(contestId)}
       AND NOT EXISTS (SELECT 1 FROM bracket_entries b WHERE b.contest_id = e.contest_id AND b.user_id = e.user_id)
    ON CONFLICT DO NOTHING`;
}

const adopted = new Set();
/** READS: adopt once per contest per process (a write path or settle calls adoptOrphans itself, every time). */
export async function adoptOnce(contestId) {
  const k = Number(contestId);
  if (adopted.has(k)) return;
  await adoptOrphans(k);
  adopted.add(k);
}

/** Test hook: forget which contests this process has adopted (so the next read adopts again). */
export function forgetAdoption() { adopted.clear(); }

/**
 * Run statements as ONE transaction behind a per-(contest, user) advisory lock, so two taps on the same
 * player's brackets (create / set primary) serialise. `build()` returns the statements (sql`...` promises are
 * lazy: they are only sent as part of the batch). Returns the results of the statements after the lock.
 */
export async function withUserLock(contestId, userId, build) {
  const res = await sql.transaction([sql`SELECT pg_advisory_xact_lock(${Number(contestId)}, ${Number(userId)})`, ...build()]);
  return res.slice(1);
}

/** Make contest_entries(contest, user) a copy of the user's primary bracket, or remove it when there is none with picks. */
export async function mirrorPrimary(contestId, userId) {
  const c = Number(contestId); const u = Number(userId);
  await sql`
    INSERT INTO contest_entries (contest_id, user_id, lineup, meta, submitted_at, score, max_score, ranks)
    SELECT contest_id, user_id, lineup, meta, submitted_at, score, max_score, ranks
      FROM bracket_entries WHERE contest_id = ${c} AND user_id = ${u} AND is_primary AND submitted_at IS NOT NULL
    ON CONFLICT (contest_id, user_id) DO UPDATE
       SET lineup = EXCLUDED.lineup, meta = EXCLUDED.meta, submitted_at = EXCLUDED.submitted_at,
           score = EXCLUDED.score, max_score = EXCLUDED.max_score, ranks = EXCLUDED.ranks, updated_at = now()`;
  await sql`
    DELETE FROM contest_entries
     WHERE contest_id = ${c} AND user_id = ${u}
       AND NOT EXISTS (SELECT 1 FROM bracket_entries WHERE contest_id = ${c} AND user_id = ${u} AND is_primary AND submitted_at IS NOT NULL)`;
}

/** After settle: copy every primary's score / max_score / ranks onto its contest_entries mirror. */
export async function mirrorSettled(contestId) {
  await sql`
    UPDATE contest_entries e SET score = b.score, max_score = b.max_score, ranks = b.ranks
      FROM bracket_entries b
     WHERE b.contest_id = e.contest_id AND b.user_id = e.user_id AND b.is_primary AND e.contest_id = ${Number(contestId)}`;
}
