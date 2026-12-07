// lib/bracketGame/contest.js - THE CONTEST SPINE for The Bracket. DB.
//
// ONE contests row per (game_type 'bracket', sport, season_year, week 1)
// (idx_contests_week); one contest_entries row per user (lineup = picks,
// meta.tiebreak, score / max_score / ranks written by settle). No migration.
//
//   ensureBracketContest(sport, season)   create / re-time it from the stored seeds, file the house
//   bracketContest(sport, season)         read it, shaped for the engine
//   myEntry(uid, contest)                 the reader's own entry
//   entriesFor(contest)                   every entry (privacy is board.js's job, not this reader's)
//   entryByHandle(contest, handle)
//
// contests.board IS AN ARRAY for every game (the Run's lesson: a query calls
// jsonb_array_length on it without asking which game), so the FIELD is the board
// - [{ seed, teamId, abbr, name, colors }] - and the SHAPE rides in meta.shape.

import { sql } from '../db.js';
import { validateField } from '../football/bracket.js';
import { cfpShape, shapeByKey } from './shape.js';
import { complete, progress, cleanTiebreak } from './picks.js';

export const BRACKET_GAME = 'bracket';
export const BRACKET_WEEK = 1;
/** Fri 18 Dec 2026, 5:00 PM PT - the CFP's first first-round kickoff, until a real kickoff exists. */
export const BRACKET_LOCK = Object.freeze({ 2026: '2026-12-19T01:00:00Z' });
const SETTLE_AFTER_MS = 60 * 24 * 3_600_000;

const iso = (d) => new Date(d).toISOString();

/** The earliest first-round kickoff in matches (a TBD-flagged one is no kickoff), or null. */
export async function firstKickoffFor(season) {
  const rows = await sql`
    SELECT m.kickoff_at FROM matches m JOIN leagues l ON l.id = m.league_id AND l.slug = 'cfb'
     WHERE m.season_year = ${Number(season)} AND m.season_phase = 'POST' AND m.stage = 'first_round'
       AND m.kickoff_at IS NOT NULL AND COALESCE((m.metadata->>'kickoff_tbd')::boolean, false) = false
     ORDER BY m.kickoff_at ASC LIMIT 1`;
  return rows[0]?.kickoff_at ? iso(rows[0].kickoff_at) : null;
}

/**
 * The 12 stored seeds (team_records.playoff_seed, written by the bracket stager) - the same read as
 * lib/run/create.js seedsFor('cfb'), kept here because importing create.js would drag the BDL feed
 * into services/cfb-advance's import graph (lib/bdl/census.test.mjs 4b wants a scope for that).
 */
export async function storedSeeds(season) {
  const rows = await sql`
    SELECT tr.team_id, tr.playoff_seed AS seed, t.abbreviation, COALESCE(t.short_name, t.name) AS name,
           t.color_primary AS c1, t.color_secondary AS c2
      FROM team_records tr
      JOIN leagues l ON l.id = tr.league_id AND l.slug = 'cfb'
      JOIN teams t ON t.id = tr.team_id
     WHERE tr.season = ${Number(season)} AND tr.season_type = 'regular' AND tr.playoff_seed BETWEEN 1 AND 12`;
  return rows.map((r) => ({
    teamId: r.team_id, abbr: r.abbreviation, name: r.name, seed: Number(r.seed),
    colors: r.c1 && r.c2 ? { primary: r.c1, secondary: r.c2 } : null,
  }));
}

/** PURE. The stored seeds -> the field the board freezes, or null unless it is exactly seeds 1-12. */
export function fieldFromSeeds(seeds = []) {
  const errs = validateField(new Map(seeds.map((s) => [s.teamId, s.seed])));
  if (errs.length || seeds.length !== 12) return null;
  return seeds.map((s) => ({ seed: s.seed, teamId: Number(s.teamId), abbr: s.abbr ?? null, name: s.name ?? null, colors: s.colors ?? null }))
    .sort((a, b) => a.seed - b.seed);
}

/** The engine's view of a contests row. */
export function shapeContest(row) {
  if (!row) return null;
  const clubs = Array.isArray(row.board) ? row.board : [];
  const shape = row.meta?.shape ?? shapeByKey(row.meta?.shapeKey) ?? cfpShape();
  return {
    id: row.id, sport: row.sport, season: row.season_year, shape, clubs,
    field: new Map(clubs.map((c) => [Number(c.seed), Number(c.teamId)])),
    teams: new Map(clubs.map((c) => [Number(c.teamId), c])),
    opensAt: iso(row.opens_at), locksAt: iso(row.locks_at), settled: row.settled === true, meta: row.meta ?? {},
  };
}

/** The contest for (sport, season), or null. */
export async function bracketContest(sport = 'cfb', season) {
  const [row] = await sql`
    SELECT id, sport, season_year, board, meta, opens_at, locks_at, settled
      FROM contests WHERE game_type = 'bracket' AND sport = ${sport} AND season_year = ${Number(season)} AND week = 1`;
  return shapeContest(row);
}

/**
 * Create the contest, move its lock to the real first kickoff, file the house.
 * Safe to call on every cfb-advance run. opts (tests): seeds, firstKickoff, now, fileHouse, fallbackLock.
 *
 * THE FIELD IS SET WHEN THE 12 SEEDS ARE STORED - nothing here waits for CFBD to list a game (7 Dec
 * 2026: CFBD listed none, and the bracket must still open). With no first-round kickoff in matches the
 * lock is BRACKET_LOCK[season] (the announced first kickoff); it moves to the real one once games exist.
 * @returns {{ created, id?, reason?, locksAt?, moved?, house? }}
 */
export async function ensureBracketContest(sport = 'cfb', season, { now = new Date(), seeds = null, firstKickoff, fileHouse = true, fallbackLock } = {}) {
  if (sport !== 'cfb') return { created: false, reason: 'unsupported-sport' };
  const [existing] = await sql`
    SELECT id, locks_at FROM contests WHERE game_type = 'bracket' AND sport = ${sport} AND season_year = ${Number(season)} AND week = 1`;
  const real = firstKickoff === undefined ? await firstKickoffFor(season) : firstKickoff;
  const fallback = fallbackLock ?? BRACKET_LOCK[season] ?? null;
  const locksAt = real ?? fallback;

  if (existing) {
    let moved = false;
    // A lock moves only while it is still ahead: a lock that has passed never reopens the bracket.
    if (real && iso(existing.locks_at) !== real && now < new Date(existing.locks_at) && now < new Date(real)) {
      await sql`UPDATE contests SET locks_at = ${real}, settles_at = ${iso(new Date(real).getTime() + SETTLE_AFTER_MS)} WHERE id = ${existing.id}`;
      moved = true;
    }
    const house = fileHouse ? await fileBracketHouse(existing.id, { now }).catch((e) => ({ error: String(e?.message ?? e).slice(0, 120) })) : null;
    return { created: false, id: existing.id, reason: 'exists', moved, house };
  }

  const stored = seeds ?? await storedSeeds(season);
  const field = fieldFromSeeds(stored);
  if (!field) return { created: false, reason: 'seeds-incomplete', have: stored.length };
  if (!locksAt) return { created: false, reason: 'no-lock-time' };
  const shape = cfpShape();
  const [r] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, meta)
    VALUES ('bracket', ${sport}, ${Number(season)}, 1, ${JSON.stringify(field)}::jsonb,
            ${iso(now)}, ${locksAt}, ${iso(new Date(locksAt).getTime() + SETTLE_AFTER_MS)},
            ${JSON.stringify({ shapeKey: shape.key, shape, season: Number(season), teams: field.length })}::jsonb)
    ON CONFLICT DO NOTHING
    RETURNING id`;
  if (!r) return { created: false, reason: 'raced' };
  const house = fileHouse ? await fileBracketHouse(r.id, { now }).catch((e) => ({ error: String(e?.message ?? e).slice(0, 120) })) : null;
  return { created: true, id: r.id, locksAt, house };
}

/**
 * File the house brackets, once each, before the lock. ON CONFLICT DO NOTHING: a re-run never
 * re-files or overwrites. THE HOMER SKIPS (no method). House rows are is_house users, which is
 * all lib/house/mark.js needs; board.js keeps them off league and crew boards.
 */
export async function fileBracketHouse(contestId, { now = new Date() } = {}) {
  const [row] = await sql`SELECT id, sport, season_year, board, meta, opens_at, locks_at, settled FROM contests WHERE id = ${Number(contestId)} AND game_type = 'bracket'`;
  const c = shapeContest(row);
  if (!c) return { filed: {}, reason: 'no contest' };
  if (now >= new Date(c.locksAt)) return { filed: {}, reason: 'locked' };
  const [{ PERSONAS, playsGame }, { ensureHouseAccounts }, { pickBracket }] = await Promise.all([
    import('../house/personas.js'), import('../house/accounts.js'), import('../house/pickBracket.js'),
  ]);
  const { byKey } = await ensureHouseAccounts(sql);
  const filed = {};
  for (const p of PERSONAS) {
    if (!playsGame(p.key, 'bracket')) { filed[p.key] = { skipped: 'does not play' }; continue; }
    const b = pickBracket(p.key, c.shape, c.field, c.id);
    if (!b) { filed[p.key] = { skipped: 'no method' }; continue; }
    const rows = await sql`
      INSERT INTO contest_entries (contest_id, user_id, lineup, meta, submitted_at)
      VALUES (${c.id}, ${byKey.get(p.key)}, ${JSON.stringify(b.picks)}::jsonb,
              ${JSON.stringify({ tiebreak: b.tiebreak, house: p.key })}::jsonb, ${iso(now)})
      ON CONFLICT (contest_id, user_id) DO NOTHING RETURNING id`;
    filed[p.key] = rows.length ? { ok: true, picks: Object.keys(b.picks).length } : { skipped: 'already filed' };
  }
  return { filed };
}

// ---------------------------------------------------------------------------
// READERS
// ---------------------------------------------------------------------------

/** An entry row -> { userId, picks, tiebreak, made, total, complete, submittedAt }. */
export function shapeEntry(row, shape) {
  const picks = row.lineup && typeof row.lineup === 'object' ? row.lineup : {};
  const tb = cleanTiebreak(row.meta?.tiebreak);
  const { made, total } = progress(shape, picks);
  return {
    userId: Number(row.user_id), picks, tiebreak: tb, made, total,
    complete: complete(shape, picks, tb), submittedAt: row.submitted_at ?? row.created_at ?? null,
  };
}

/** The reader's own entry, or null. */
export async function myEntry(uid, contest) {
  if (uid == null || !contest) return null;
  const [row] = await sql`SELECT user_id, lineup, meta, score, max_score, ranks, submitted_at, created_at FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${Number(uid)}`;
  return row ? shapeEntry(row, contest.shape) : null;
}

/** Every entry with its user: { ...entryView, handle, name, isHouse }. Visibility is NOT applied here (board.js does). */
export async function entriesFor(contest) {
  if (!contest) return [];
  const rows = await sql`
    SELECT e.user_id, e.lineup, e.meta, e.score, e.max_score, e.ranks, e.submitted_at, e.created_at,
           u.handle, u.name, u.is_house
      FROM contest_entries e LEFT JOIN users u ON u.id = e.user_id
     WHERE e.contest_id = ${contest.id}
     ORDER BY e.user_id ASC`;
  return rows.map((r) => ({ ...shapeEntry(r, contest.shape), handle: r.handle ?? null, name: r.name ?? null, isHouse: r.is_house === true }));
}

/** One user's entry by handle (case-insensitive), or null. */
export async function entryByHandle(contest, handle) {
  if (!contest || !handle) return null;
  const [row] = await sql`
    SELECT e.user_id, e.lineup, e.meta, e.submitted_at, e.created_at, u.handle, u.name, u.is_house
      FROM contest_entries e JOIN users u ON u.id = e.user_id
     WHERE e.contest_id = ${contest.id} AND lower(u.handle) = lower(${String(handle).replace(/^@/, '')})`;
  return row ? { ...shapeEntry(row, contest.shape), handle: row.handle, name: row.name ?? null, isHouse: row.is_house === true } : null;
}
