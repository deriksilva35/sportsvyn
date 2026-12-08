// lib/bracketGame/leagueRules.js - A LEAGUE'S BRACKET RULES and WHICH BRACKETS COUNT IN IT. DB (+ one PURE selector).
//
// Rules live in league_bracket_settings (owner writes, until the contest lock, then FROZEN: the writer
// refuses); no row = DEFAULT_RULES. WHICH BRACKETS COUNT is JOIN-FIRST (migration 161, placements.js): the
// brackets a member PLACED in this league, and nothing else - no fallback to the primary. A cap lowered below
// a member's placed count keeps only the first <cap>: primary first, then oldest. All of it needs migrations
// 160 + 161: with the tables missing the rules are the defaults and every writer refuses with "opens
// shortly" - the board still works, on one bracket each (legacy rows count everywhere).

import { sql } from '../db.js';
import { bracketAccess } from './flag.js';
import { bracketContest } from './contest.js';
import { cfbSeasonOf } from '../football/advance.js';
import { DEFAULT_RULES, validateRules } from './scoring.js';
import { entriesOn } from './tables.js';
import { leagueForOwnerSettings } from '../leagues/scopeSwitch.js';
import { boardLeagues } from '../leagues/scope.js';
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

const order = (a, b) => (b.primary === true) - (a.primary === true)
  || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) || (Number(a.entryId ?? 0) - Number(b.entryId ?? 0));

/**
 * PURE. The brackets that count in a league: its members' (never the house) that are PLACED in this league
 * (entry.placedIn holds the league id; a legacy row - placedIn null, before migration 161 - is its member's one
 * bracket and counts), at most `cap` per member: primary first, then oldest.
 * @param entries   entriesFor() rows ({ userId, entryId, primary, createdAt, isHouse, placedIn })
 * @param members   Set of user ids | null (= everyone)
 * @param leagueId  the league
 */
export function selectLeagueEntries(entries, members, leagueId, cap) {
  const by = new Map();
  const lid = Number(leagueId);
  for (const e of entries) {
    if (e.isHouse || (members && !members.has(e.userId))) continue;
    if (e.placedIn != null && !e.placedIn.includes(lid)) continue;
    if (!by.has(e.userId)) by.set(e.userId, []);
    by.get(e.userId).push(e);
  }
  const out = [];
  for (const [, list] of by) out.push(...[...list].sort(order).slice(0, Math.max(1, Number(cap) || 1)));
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
