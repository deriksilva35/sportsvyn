// lib/leagues/invite.js - the league's door: the typed code, the link token,
// the cap, the start line, and the owner's reset. (Leagues V1, fri-1.)
//
// THE PATTERN IS lib/fantasy/leagueShare.js's: a refusal is a pure function of
// the row (joinRefusal, like inviteRefusal), the preview never writes, and a
// reset makes the old door simply not exist. What differs: a player league has
// ONE live code and ONE live token, kept on the league row itself - there is
// no invites table, so "revoked" is not a state, it is "no row matches".
//
// THE CAP IS A LOCK, NOT A PRE-CHECK. Two friends tapping the last spot at the
// same moment would both pass a count-then-insert. The join is one transaction:
// the league row is locked FOR UPDATE, then the insert re-counts under that
// lock (READ COMMITTED gives the second statement a fresh snapshot, so it sees
// the first joiner's commit) and inserts only below max_members, only through a
// door that still matches, and only before starts_at unless late joins are on.
// joinRefusal() runs first for the sentence; the insert's WHERE is the truth.
//
// NO JOIN BY LEAGUE ID. Ids are serial; every join here is keyed on a code or a
// token the owner handed out (lib/leagues/joinByCode.test.mjs walks the tree).

import { runBoardHrefFor } from '../run/leagueView.js';
import { BRACKET_LOCK } from '../bracketGame/contest.js';
import { cfbSeasonOf } from '../football/advance.js';
import crypto from 'node:crypto';
import { sql } from '../db.js';
import { CODE_ALPHABET, INVITE_TOKEN_LENGTH, REFUSALS, parseInviteKey } from './code.js';
import { gamesFromRows } from './settings.js';
import { makeJoinCode } from './core.js';
import { writeJoinEvent, writeJoinAttempt } from './events.js';
import { gameHeadline, joinedHref, isCrewLeague } from './gameHeadline.js';
import { wasRemoved } from './members.js';

export function makeInviteToken(rng = crypto.randomInt) {
  let out = '';
  for (let i = 0; i < INVITE_TOKEN_LENGTH; i += 1) out += CODE_ALPHABET[rng(CODE_ALPHABET.length)];
  return out;
}

/**
 * Why this reader cannot join, as a REFUSALS key - or null when they can.
 * Order: no league, already in (never refused), full, started.
 * `lg` needs members, max_members, late_joins, starts_at.
 */
export function joinRefusal(lg, { now = new Date(), already = false } = {}) {
  if (!lg) return 'no_league';
  if (already) return null;
  if (Number(lg.members) >= Number(lg.max_members)) return 'full';
  if (!lg.late_joins && lg.starts_at != null && new Date(lg.starts_at) <= new Date(now)) return 'started';
  return null;
}

async function leagueByKey(key) {
  if (!key) return null;
  const [lg] = await sql`
    SELECT l.id, l.name, l.owner_id, l.span, l.scoring, l.format, l.drop_worst,
           l.max_members, l.late_joins, l.starts_at, l.start_week, l.start_date,
           u.handle AS owner_handle, to_jsonb(l)->>'scope' AS scope,
           (SELECT count(*)::int FROM league_members m WHERE m.league_id = l.id) AS members
      FROM player_leagues l LEFT JOIN users u ON u.id = l.owner_id
     WHERE (${key.kind} = 'code' AND l.join_code = ${key.value})
        OR (${key.kind} = 'token' AND l.invite_token = ${key.value})
     LIMIT 1`;
  if (!lg) return null;
  const rows = await sql`SELECT game_type, sport FROM player_league_games WHERE league_id = ${lg.id}`;
  // A Run football league names its game (headline) and a join lands on Your six
  // (join-roundtrip, 6 Dec; it was the board since 3 Dec). boardHref is where a
  // member who is already in opens the league.
  return {
    ...lg, games: gamesFromRows(rows), headline: gameHeadline(rows), cfp: cfpRows(rows),
    landHref: joinedHref(lg.id, rows, process.env, { crew: isCrewLeague(lg.scope, rows) }), boardHref: runBoardHrefFor(lg.id, rows),
  };
}

async function isMember(leagueId, userId) {
  if (userId == null) return false;
  const [r] = await sql`SELECT 1 AS x FROM league_members WHERE league_id = ${leagueId} AND user_id = ${Number(userId)}`;
  return !!r;
}

/**
 * What a key-holder sees BEFORE joining. NO WRITE. The league is named even
 * when the answer is no - a full league should say which league is full.
 * Never returns the code, the token or the roster.
 * -> { ok, reason (REFUSALS key) | null, league | null, already }
 */
export async function invitePreview(rawKey, userId = null, { now = new Date() } = {}) {
  const key = parseInviteKey(rawKey);
  if (!key) return { ok: false, reason: 'not_a_code', league: null, already: false };
  const lg = await leagueByKey(key);
  if (!lg) return { ok: false, reason: key.kind === 'token' ? 'dead_link' : 'no_league', league: null, already: false };
  const already = await isMember(lg.id, userId);
  const reason = !already && userId != null && await wasRemoved(lg.id, userId) ? 'removed' : joinRefusal(lg, { now, already });
  return { ok: reason == null, reason, league: lg, already };
}

/**
 * Join through a code or a link token. -> { ok, leagueId, name, already } or
 * { ok: false, reason (a REFUSALS sentence), code (its key) }.
 */
export async function joinByInvite(userId, rawKey, { now = new Date() } = {}) {
  const fail = (k) => ({ ok: false, reason: REFUSALS[k] ?? REFUSALS.failed, code: k });
  const uid = userId == null ? NaN : Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return fail('signed_out');
  const key = parseInviteKey(rawKey);
  if (!key) return fail('not_a_code');
  const lg = await leagueByKey(key);
  if (!lg) {
    // No league to file it under (league_events needs one): the log line is all there is.
    console.warn('[league-join] refused', { userId: uid, reason: key.kind === 'token' ? 'dead_link' : 'no_league', via: key.kind });
    return fail(key.kind === 'token' ? 'dead_link' : 'no_league');
  }
  const via = key.kind === 'token' ? 'link' : 'code';
  // A KNOWN LEAGUE SAID NO: write it down (league_events join_refused), then answer.
  // The record never changes the answer - a write that fails (159 not applied yet,
  // a blip) is a log line.
  const refuse = async (k) => {
    console.warn('[league-join] refused', { leagueId: lg.id, userId: uid, reason: k, via });
    await writeJoinAttempt(lg.id, uid, { reason: k, via, now }).catch((e) => console.warn('[league-join] not recorded', { message: e?.message }));
    return fail(k);
  };
  try {
    return await joinKnown(lg, key, uid, { via, refuse });
  } catch (e) {
    console.error('[league-join] error', { leagueId: lg.id, userId: uid, via, message: e?.message });
    await writeJoinAttempt(lg.id, uid, { reason: 'failed', via, error: e?.message ?? e, now }).catch(() => {});
    throw e;
  }
}

async function joinKnown(lg, key, uid, { via, refuse }) {
  if (await isMember(lg.id, uid)) return { ok: true, leagueId: lg.id, name: lg.name, already: true, landHref: lg.landHref ?? null };
  if (await wasRemoved(lg.id, uid)) return refuse('removed');
  const pre = joinRefusal(lg);
  if (pre) return refuse(pre);

  const [, inserted] = await sql.transaction([
    sql`SELECT id FROM player_leagues WHERE id = ${lg.id} FOR UPDATE`,
    sql`
      INSERT INTO league_members (league_id, user_id)
      SELECT l.id, ${uid} FROM player_leagues l
       WHERE l.id = ${lg.id}
         AND ((${key.kind} = 'code' AND l.join_code = ${key.value})
           OR (${key.kind} = 'token' AND l.invite_token = ${key.value}))
         AND (SELECT count(*) FROM league_members m WHERE m.league_id = l.id) < l.max_members
         AND (l.late_joins OR l.starts_at IS NULL OR l.starts_at > now())
         AND NOT EXISTS (SELECT 1 FROM league_removals r WHERE r.league_id = l.id AND r.user_id = ${uid})
      ON CONFLICT DO NOTHING
      RETURNING user_id`,
  ], { isolationLevel: 'ReadCommitted' });
  if (inserted.length) {
    // "Latest in the league": the join line, written once (lib/leagues/events.js),
    // with the door it came through.
    await writeJoinEvent(lg.id, uid, { via }).catch(() => {});
    return { ok: true, leagueId: lg.id, name: lg.name, already: false, landHref: lg.landHref ?? null };
  }

  // Lost a race or a door: say which, from the state as it is now.
  if (await isMember(lg.id, uid)) return { ok: true, leagueId: lg.id, name: lg.name, already: true, landHref: lg.landHref ?? null };
  if (await wasRemoved(lg.id, uid)) return refuse('removed');
  const fresh = await leagueByKey(key);
  if (!fresh) return refuse(key.kind === 'token' ? 'dead_link' : 'no_league');
  return refuse(joinRefusal(fresh) ?? 'failed');
}

/**
 * THE OWNER'S RESET: a new code AND a new token, in one UPDATE, so there is no
 * moment where one door is new and the other old. The old ones match nothing
 * from the instant it commits. Retries on the (vanishingly rare) collision.
 */
export async function resetInvite(userId, leagueId, { rngCode, rngToken } = {}) {
  const uid = Number(userId);
  const [lg] = await sql`SELECT owner_id FROM player_leagues WHERE id = ${Number(leagueId)}`;
  // No league and not your league are ONE refusal: ids are serial, and a
  // distinct no_league here would tell any signed-in caller which ids exist
  // (sun-12 item 8). Only the owner learns anything from this action.
  if (!lg || lg.owner_id == null || Number(lg.owner_id) !== uid) return { ok: false, reason: REFUSALS.not_owner, code: 'not_owner' };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const [row] = await sql`
        UPDATE player_leagues
           SET join_code = ${makeJoinCode(rngCode)}, invite_token = ${makeInviteToken(rngToken)},
               code_reset_at = now()
         WHERE id = ${Number(leagueId)} AND owner_id = ${uid}
        RETURNING join_code, invite_token, code_reset_at`;
      if (!row) return { ok: false, reason: REFUSALS.not_owner, code: 'not_owner' };
      return { ok: true, joinCode: row.join_code, inviteToken: row.invite_token, resetAt: row.code_reset_at };
    } catch (e) {
      const m = String(e?.message ?? '');
      if (!m.includes('player_leagues_join_code_key') && !m.includes('player_leagues_invite_token_key')) throw e;
    }
  }
  return { ok: false, reason: REFUSALS.failed, code: 'failed' };
}

/** Where /j/<key> sends a reader who is ALREADY IN the league: its Run board, else the league home. PURE. */
export function memberLandHref(lg) {
  if (!lg?.id) return '/leagues';
  return lg.boardHref ?? `/leagues/${lg.id}`;
}

/** What a CFP invite needs to know about a league's game rows: Run CFP, Bracket, nothing else, the bracket lock. PURE. */
export function cfpRows(rows = [], now = new Date()) {
  const run = rows.some((r) => r.game_type === 'run' && r.sport === 'cfb');
  const bracket = rows.some((r) => r.game_type === 'bracket' && (r.sport == null || r.sport === 'cfb'));
  const only = rows.length > 0 && rows.every((r) => (r.game_type === 'run' && r.sport === 'cfb') || r.game_type === 'bracket');
  return { run, bracket, only, bracketLockAt: bracket ? BRACKET_LOCK[cfbSeasonOf(now)] ?? null : null };
}
