// lib/leagues/inviteEmailSend.test.mjs - the invite email on DEV: the creator is emailed, a failing send never fails
// a create, the owner's re-send is capped at 3 a day per league, "Copy invite text" is the email's text, owner only.
//
// The Resend client is a STUB ({ emails: { send } }) - nothing here sends real mail. Fixture: SENTINEL users
// (@example.invalid, found by scripts/dev-orphan-sweep.mjs if a killed run leaves them) and leagues named "Test invite email ...";
// after() deletes every one and the throttle rows it wrote, and asserts it did.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const core = await import('./core.js');
const send = await import('./inviteEmailSend.js');
const { sql } = await import('../db.js');

const NS = `invmail-${process.pid}-${Date.now()}`;
const users = [];
const leagueIds = [];
const SETTINGS = { games: ['daily'], span: 'season', scoring: 'total', format: 'table', maxMembers: 12, lateJoins: true };
const ANCHORS = { nfl: null, day: null };

const stub = () => { const calls = []; return { calls, emails: { send: async (m) => { calls.push(m); return { data: { id: 'x' }, error: null }; } } }; };

async function mkUser(tag, handle = null) {
  const [u] = await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-${tag}@example.invalid`}, ${handle}) RETURNING id`;
  users.push(u.id);
  return u.id;
}
async function mkLeague(owner, over = {}, opts = {}) {
  const r = await core.createLeague(owner, `Test invite email ${leagueIds.length}`, { ...SETTINGS, ...over }, { anchors: ANCHORS, survivor: false, ...opts });
  assert.equal(r.ok, true, r.reason);
  leagueIds.push(r.leagueId);
  return r;
}

let owner; let stranger;
before(async () => { owner = await mkUser('owner', `inv${process.pid}`.slice(0, 12)); stranger = await mkUser('stranger'); });
after(async () => {
  await sql`DELETE FROM auth_throttle WHERE purpose = ${send.RESEND_PURPOSE} AND identifier = ANY(${leagueIds.map((id) => `league-invite:${id}`)})`;
  if (leagueIds.length) await sql`DELETE FROM player_leagues WHERE id = ANY(${leagueIds})`;
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [l] = await sql`SELECT count(*)::int n FROM player_leagues WHERE id = ANY(${leagueIds})`;
  const [u] = await sql`SELECT count(*)::int n FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [t] = await sql`SELECT count(*)::int n FROM auth_throttle WHERE purpose = ${send.RESEND_PURPOSE} AND identifier = ANY(${leagueIds.map((id) => `league-invite:${id}`)})`;
  assert.deepEqual([l.n, u.n, t.n], [0, 0, 0], 'fixture teardown');
});

test('the creator is emailed the invite: subject, code, link, signature, html and text', async () => {
  const lg = await mkLeague(owner);
  const c = stub();
  const r = await send.notifyLeagueCreated(lg.leagueId, { client: c });
  assert.equal(r.ok, true);
  assert.equal(c.calls.length, 1);
  const m = c.calls[0];
  assert.equal(m.to, `${NS}-owner@example.invalid`);
  assert.equal(m.subject, `Join 'Test invite email 0' on Sportsvyn`);
  for (const part of [m.html, m.text]) {
    assert.ok(part.includes(lg.joinCode));
    assert.ok(part.includes(`https://sportsvyn.com/j/${lg.inviteToken}`));
  }
  assert.ok(m.text.includes('The Daily'), 'a block for its game');
  assert.ok(!/<img\b/i.test(m.html), 'no tracking pixel');
});

test('a crew and a single-game league load as such', async () => {
  const crew = await mkLeague(owner, {}, { scope: 'crew' });
  const input = await send.loadInviteInput(crew.leagueId);
  assert.equal(input.scope, 'crew');
  assert.deepEqual(input.games.map((g) => g.game_type), ['daily']);
  const one = await send.loadInviteInput((await mkLeague(owner)).leagueId);
  assert.equal(one.scope, 'league');
});

test('CREATE NEVER FAILS ON A SEND: a throwing client, an error result and a missing league are logged, not thrown', async () => {
  const lg = await mkLeague(owner);
  const orig = console.error; const logged = []; console.error = (...a) => logged.push(a);
  try {
    const boom = { emails: { send: async () => { throw new Error('resend is down'); } } };
    assert.deepEqual(await send.notifyLeagueCreated(lg.leagueId, { client: boom }), { ok: false, reason: 'error' });
    const errRes = { emails: { send: async () => ({ data: null, error: { message: 'rate_limit_exceeded' } }) } };
    assert.equal((await send.notifyLeagueCreated(lg.leagueId, { client: errRes })).ok, false);
    assert.equal((await send.notifyLeagueCreated(999999999, { client: stub() })).ok, false);
  } finally { console.error = orig; }
  assert.ok(logged.length >= 3 && logged.every((a) => String(a[0]).startsWith('[league-invite-email]')), 'every failure is logged, none swallowed');
  // and the league is still there, whatever the send did
  const [row] = await sql`SELECT id FROM player_leagues WHERE id = ${lg.leagueId}`;
  assert.ok(row);
});

test('the create actions call the send AFTER the create and return the create result untouched', () => {
  const a = readFileSync(path.join(REPO, 'app/actions/leagues.js'), 'utf8');
  const body = a.slice(a.indexOf('export async function createLeagueAction'), a.indexOf('export async function joinLeagueAction'));
  assert.ok(body.indexOf('await createLeague(') < body.indexOf('fireInviteEmail(res.leagueId)'), 'sent after the create');
  assert.match(body, /return res;/);
  const r = readFileSync(path.join(REPO, 'app/actions/runLeague.js'), 'utf8');
  assert.ok(r.indexOf('createRunLeague(userId') < r.indexOf('fireInviteEmail(res.leagueId)'));
  assert.doesNotMatch(readFileSync(path.join(REPO, 'lib/leagues/core.js'), 'utf8'), /inviteEmail/, 'core.js sends nothing: tests that create leagues never email');
});

test('RATE LIMIT: 3 re-sends a day per league, the 4th is refused, the next day is ok; another league is its own count', async () => {
  const lg = await mkLeague(owner);
  const other = await mkLeague(owner);
  const t0 = new Date('2026-12-14T15:00:00Z');
  const at = (h) => new Date(t0.getTime() + h * 3_600_000);
  assert.equal((await send.reserveInviteResend(lg.leagueId, { now: at(0) })).ok, true);
  assert.equal((await send.reserveInviteResend(lg.leagueId, { now: at(1) })).ok, true);
  assert.equal((await send.reserveInviteResend(lg.leagueId, { now: at(2) })).ok, true);
  const fourth = await send.reserveInviteResend(lg.leagueId, { now: at(3) });
  assert.deepEqual(fourth, { ok: false, reason: 'limit' });
  assert.equal((await send.reserveInviteResend(lg.leagueId, { now: at(4) })).ok, false, 'a refused tap does not extend the lock');
  assert.equal((await send.reserveInviteResend(other.leagueId, { now: at(3) })).ok, true, 'another league has its own count');
  assert.equal((await send.reserveInviteResend(lg.leagueId, { now: at(24.5) })).ok, true, 'the first send has left the 24h window');
});

test('the owner re-send: owner only, sent through the client, refused with the sentence when capped', async () => {
  const lg = await mkLeague(owner);
  const c = stub();
  assert.equal((await send.resendInviteEmail(stranger, lg.leagueId, { client: c })).ok, false, 'a non-owner is refused');
  assert.equal(c.calls.length, 0);
  for (let i = 0; i < 3; i += 1) assert.equal((await send.resendInviteEmail(owner, lg.leagueId, { client: c })).ok, true);
  assert.equal(c.calls.length, 3);
  const capped = await send.resendInviteEmail(owner, lg.leagueId, { client: c });
  assert.equal(capped.ok, false);
  assert.equal(capped.code, 'limit');
  assert.equal(capped.reason, send.RESEND_REFUSAL);
  assert.equal(c.calls.length, 3, 'the 4th sent nothing');
});

test('"Copy invite text" is the email text, owner only', async () => {
  const lg = await mkLeague(owner);
  const t = await send.inviteTextFor(owner, lg.leagueId);
  assert.equal(t.ok, true);
  assert.ok(t.text.includes(lg.joinCode) && t.text.includes(`https://sportsvyn.com/j/${lg.inviteToken}`));
  assert.ok(!/<[a-z]/i.test(t.text), 'plain text');
  assert.equal((await send.inviteTextFor(stranger, lg.leagueId)).ok, false);
});
