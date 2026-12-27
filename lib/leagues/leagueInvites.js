// lib/leagues/leagueInvites.js - RUN IT BACK and NUDGE: the owner's re-run, the member's
// invite card, the crew's nudge. In-app only (rows in league_invites, migration 158); an
// invite is a CARD, nothing here ever adds anybody to a league except a member's own JOIN.
//
// BEFORE 158 IS APPLIED every read answers "nothing" and every write refuses with a plain
// sentence (lib/leagues/schemaGap.js) - the pages must not 500 over a table that arrives
// through an Approvals card after the deploy.
//
// EXPIRY: an invite is live until answered or its expires_at (the target game's lock). It is
// FILTERED by expires_at at read time (the truth), and a stale 'sent' row is flipped to
// 'expired' lazily by the next answer or sweep (expireStale) - never relied on for a read.

import { sql } from '../db.js';
import { createRunLeague } from './core.js';
import { boardLeagueHref } from '../run/leagueView.js';
import { joinByInvite } from './invite.js';
import { screenOf, isFootballSport } from '../run/footballScreens.js';
import { REFUSALS } from './code.js';
import { gameKey, gameName, gameVersion, gameHref, runBackBody, lockLabel } from './leagueType.js';
import { openGames, runBackTargets, runLeagueFinal, ownGameOpen } from './openGames.js';
import { GAP_REFUSAL, tolerateGap, refuseOnGap } from './schemaGap.js';
import { pageCatch } from '../games/lobbySection.js';

export const NUDGE_WINDOW_HOURS = 24;
const NUDGE_FALLBACK_HOURS = 48;

const num = (v) => Number(v);

// ---------------------------------------------------------------------------
// THE OWNER'S CARD
// ---------------------------------------------------------------------------

/** Run-back children of a league: [{ id, game_type, sport }] (the games each already covers). */
async function childrenOf(leagueId) {
  return tolerateGap(() => sql`
    SELECT c.id, g.game_type, g.sport
      FROM player_leagues c JOIN player_league_games g ON g.league_id = c.id
     WHERE c.run_back_of = ${num(leagueId)}`, []);
}

/**
 * What the owner's RUN IT BACK card says, or null (nothing to offer). Owner of a LEAGUE (a crew
 * is already every game) with another game open that it is not in and has not already run back to.
 * `league`: leagueDetail's row (id, owner_id, kind, games, scope?, members, start_season?).
 * -> { target, final, memberCount, others }
 */
export async function runBackOffer(userId, league, { now = new Date(), open = null, scope = null } = {}) {
  if (!league || league.kind !== 'games') return null;
  if (league.owner_id == null || num(league.owner_id) !== num(userId)) return null;
  if (scope === 'crew') return null;
  const gameRows = await sql`SELECT game_type, sport FROM player_league_games WHERE league_id = ${num(league.id)}`;
  const kids = await childrenOf(league.id);
  const taken = new Set(kids.map((k) => gameKey(k.game_type, k.sport)));
  const openNow = open ?? await openGames({ now }).catch(pageCatch('leagues:openGames', { service: 'page', route: '/leagues' }, []));
  if (ownGameOpen(openNow, gameRows)) return null; // its own round is open to pick: not the time to run it back
  const [target] = runBackTargets(openNow, gameRows, taken);
  if (!target) return null;
  // FINAL: the league's own Run is over (a league with no Run is never "final" - the card shows on "another game is open").
  const run = gameRows.find((g) => g.game_type === 'run');
  const [lg] = run ? await sql`SELECT start_season FROM player_leagues WHERE id = ${num(league.id)}` : [];
  const final = run ? await runLeagueFinal(run.sport, lg?.start_season).catch(pageCatch('leagues:runLeagueFinal', { service: 'page', route: '/leagues' }, false)) : false;
  const memberCount = league.members?.length ?? 0;
  return { target, final, memberCount, others: Math.max(0, memberCount - 1), fromGame: run ?? gameRows[0] ?? null };
}

/**
 * RUN IT BACK. A NEW league: same name, the target game, scope 'league', run_back_of = this one, the
 * same owner; one 'run_back' invite per OTHER member; nobody is added; the old league is untouched.
 * -> { ok, leagueId, joinCode, invites } | { ok: false, reason, code }
 */
export async function runItBack(userId, oldLeagueId, targetKey, { now = new Date(), open = null } = {}) {
  const uid = num(userId);
  const [old] = await sql`
    SELECT id, name, owner_id, kind FROM player_leagues WHERE id = ${num(oldLeagueId)}`;
  if (!old || old.kind !== 'games' || old.owner_id == null || num(old.owner_id) !== uid) {
    return { ok: false, reason: REFUSALS.not_owner, code: 'not_owner' };
  }
  const gameRows = await sql`SELECT game_type, sport FROM player_league_games WHERE league_id = ${old.id}`;
  const kids = await childrenOf(old.id);
  const taken = new Set(kids.map((k) => gameKey(k.game_type, k.sport)));
  const openNow = open ?? await openGames({ now }).catch(pageCatch('leagues:openGames', { service: 'page', route: '/leagues' }, []));
  if (ownGameOpen(openNow, gameRows)) return { ok: false, reason: 'Your league\u2019s own game is still open', code: 'own_open' };
  const target = runBackTargets(openNow, gameRows, taken).find((g) => g.key === targetKey);
  if (!target) return { ok: false, reason: 'That game is not open to run it back into', code: 'not_open' };
  // 158 must be there BEFORE a league is made, or a half-done run-back would be left behind.
  const probe = await refuseOnGap(async () => { await sql`SELECT 1 FROM league_invites LIMIT 0`; await sql`SELECT run_back_of FROM player_leagues LIMIT 0`; return { ok: true }; });
  if (!probe.ok) return probe;
  const made = await createRunLeague(uid, old.name, { sport: target.sport, season: target.season }, { scope: 'league' });
  if (!made.ok) return { ok: false, reason: made.reason, code: 'create_failed' };
  const others = (await sql`SELECT user_id FROM league_members WHERE league_id = ${old.id} AND user_id <> ${uid}`).map((r) => num(r.user_id));
  const sent = await refuseOnGap(async () => {
    await sql`UPDATE player_leagues SET run_back_of = ${old.id} WHERE id = ${made.leagueId}`;
    const rows = others.length ? await sql`
      INSERT INTO league_invites (league_id, user_id, kind, status, invited_by, game_type, sport, expires_at)
      SELECT ${made.leagueId}, u, 'run_back', 'sent', ${uid}, ${target.game}, ${target.sport}, ${target.lockAt}::timestamptz
        FROM unnest(${others}::int[]) AS u
      ON CONFLICT (league_id, user_id, kind) DO NOTHING
      RETURNING user_id` : [];
    return { ok: true, n: rows.length };
  });
  if (!sent.ok) return sent;
  return { ok: true, leagueId: made.leagueId, joinCode: made.joinCode, inviteToken: made.inviteToken, invites: sent.n, targetKey: target.key };
}

// ---------------------------------------------------------------------------
// THE MEMBER'S CARDS
// ---------------------------------------------------------------------------

/**
 * PURE. Is this invite showable now? status 'sent' and not past its expiry.
 */
export function inviteLive(inv, now = new Date()) {
  if (!inv || inv.status !== 'sent') return false;
  if (inv.expires_at && new Date(inv.expires_at).getTime() <= new Date(now).getTime()) return false;
  return true;
}

/**
 * The reader's live invite cards, newest first: run_back ("<owner> started the <game> version...")
 * and nudge (points at the game). `oldLeagueId` narrows to the run-backs OF that league (the old
 * league's own page). Never throws on a missing 158.
 */
export async function invitesFor(userId, { now = new Date(), oldLeagueId = null, tz = null } = {}) {
  const uid = num(userId);
  if (!Number.isInteger(uid) || uid <= 0) return [];
  const iso = new Date(now).toISOString();
  const rows = await tolerateGap(() => sql`
    SELECT i.id, i.kind, i.league_id, i.status, i.game_type, i.sport, i.expires_at, i.updated_at,
           l.name AS league_name, l.run_back_of, ob.handle AS by_handle,
           old.name AS old_name,
           (SELECT count(*)::int FROM league_members m WHERE m.league_id = l.run_back_of) AS old_count,
           (SELECT count(*)::int FROM league_members m
              JOIN league_members n ON n.user_id = m.user_id AND n.league_id = i.league_id
             WHERE m.league_id = l.run_back_of) AS in_count,
           (SELECT g.sport FROM player_league_games g WHERE g.league_id = l.run_back_of ORDER BY g.game_type, g.sport LIMIT 1) AS old_sport,
           (SELECT g.game_type FROM player_league_games g WHERE g.league_id = l.run_back_of ORDER BY g.game_type, g.sport LIMIT 1) AS old_game
      FROM league_invites i
      JOIN player_leagues l ON l.id = i.league_id
      LEFT JOIN player_leagues old ON old.id = l.run_back_of
      LEFT JOIN users ob ON ob.id = i.invited_by
     WHERE i.user_id = ${uid} AND i.status = 'sent'
       AND (i.expires_at IS NULL OR i.expires_at > ${iso}::timestamptz)
       AND (${oldLeagueId == null ? null : num(oldLeagueId)}::int IS NULL OR l.run_back_of = ${oldLeagueId == null ? null : num(oldLeagueId)}::int)
       -- Not a run-back the reader already answered by joining the league some other way.
       AND NOT (i.kind = 'run_back' AND EXISTS (SELECT 1 FROM league_members x WHERE x.league_id = i.league_id AND x.user_id = ${uid}))
       -- A nudge goes away once the reader has an entry in that game since it was sent.
       AND NOT (i.kind = 'nudge' AND EXISTS (
             SELECT 1 FROM contest_entries e JOIN contests c ON c.id = e.contest_id
              WHERE e.user_id = ${uid} AND c.game_type = i.game_type AND c.sport = i.sport
                AND e.created_at > i.updated_at))
     ORDER BY i.updated_at DESC, i.id DESC`, []);
  return rows.map((r) => shapeInvite(r, tz)).filter(Boolean);
}

/** PURE. A row -> the card's data; `tz` = the reader's zone (readViewerTz) for the lock line. */
export function shapeInvite(r, tz = null) {
  if (!r) return null;
  const game = r.game_type; const sport = r.sport;
  const name = gameName(game, sport);
  if (r.kind === 'nudge') {
    return {
      id: r.id, kind: 'nudge', leagueId: r.league_id, leagueName: r.league_name, game, sport, gameName: name,
      href: gameHref(game, sport), lockAt: r.expires_at ?? null,
      headline: `${String(r.league_name).toUpperCase()} IS PLAYING ${name.toUpperCase()}`,
      body: `${r.by_handle ? `@${r.by_handle}` : 'A member'} nudged you - you have not played ${name} yet.${r.expires_at && lockLabel(r.expires_at, tz) ? ` Locks ${lockLabel(r.expires_at, tz)}.` : ''}`,
    };
  }
  const version = gameVersion(game, sport);
  const oldVersion = r.old_game ? gameVersion(r.old_game, r.old_sport) : r.old_name ?? 'previous';
  return {
    id: r.id, kind: 'run_back', leagueId: r.league_id, leagueName: r.league_name, oldLeagueId: r.run_back_of ?? null,
    game, sport, gameName: name, href: gameHref(game, sport), lockAt: r.expires_at ?? null,
    headline: `${String(r.league_name).toUpperCase()} IS RUNNING IT BACK`,
    body: runBackBody({
      ownerHandle: r.by_handle, version, oldVersion, inCount: Number(r.in_count) || 0, oldCount: Number(r.old_count) || 0, lockAt: r.expires_at, tz,
    }),
  };
}

/** Flip every past-expiry 'sent' row to 'expired'. Lazy housekeeping; returns the count. */
export async function expireStale({ now = new Date() } = {}) {
  const iso = new Date(now).toISOString();
  const rows = await tolerateGap(() => sql`
    UPDATE league_invites SET status = 'expired', updated_at = now()
     WHERE status = 'sent' AND expires_at IS NOT NULL AND expires_at <= ${iso}::timestamptz
    RETURNING id`, []);
  return rows.length;
}

/**
 * JOIN (run_back) or NOT THIS TIME (any kind). JOIN adds exactly this member, through joinByInvite so
 * the cap, the start line and "you were removed" all hold, and marks the invite joined. Past the lock
 * the invite is expired and nothing is added.
 * -> { ok, leagueId?, href?, status } | { ok: false, reason }
 */
export async function answerInvite(userId, inviteId, answer, { now = new Date() } = {}) {
  const uid = num(userId);
  if (!Number.isInteger(uid) || uid <= 0) return { ok: false, reason: REFUSALS.signed_out };
  if (answer !== 'join' && answer !== 'decline') return { ok: false, reason: 'Could not do that' };
  return refuseOnGap(async () => {
    const [inv] = await sql`
      SELECT i.id, i.kind, i.status, i.expires_at, i.league_id, i.game_type, i.sport, l.invite_token
        FROM league_invites i JOIN player_leagues l ON l.id = i.league_id
       WHERE i.id = ${num(inviteId)} AND i.user_id = ${uid}`;
    // Not yours and not there are ONE answer.
    if (!inv || inv.status !== 'sent') return { ok: false, reason: 'That invite is no longer open' };
    if (!inviteLive(inv, now)) {
      await sql`UPDATE league_invites SET status = 'expired', updated_at = now() WHERE id = ${inv.id} AND status = 'sent'`;
      return { ok: false, reason: 'Picks have locked - that invite has closed', status: 'expired' };
    }
    if (answer === 'decline') {
      await sql`UPDATE league_invites SET status = 'declined', updated_at = now() WHERE id = ${inv.id} AND user_id = ${uid} AND status = 'sent'`;
      return { ok: true, status: 'declined' };
    }
    if (inv.kind !== 'run_back') return { ok: false, reason: 'Could not do that' };
    const joined = await joinByInvite(uid, inv.invite_token);
    if (!joined.ok) return { ok: false, reason: joined.reason };
    await sql`UPDATE league_invites SET status = 'joined', updated_at = now() WHERE id = ${inv.id} AND user_id = ${uid}`;
    // A football Run invite (league or crew) lands on that Run's JOIN STEP (join-first Part B): nothing is entered
    // until the member picks "Add my six" or "Pick a different six".
    if (inv.game_type === 'run' && isFootballSport(inv.sport)) {
      return { ok: true, status: 'joined', leagueId: joined.leagueId, href: `${screenOf(inv.sport).base}/join?league=${joined.leagueId}` };
    }
    return { ok: true, status: 'joined', leagueId: joined.leagueId, href: gameHref(inv.game_type, inv.sport) === '/games' ? `/leagues/${joined.leagueId}` : boardLeagueHref(gameHref(inv.game_type, inv.sport), joined.leagueId) };
  });
}

// ---------------------------------------------------------------------------
// NUDGE (the crew page)
// ---------------------------------------------------------------------------

/**
 * PURE. Who to nudge: members with no entry in the game, minus the nudger. `lastNudged`: Map(userId ->
 * updated_at) of existing nudge rows. A member nudged inside the window is SKIPPED (the no-op that keeps a
 * second tap from re-pinging); the same window is re-checked in the UPDATE.
 */
export function nudgeTargets({ memberIds = [], entrantIds = [], actorId, lastNudged = new Map(), now = new Date() }) {
  const entered = new Set(entrantIds.map(num));
  const cutoff = new Date(now).getTime() - NUDGE_WINDOW_HOURS * 3_600_000;
  const out = { send: [], skipped: [] };
  for (const raw of memberIds) {
    const id = num(raw);
    if (id === num(actorId) || entered.has(id)) continue;
    const at = lastNudged.get(id);
    if (at && new Date(at).getTime() > cutoff) out.skipped.push(id); else out.send.push(id);
  }
  return out;
}

/**
 * NUDGE THEM. ANY MEMBER of a crew may nudge (not only the owner) - the crew is a group chat's
 * worth of people, and the 1-per-member-per-day limit is what keeps it from being a megaphone.
 * One 'nudge' invite per non-entrant member for (game, sport); a repeat inside 24h is a no-op
 * (the row's UNIQUE (league, member, kind) makes it an upsert after the window).
 * `entrantIds` comes from lib/leagues/crewBoard.js (the board's own read).
 * -> { ok, sent, skipped } | { ok: false, reason }
 */
export async function nudgeMembers(userId, leagueId, { game, sport, entrantIds, lockAt = null, now = new Date() }) {
  const uid = num(userId); const lid = num(leagueId);
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(lid)) return { ok: false, reason: REFUSALS.signed_out };
  const [lg] = await sql`
    SELECT l.id, to_jsonb(l)->>'scope' AS scope
      FROM player_leagues l JOIN league_members m ON m.league_id = l.id AND m.user_id = ${uid}
     WHERE l.id = ${lid}`;
  if (!lg || lg.scope !== 'crew') return { ok: false, reason: 'Only a crew member can nudge' };
  const memberIds = (await sql`SELECT user_id FROM league_members WHERE league_id = ${lid}`).map((r) => num(r.user_id));
  return refuseOnGap(async () => {
    const prev = await sql`SELECT user_id, updated_at FROM league_invites WHERE league_id = ${lid} AND kind = 'nudge'`;
    const lastNudged = new Map(prev.map((r) => [num(r.user_id), r.updated_at]));
    const { send, skipped } = nudgeTargets({ memberIds, entrantIds, actorId: uid, lastNudged, now });
    if (!send.length) return { ok: true, sent: 0, skipped: skipped.length };
    const exp = lockAt ?? new Date(new Date(now).getTime() + NUDGE_FALLBACK_HOURS * 3_600_000).toISOString();
    const iso = new Date(now).toISOString();
    const rows = await sql`
      INSERT INTO league_invites (league_id, user_id, kind, status, invited_by, game_type, sport, expires_at, created_at, updated_at)
      SELECT ${lid}, u, 'nudge', 'sent', ${uid}, ${game}, ${sport}, ${exp}::timestamptz, ${iso}::timestamptz, ${iso}::timestamptz
        FROM unnest(${send}::int[]) AS u
      ON CONFLICT (league_id, user_id, kind) DO UPDATE
         SET status = 'sent', invited_by = EXCLUDED.invited_by, game_type = EXCLUDED.game_type, sport = EXCLUDED.sport,
             expires_at = EXCLUDED.expires_at, updated_at = EXCLUDED.updated_at
       WHERE league_invites.updated_at <= ${iso}::timestamptz - make_interval(hours => ${NUDGE_WINDOW_HOURS})
      RETURNING user_id`;
    return { ok: true, sent: rows.length, skipped: skipped.length + (send.length - rows.length) };
  });
}

export { GAP_REFUSAL };
