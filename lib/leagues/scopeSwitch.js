// lib/leagues/scopeSwitch.js - the owner's League <-> Crew switch. Owner only; the UPDATE
// itself carries owner_id, so a stale page or a forged action changes nothing.
// player_league_games is NEVER touched: a league that goes crew and back keeps its own games.

import { sql } from '../db.js';
import { parseScope } from './leagueType.js';
import { REFUSALS } from './code.js';

/** -> { ok: true, scope } | { ok: false, reason, code } */
export async function setLeagueScope(userId, leagueId, rawScope) {
  const p = parseScope(rawScope);
  if (!p.ok || rawScope == null || rawScope === '') return { ok: false, reason: 'Pick a league or a crew', code: 'bad_scope' };
  const uid = Number(userId);
  const lid = Number(leagueId);
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(lid)) return { ok: false, reason: REFUSALS.not_owner, code: 'not_owner' };
  // No league and not your league are ONE refusal (ids are serial - lib/leagues/invite.js resetInvite).
  const rows = await sql`
    UPDATE player_leagues SET scope = ${p.scope}
     WHERE id = ${lid} AND owner_id = ${uid} AND kind = 'games'
    RETURNING id`;
  if (!rows.length) return { ok: false, reason: REFUSALS.not_owner, code: 'not_owner' };
  return { ok: true, scope: p.scope };
}

/** Owner-only read for the settings page: the league and its scope, or null (a non-owner, a non-member, no league). */
export async function leagueForOwnerSettings(userId, leagueId) {
  const uid = Number(userId);
  const lid = Number(leagueId);
  if (!Number.isInteger(uid) || !Number.isInteger(lid)) return null;
  const [lg] = await sql`
    SELECT l.id, l.name, l.join_code, l.invite_token, l.owner_id, l.max_members, l.late_joins, l.kind,
           to_jsonb(l)->>'scope' AS scope
      FROM player_leagues l
      JOIN league_members m ON m.league_id = l.id AND m.user_id = ${uid}
     WHERE l.id = ${lid} AND l.owner_id = ${uid}`;
  if (!lg) return null;
  const games = await sql`SELECT game_type, sport FROM player_league_games WHERE league_id = ${lid}`;
  const members = await sql`
    SELECT m.user_id, u.handle, u.name FROM league_members m JOIN users u ON u.id = m.user_id
     WHERE m.league_id = ${lid} ORDER BY m.joined_at`;
  return { ...lg, gameRows: games, members };
}
