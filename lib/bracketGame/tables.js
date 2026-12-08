// lib/bracketGame/tables.js - are migrations 160 (bracket_entries) AND 161 (bracket_placements) on THIS database,
// and the moves that keep contest_entries in step with them. DB.
//
// THE GAP. The code deploys at merge; the migrations are applied later, from the Approvals cards. Until BOTH
// are on, every path runs in LEGACY mode: one bracket per player, on contest_entries, in the Sportsvyn
// contest, exactly as before (migration 161 carries any save made meanwhile across). The probe is
// cached - a positive answer forever (a table does not go away), a negative one for 30 seconds - and a probe
// that ERRORS is thrown, never read as "absent": a save must not quietly take the legacy path on a flap.
//
// ADOPTION. A contest_entries row of a bracket contest with no bracket_entries row for that (contest, user)
// is a bracket that landed before the migrations (or in the gap): it becomes 'My bracket', primary, placed in
// the Sportsvyn contest (it was there) and in every league that plays The Bracket the player is in (their
// primary played there) - exactly where it showed before. MIRROR. contest_entries holds a copy of the PRIMARY
// bracket (lineup, meta, submitted_at and, once settled, score / max_score / ranks) only while that primary is
// placed in the Sportsvyn contest; an empty primary, or none, has no copy.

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
  const [r] = await sql`SELECT to_regclass('public.bracket_entries') IS NOT NULL AND to_regclass('public.bracket_placements') IS NOT NULL AS ok`;
  return r?.ok === true;
});

/** `override` (tests) wins; else the cached probe. */
export const entriesOn = async (override) => (typeof override === 'boolean' ? override : bracketEntriesPresent());

/**
 * contest_entries rows with no bracket_entries row -> bracket #1 'My bracket', primary, in the Sportsvyn contest
 * and in each league playing The Bracket that the player is in (never the house). Cheap and idempotent: the
 * common case is one INSERT that adopts nothing.
 */
export async function adoptOrphans(contestId) {
  const made = await sql`
    WITH ins AS (
      INSERT INTO bracket_entries (contest_id, user_id, name, is_primary, lineup, meta, score, max_score, ranks, submitted_at, created_at)
      -- a house bracket is named for its persona ('The_Chalk' -> 'The Chalk', as fileBracketHouse names it)
      SELECT e.contest_id, e.user_id, CASE WHEN hu.is_house AND hu.handle IS NOT NULL THEN left(replace(hu.handle, '_', ' '), 30) ELSE 'My bracket' END,
             true, COALESCE(e.lineup, '{}'::jsonb), COALESCE(e.meta, '{}'::jsonb),
             e.score, e.max_score, e.ranks, e.submitted_at, e.created_at
        FROM contest_entries e LEFT JOIN users hu ON hu.id = e.user_id
       WHERE e.contest_id = ${Number(contestId)}
         AND NOT EXISTS (SELECT 1 FROM bracket_entries b WHERE b.contest_id = e.contest_id AND b.user_id = e.user_id)
      ON CONFLICT DO NOTHING
      RETURNING id, contest_id, user_id)
    , sv AS (INSERT INTO bracket_placements (entry_id, contest_id, user_id, league_id)
             SELECT id, contest_id, user_id, NULL FROM ins ON CONFLICT DO NOTHING RETURNING entry_id)
    SELECT ins.id, ins.user_id, u.is_house FROM ins LEFT JOIN users u ON u.id = ins.user_id`;
  for (const r of made) {
    if (r.is_house === true) continue;
    const { leaguesForBoard } = await import('../leagues/boardScope.js');
    const leagues = await leaguesForBoard(Number(r.user_id), 'bracket', 'cfb');
    if (!leagues.length) continue;
    await sql`
      INSERT INTO bracket_placements (entry_id, contest_id, user_id, league_id)
      SELECT ${Number(r.id)}, ${Number(contestId)}, ${Number(r.user_id)}, unnest(${leagues.map((l) => Number(l.id))}::int[])
      ON CONFLICT DO NOTHING`;
  }
  return made.length;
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

/** Make contest_entries(contest, user) a copy of the user's primary bracket - only while it has picks AND a
 *  Sportsvyn placement - or remove it when there is no such bracket. */
export async function mirrorPrimary(contestId, userId) {
  const c = Number(contestId); const u = Number(userId);
  await sql`
    INSERT INTO contest_entries (contest_id, user_id, lineup, meta, submitted_at, score, max_score, ranks)
    SELECT b.contest_id, b.user_id, b.lineup, b.meta, b.submitted_at, b.score, b.max_score, b.ranks
      FROM bracket_entries b
     WHERE b.contest_id = ${c} AND b.user_id = ${u} AND b.is_primary AND b.submitted_at IS NOT NULL
       AND EXISTS (SELECT 1 FROM bracket_placements p WHERE p.entry_id = b.id AND p.league_id IS NULL)
    ON CONFLICT (contest_id, user_id) DO UPDATE
       SET lineup = EXCLUDED.lineup, meta = EXCLUDED.meta, submitted_at = EXCLUDED.submitted_at,
           score = EXCLUDED.score, max_score = EXCLUDED.max_score, ranks = EXCLUDED.ranks, updated_at = now()`;
  await sql`
    DELETE FROM contest_entries
     WHERE contest_id = ${c} AND user_id = ${u}
       AND NOT EXISTS (SELECT 1 FROM bracket_entries b
                        WHERE b.contest_id = ${c} AND b.user_id = ${u} AND b.is_primary AND b.submitted_at IS NOT NULL
                          AND EXISTS (SELECT 1 FROM bracket_placements p WHERE p.entry_id = b.id AND p.league_id IS NULL))`;
}

/**
 * THE PRIMARY FOLLOWS THE SPORTSVYN CONTEST, as statements for withUserLock (one transaction): a primary that is
 * no longer placed in the Sportsvyn contest stops being primary, and a player with Sportsvyn brackets and no
 * primary gets their OLDEST Sportsvyn bracket as primary. Run after any change to placements or brackets.
 */
export function primaryStatements(contestId, userId) {
  const c = Number(contestId); const u = Number(userId);
  return [
    sql`UPDATE bracket_entries b SET is_primary = false, updated_at = now()
         WHERE b.contest_id = ${c} AND b.user_id = ${u} AND b.is_primary
           AND NOT EXISTS (SELECT 1 FROM bracket_placements p WHERE p.entry_id = b.id AND p.league_id IS NULL)`,
    sql`UPDATE bracket_entries SET is_primary = true, updated_at = now()
         WHERE id = (SELECT b.id FROM bracket_entries b JOIN bracket_placements p ON p.entry_id = b.id AND p.league_id IS NULL
                      WHERE b.contest_id = ${c} AND b.user_id = ${u} ORDER BY b.created_at ASC, b.id ASC LIMIT 1)
           AND NOT EXISTS (SELECT 1 FROM bracket_entries WHERE contest_id = ${c} AND user_id = ${u} AND is_primary)`,
  ];
}

/** After settle: copy every primary's score / max_score / ranks onto its contest_entries mirror. */
export async function mirrorSettled(contestId) {
  await sql`
    UPDATE contest_entries e SET score = b.score, max_score = b.max_score, ranks = b.ranks
      FROM bracket_entries b
     WHERE b.contest_id = e.contest_id AND b.user_id = e.user_id AND b.is_primary AND e.contest_id = ${Number(contestId)}`;
}
