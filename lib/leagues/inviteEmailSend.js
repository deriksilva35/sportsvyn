// lib/leagues/inviteEmailSend.js - LOAD a league's invite email, SEND it to its owner, and cap the re-sends.
// The words are lib/leagues/inviteEmail.js (pure); this file is the database, the paced Resend client and the rate limit.
//
// THE SEND NEVER FAILS A CREATE. notifyLeagueCreated catches everything and logs it
// ([league-invite-email]); createLeagueAction / createRunLeagueAction ignore its result.
//
// THE RE-SEND CAP: 3 per league per rolling 24 hours, kept in auth_throttle (migration 126) - kind 'send',
// purpose 'league_invite_resend', identifier 'league-invite:<leagueId>'. No migration. A refused tap keeps its
// row with refused = true (not counted), so hammering the button does not push the next send further out.
// Like the sign-in caps (lib/auth/rateLimit.js) it FAILS OPEN on a ledger error: the owner's own email is not
// worth locking anybody out over a database blip, and the cap is a courtesy, not a security line.
//
// NO TRACKING: the message is a plain html + text pair. Nothing here adds a pixel, an open or a click tag.

import { sql } from '../db.js';
import { PLAY_REGISTRY } from '../games/playRegistry.js';
import { bracketContest, BRACKET_LOCK } from '../bracketGame/contest.js';
import { leagueRules } from '../bracketGame/leagueRules.js';
import { cfpShape } from '../bracketGame/shape.js';
import { currentRunRound } from '../run/create.js';
import { roundMatches } from '../run/pool.js';
import { cfbSeasonOf } from '../football/advance.js';
import { buildInviteEmail } from './inviteEmail.js';
import { isHardBounced } from '../email/suppression.js';

export const RESEND_LIMIT = Object.freeze({ max: 3, windowMs: 24 * 60 * 60 * 1000 });
export const RESEND_PURPOSE = 'league_invite_resend';
const RETAIN_MS = 2 * 24 * 60 * 60 * 1000;
export const RESEND_REFUSAL = 'You have sent this invite three times today. Try again tomorrow, or copy the invite text.';

const iso = (d) => new Date(d).toISOString();
const identifierOf = (leagueId) => `league-invite:${Number(leagueId)}`;

/** Reserve one re-send for this league: { ok: true } | { ok: false, reason: 'limit' }. Fails open on a ledger error. */
export async function reserveInviteResend(leagueId, { now = new Date(), db = sql } = {}) {
  const id = identifierOf(leagueId);
  const at = iso(now);
  try {
    await db`DELETE FROM auth_throttle WHERE purpose = ${RESEND_PURPOSE} AND at < ${iso(new Date(now).getTime() - RETAIN_MS)}`;
    const [row] = await db`
      INSERT INTO auth_throttle (kind, identifier, ip, purpose, at) VALUES ('send', ${id}, NULL, ${RESEND_PURPOSE}, ${at}) RETURNING id`;
    const since = iso(new Date(now).getTime() - RESEND_LIMIT.windowMs);
    const [c] = await db`
      SELECT count(*)::int AS n FROM auth_throttle
       WHERE kind = 'send' AND purpose = ${RESEND_PURPOSE} AND identifier = ${id} AND NOT refused
         AND id < ${row.id} AND at > ${since} AND at <= ${at}`;
    if (c.n < RESEND_LIMIT.max) return { ok: true };
    await db`UPDATE auth_throttle SET refused = true WHERE id = ${row.id}`;
    return { ok: false, reason: 'limit' };
  } catch (e) {
    console.error('[league-invite-email] rate ledger failed, allowing', { leagueId, message: e?.message });
    return { ok: true, failedOpen: true };
  }
}

/** Each game's existing one-line how-it-works (playRegistry `about`), keyed 'game:sport'. */
export function aboutsFromRegistry(registry = PLAY_REGISTRY) {
  const out = {};
  for (const e of registry) if (e.about) out[`${e.game}:${e.sport}`] = e.about;
  return out;
}

/**
 * Everything buildInviteEmail needs for one league, or null (no such league). `owner` = the creator's row.
 */
export async function loadInviteInput(leagueId, { now = new Date() } = {}) {
  const [lg] = await sql`
    SELECT l.id, l.name, l.owner_id, l.join_code, l.invite_token, l.span, l.scoring, l.format, l.max_members, l.pick_format,
           l.start_season, to_jsonb(l)->>'scope' AS scope,
           u.email, u.contact_email, u.handle, u.name AS user_name
      FROM player_leagues l JOIN users u ON u.id = l.owner_id
     WHERE l.id = ${Number(leagueId)} AND l.kind = 'games'`;
  if (!lg) return null;
  const games = await sql`SELECT game_type, sport FROM player_league_games WHERE league_id = ${lg.id} ORDER BY game_type, sport`;
  const locks = {};
  let bracket = null;
  if (games.some((g) => g.game_type === 'bracket')) {
    const season = cfbSeasonOf(now);
    const contest = await bracketContest('cfb', season).catch((e) => { console.error('[league-invite-email] bracket contest', e?.message); return null; });
    const shape = contest?.shape ?? cfpShape();
    const locksAt = contest?.locksAt ?? (BRACKET_LOCK[season] ?? null);
    if (locksAt) locks['bracket:cfb'] = locksAt;
    const rules = contest ? await leagueRules(lg.id, contest.id).catch((e) => { console.error('[league-invite-email] bracket rules', e?.message); return null; }) : null;
    bracket = { rules, rounds: shape.rounds.map((r) => ({ label: r.label, points: r.points })) };
  }
  // THE RUN'S TIME is the FIRST KICKOFF of the open round (not contests.locks_at): the earliest game of the current round.
  for (const g of games.filter((x) => x.game_type === 'run' && (x.sport === 'cfb' || x.sport === 'nfl'))) {
    try {
      const round = await currentRunRound({ now, sport: g.sport });
      const first = (await roundMatches(round)).filter((m) => m.kickoff_at && !m.kickoff_tbd && new Date(m.kickoff_at) > now)[0];
      if (first) locks[`run:${g.sport}`] = iso(first.kickoff_at);
    } catch (e) { console.error('[league-invite-email] run first kickoff', { message: e?.message }); }
  }
  return {
    leagueId: lg.id, ownerId: lg.owner_id, to: lg.contact_email || lg.email || null,
    name: lg.name, joinCode: lg.join_code, token: lg.invite_token, scope: lg.scope === 'crew' ? 'crew' : 'league',
    creatorName: lg.user_name || (lg.handle ? `@${lg.handle}` : null),
    games, bracket, locks, abouts: aboutsFromRegistry(),
    settings: { span: lg.span, scoring: lg.scoring, format: lg.format, pickFormat: lg.pick_format, maxMembers: lg.max_members },
  };
}

async function defaultClient() {
  const { resend, EMAIL_FROM, EMAIL_REPLY_TO } = await import('../resend.js');
  return { client: resend, from: EMAIL_FROM, replyTo: EMAIL_REPLY_TO };
}

/**
 * Send the invite email for a league to its owner. `client` is an injected { emails: { send } } (tests); the default
 * is the paced Resend client. -> { ok: true } | { ok: false, reason }.
 */
export async function sendInviteEmail(leagueId, { client = null, now = new Date() } = {}) {
  const input = await loadInviteInput(leagueId, { now });
  if (!input) return { ok: false, reason: 'no_league' };
  if (!input.to) return { ok: false, reason: 'no_email' };
  // A HARD-BOUNCED ADDRESS IS NEVER MAILED AGAIN (lib/email/suppression.js).
  if (await isHardBounced(sql, input.to)) return { ok: false, reason: 'bounced_suppressed' };
  const { subject, html, text } = buildInviteEmail(input);
  const sender = client ? { client, from: 'Sportsvyn <hello@sportsvyn.com>', replyTo: 'derik@sportsvyn.com' } : await defaultClient();
  const res = await sender.client.emails.send({ from: sender.from, to: input.to, replyTo: sender.replyTo, subject, html, text });
  if (res?.error) return { ok: false, reason: 'send_failed', message: String(res.error.message ?? res.error) };
  return { ok: true };
}

/** After a create: email the creator. NEVER throws, never blocks the create's result. */
export async function notifyLeagueCreated(leagueId, opts = {}) {
  try {
    const r = await sendInviteEmail(leagueId, opts);
    if (!r.ok) console.error('[league-invite-email] not sent', { leagueId, reason: r.reason, message: r.message });
    return r;
  } catch (e) {
    console.error('[league-invite-email] send failed', { leagueId, message: e?.message });
    return { ok: false, reason: 'error' };
  }
}

/**
 * The create actions' call: schedule the email with after() so the create returns first (the same pattern as
 * lib/auth/welcomeEmail.js fireWelcomeEmail); outside a request scope (a test, a script) it is awaited instead.
 * notifyLeagueCreated cannot throw, so neither path can fail a create.
 */
export async function fireInviteEmail(leagueId, opts = {}) {
  try {
    const { after } = await import('next/server');
    after(() => notifyLeagueCreated(leagueId, opts));
    return 'scheduled';
  } catch (e) {
    console.error('[league-invite-email] after() unavailable, sending inline', { message: e?.message });
    return notifyLeagueCreated(leagueId, opts);
  }
}

async function ownerOwns(userId, leagueId) {
  const [row] = await sql`SELECT 1 AS ok FROM player_leagues WHERE id = ${Number(leagueId)} AND owner_id = ${Number(userId)} AND kind = 'games'`;
  return !!row;
}

/** The owner's "Send me the invite email": owner only, 3 a day per league. */
export async function resendInviteEmail(userId, leagueId, opts = {}) {
  if (!(await ownerOwns(userId, leagueId))) return { ok: false, reason: 'Only the owner can send this' };
  const gate = await reserveInviteResend(leagueId, { now: opts.now ?? new Date() });
  if (!gate.ok) return { ok: false, reason: RESEND_REFUSAL, code: 'limit' };
  const r = await notifyLeagueCreated(leagueId, opts);
  return r.ok ? { ok: true } : { ok: false, reason: 'The email did not go out - try again, or copy the invite text.', code: r.reason };
}

/** The owner's "Copy invite text": the email's text part. Not rate limited (nothing is sent). */
export async function inviteTextFor(userId, leagueId, { now = new Date() } = {}) {
  if (!(await ownerOwns(userId, leagueId))) return { ok: false, reason: 'Only the owner can copy this' };
  const input = await loadInviteInput(leagueId, { now });
  if (!input) return { ok: false, reason: 'No such league' };
  return { ok: true, text: buildInviteEmail(input).text };
}
