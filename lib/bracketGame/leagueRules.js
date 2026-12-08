// lib/bracketGame/leagueRules.js - A LEAGUE'S BRACKET RULES and WHICH BRACKETS COUNT IN IT. DB (+ one PURE selector).
//
// Rules live in league_bracket_settings (owner writes, until the contest lock, then FROZEN: the writer
// refuses); no row = DEFAULT_RULES. A member's chosen brackets live in league_bracket_entries; none chosen =
// their primary. A cap lowered below a member's chosen count keeps only the first <cap>: primary first, then
// oldest. All of it needs migration 160: with the tables missing the rules are the defaults and every
// writer refuses with "opens shortly" - the board still works, on one bracket each.

import { sql } from '../db.js';
import { bracketAccess } from './flag.js';
import { bracketContest } from './contest.js';
import { cfbSeasonOf } from '../football/advance.js';
import { DEFAULT_RULES, validateRules } from './scoring.js';
import { entriesOn, adoptOrphans } from './tables.js';
import { leagueForOwnerSettings } from '../leagues/scopeSwitch.js';
import { boardLeagues } from '../leagues/scope.js';
import { leaguesForBoard } from '../leagues/boardScope.js';
import { REFUSALS } from '../leagues/code.js';

export const LEAGUE_REFUSAL = Object.freeze({
  signed_out: 'Sign in first.',
  closed: 'The Bracket is not open yet.',
  no_contest: 'There is no bracket yet.',
  locked: 'The bracket is locked. League rules and entries are frozen.',
  not_yet: 'League bracket settings open shortly. Check back soon.',
  not_owner: REFUSALS.not_owner,
  not_member: 'You are not in that league.',
  not_yours: 'One of those brackets is not yours.',
  not_here: 'That league does not play The Bracket.',
});
const refuse = (reason, line) => ({ ok: false, reason, line: line ?? LEAGUE_REFUSAL[reason] });

const rulesFromRow = (r) => (r ? {
  maxEntries: Number(r.max_entries), preset: r.scoring_preset,
  roundPoints: Array.isArray(r.round_points) ? r.round_points.map(Number) : null, tiebreak: r.tiebreak,
} : { ...DEFAULT_RULES });

/** Rules for many leagues at once: Map(leagueId -> rules). Tables missing -> every league on the defaults. */
export async function leagueRulesMany(leagueIds, contestId, { present } = {}) {
  const out = new Map((leagueIds ?? []).map((id) => [Number(id), { ...DEFAULT_RULES }]));
  if (!out.size || !(await entriesOn(present))) return out;
  const rows = await sql`SELECT league_id, max_entries, scoring_preset, round_points, tiebreak FROM league_bracket_settings
                          WHERE contest_id = ${Number(contestId)} AND league_id = ANY(${[...out.keys()]}::int[])`;
  for (const r of rows) out.set(Number(r.league_id), rulesFromRow(r));
  return out;
}

export async function leagueRules(leagueId, contestId, opts = {}) {
  return (await leagueRulesMany([leagueId], contestId, opts)).get(Number(leagueId));
}

/** Chosen brackets of one league: [{ userId, entryId }]. */
export async function leagueChosen(leagueId, contestId, { present } = {}) {
  if (!(await entriesOn(present))) return [];
  const rows = await sql`SELECT user_id, entry_id FROM league_bracket_entries WHERE league_id = ${Number(leagueId)} AND contest_id = ${Number(contestId)}`;
  return rows.map((r) => ({ userId: Number(r.user_id), entryId: Number(r.entry_id) }));
}

const order = (a, b) => (b.primary === true) - (a.primary === true)
  || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) || (Number(a.entryId ?? 0) - Number(b.entryId ?? 0));

/**
 * PURE. The brackets that count in a league: its members' (never the house), each member's CHOSEN brackets
 * that still exist - else their primary - and at most `cap` per member: primary first, then oldest.
 * @param entries  entriesFor() rows ({ userId, entryId, primary, createdAt, isHouse })
 * @param members  Set of user ids | null (= everyone)
 * @param chosen   [{ userId, entryId }]
 */
export function selectLeagueEntries(entries, members, chosen, cap) {
  const by = new Map();
  for (const e of entries) {
    if (e.isHouse || (members && !members.has(e.userId))) continue;
    if (!by.has(e.userId)) by.set(e.userId, []);
    by.get(e.userId).push(e);
  }
  const want = new Map();
  for (const c of chosen ?? []) { if (!want.has(c.userId)) want.set(c.userId, new Set()); want.get(c.userId).add(c.entryId); }
  const out = [];
  for (const [uid, list] of by) {
    const picked = want.has(uid) ? list.filter((e) => e.entryId != null && want.get(uid).has(e.entryId)) : [];
    const base = picked.length ? picked : list.filter((e) => e.primary !== false).slice(0, 1);
    out.push(...[...base].sort(order).slice(0, Math.max(1, Number(cap) || 1)));
  }
  return out;
}

async function leagueDoor(uid, { env = process.env, now = new Date(), contest = null, season = null, present } = {}) {
  if (uid == null) return { refusal: refuse('signed_out') };
  if (!bracketAccess({ env, userId: uid }).enter) return { refusal: refuse('closed') };
  const c = contest ?? await bracketContest('cfb', season ?? cfbSeasonOf(now));
  if (!c) return { refusal: refuse('no_contest') };
  if (now >= new Date(c.locksAt)) return { refusal: refuse('locked') };
  if (!(await entriesOn(present))) return { refusal: refuse('not_yet') };
  return { c, uid: Number(uid) };
}

/** Owner only. Validates against the contest's shape; the write itself carries owner_id. */
export async function setLeagueRules(uid, leagueId, rawRules, opts = {}) {
  const door = await leagueDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const lg = await leagueForOwnerSettings(door.uid, leagueId);
  if (!lg) return refuse('not_owner');
  if (!boardLeagues([{ scope: lg.scope, gameRows: lg.gameRows }], 'bracket', 'cfb').length) return refuse('not_here');
  const v = validateRules(rawRules, door.c.shape);
  if (!v.ok) return v;
  const r = v.rules;
  const rows = await sql`
    INSERT INTO league_bracket_settings (league_id, contest_id, max_entries, scoring_preset, round_points, tiebreak, updated_by, updated_at)
    SELECT l.id, ${door.c.id}, ${r.maxEntries}, ${r.preset}, ${r.roundPoints}::int[], ${r.tiebreak}, ${door.uid}, now()
      FROM player_leagues l WHERE l.id = ${Number(leagueId)} AND l.owner_id = ${door.uid}
    ON CONFLICT (league_id, contest_id) DO UPDATE
       SET max_entries = EXCLUDED.max_entries, scoring_preset = EXCLUDED.scoring_preset, round_points = EXCLUDED.round_points,
           tiebreak = EXCLUDED.tiebreak, updated_by = EXCLUDED.updated_by, updated_at = now()
    RETURNING league_id`;
  return rows.length ? { ok: true, rules: r } : refuse('not_owner');
}

/** A member picks which of their brackets count in a league, up to its cap. [] = back to the default (the primary). */
export async function setLeagueEntries(uid, leagueId, entryIds, opts = {}) {
  const door = await leagueDoor(uid, opts);
  if (door.refusal) return door.refusal;
  const lid = Number(leagueId);
  const mine = await leaguesForBoard(door.uid, 'bracket', 'cfb');
  if (!mine.some((l) => Number(l.id) === lid)) return refuse('not_member');
  const ids = [...new Set((Array.isArray(entryIds) ? entryIds : []).map(Number))];
  if (ids.some((n) => !Number.isInteger(n) || n <= 0)) return refuse('not_yours');
  const { maxEntries: cap } = await leagueRules(lid, door.c.id, opts);
  if (ids.length > cap) return refuse('over_cap', `This league counts up to ${cap} bracket${cap === 1 ? '' : 's'} each.`);
  await adoptOrphans(door.c.id);
  if (ids.length) {
    const own = await sql`SELECT id FROM bracket_entries WHERE contest_id = ${door.c.id} AND user_id = ${door.uid} AND id = ANY(${ids}::int[])`;
    if (own.length !== ids.length) return refuse('not_yours');
  }
  await sql`DELETE FROM league_bracket_entries WHERE league_id = ${lid} AND contest_id = ${door.c.id} AND user_id = ${door.uid}`;
  if (ids.length) {
    await sql`
      INSERT INTO league_bracket_entries (league_id, entry_id, user_id, contest_id)
      SELECT ${lid}, id, user_id, contest_id FROM bracket_entries
       WHERE contest_id = ${door.c.id} AND user_id = ${door.uid} AND id = ANY(${ids}::int[])
      ON CONFLICT DO NOTHING`;
  }
  return { ok: true, entryIds: ids };
}
