// lib/leagues/joinRoundtrip.test.mjs - join-roundtrip (6 Dec), the three fixes from
// @sgogna10's Saturday: signed up from a Run CFP invite, played CFB Pick'em, never
// joined, and nothing anywhere said why.
//
//   1. SIGN-UP FROM /j/ COMES BACK TO /j/ - every link of the chain, plus the
//      day-long memory for a reader who signs in by another door.
//   2. THE GAME IS NAMED LOUDLY, and a join lands on Your six with "Set your six".
//   3. A REFUSED OR FAILED JOIN IS WRITTEN DOWN (league_events, migration 159) and
//      never shows in "Latest in the league".
//
// DB fixture (part 3): SENTINEL users (@example.invalid, "jrt" namespace - found by
// scripts/dev-orphan-sweep.mjs if a killed run leaves them) and Run leagues they own.
// after() deletes every one and asserts it did.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { gameHeadline, joinedHref, joinedLeague, runGameOf } from './gameHeadline.js';
import { pendingInviteNext, pendingInviteCookie, clearPendingInviteCookie, PENDING_INVITE_COOKIE } from './pendingInvite.js';
import { invitePath } from './code.js';
import { joinAttemptRow, STRIP_KINDS } from './events.js';
import { shellSigninHref } from '../shell/signinHref.js';
import { safeCallback } from '../auth/safeCallback.js';
import { ageRedirectTarget, safeNext } from '../auth/ageGate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..', '..');
const src = (f) => readFileSync(path.join(REPO, f), 'utf8');
// Line comments first: a path like app/run/nfl/* inside one must not open a block comment.
const code = (f) => src(f).replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

const RUN_CFB = [{ game_type: 'run', sport: 'cfb' }];
const RUN_NFL = [{ game_type: 'run', sport: 'nfl' }];

// ---------------------------------------------------------------- 1. the round trip

test('1. /j/ -> sign in -> code -> age screen -> /j/: every link keeps the invite path (web)', () => {
  const dest = invitePath('ABCDEFGHJKMN');
  assert.equal(dest, '/j/ABCDEFGHJKMN');
  // the button on /j/ for a signed-out web reader
  const href = shellSigninHref(dest, false);
  assert.equal(href, '/signin?callbackUrl=%2Fj%2FABCDEFGHJKMN');
  // /signin reads it back and keeps it (same-origin rule)
  const cb = new URL(href, 'https://sportsvyn.com').searchParams.get('callbackUrl');
  assert.equal(safeCallback(cb, { host: 'sportsvyn.com' }), dest);
  // the first page after the code is that path; the proxy sends a fresh session to the age check WITH it
  const age = ageRedirectTarget({ method: 'GET', pathname: dest, search: '', sessionToken: 't', ageCookie: null, expected: 'x' });
  assert.equal(age, `/age/check?next=${encodeURIComponent(dest)}`);
  assert.equal(safeNext(new URL(age, 'https://x.invalid').searchParams.get('next')), dest);
});

test('1. the app: the signed-out redirect and its sign-in link carry /j/ too', () => {
  const href = shellSigninHref('/j/ABCDEF', true);
  assert.match(decodeURIComponent(href), /callbackUrl=\/j\/ABCDEF/);
  assert.match(code('app/j/[code]/page.js'), /requireSignInInShell\(\{ isShell, userId, dest \}\)/);
});

test('1. the code form pushes the callbackUrl, /signin hands it to both doors, the age form follows next', () => {
  const form = code('app/signin/SignInForm.js');
  assert.match(form, /const res = await verifyEmailCode\(email, code\);\s*if \(res\?\.ok\) \{\s*router\.push\(callbackUrl\);/);
  const page = code('app/signin/page.js');
  assert.match(page, /<SignInForm initialError=\{initialError\} callbackUrl=\{callbackUrl\} \/>/);
  assert.match(page, /<AppleSignInButton callbackUrl=\{callbackUrl\} \/>/);
  assert.match(code('app/age/page.js'), /<AgeForm next=\{next\} \/>/);
  assert.match(code('app/age/AgeForm.js'), /router\.replace\(res\.next\)/);
  // the /j/ button is built from the invite path, not a generic home: since 15 Dec it goes through /j/<key>/go,
  // which remembers the choice to join and then sends the reader to shellSigninHref(/j/<key>) (lib/leagues/autoJoin.test.mjs).
  assert.match(code('app/j/[code]/page.js'), /href=\{signInToJoinPath\(key\.value\)\} data-signin-join>Sign in to join</);
  assert.match(code('app/j/[code]/go/route.js'), /shellSigninHref\(back, isShell\)/);
});

test('1. the memory: a pending invite sends a fresh session back to /j/, once', () => {
  assert.deepEqual(pendingInviteNext(null, '/games'), { next: '/games', clear: false });
  assert.deepEqual(pendingInviteNext('', '/games'), { next: '/games', clear: false });
  assert.deepEqual(pendingInviteNext('abcdefghjkmn', '/games'), { next: '/j/ABCDEFGHJKMN', clear: true });
  assert.deepEqual(pendingInviteNext('ABCDEF', '/'), { next: '/j/ABCDEF', clear: true });
  // the same tab's round trip already goes to an invite: that one wins
  assert.deepEqual(pendingInviteNext('ABCDEF', '/j/ZZZZZZ'), { next: '/j/ZZZZZZ', clear: true });
  // junk is dropped, never followed
  assert.deepEqual(pendingInviteNext('../admin', '/games'), { next: '/games', clear: true });
  assert.deepEqual(pendingInviteNext('//evil.com', '/games'), { next: '/games', clear: true });
});

test('1. the cookie: one day, Lax, Secure on https, only a real key', () => {
  assert.equal(PENDING_INVITE_COOKIE, 'sv_invite');
  assert.equal(pendingInviteCookie('abcdef'), 'sv_invite=ABCDEF; Path=/; Max-Age=86400; SameSite=Lax; Secure');
  assert.equal(pendingInviteCookie('abcdef', { secure: false }), 'sv_invite=ABCDEF; Path=/; Max-Age=86400; SameSite=Lax');
  assert.equal(pendingInviteCookie('a;b=c'), null);
  assert.equal(clearPendingInviteCookie(), 'sv_invite=; Path=/; Max-Age=0; SameSite=Lax');
});

test('1. wiring: /j/ remembers (signed out) and forgets (signed in); /age/check reads and clears it', () => {
  const j = code('app/j/[code]/page.js');
  assert.match(j, /<InviteRemember inviteKey=\{key\.value\} signedIn=\{uid != null\} \/>/);
  const isl = code('components/leagues/InviteRemember.js');
  assert.match(isl, /signedIn\s*\?\s*clearPendingInviteCookie\(\)/);
  const chk = code('app/age/check/route.js');
  assert.match(chk, /pendingInviteNext\(request\.cookies\.get\(PENDING_INVITE_COOKIE\)\?\.value \?\? null, next\)/);
  // both ways on: the answered session and the one sent to the form
  assert.match(chk, /if \(await hasPassed\(userId\)\) return forget\(pass\(go\(next\)\)\);/);
  assert.match(chk, /forget\(go\(`\$\{AGE_PATH\}\?next=\$\{encodeURIComponent\(next\)\}`\)\)/);
  // and a stale session (no user) is never redirected to an invite
  assert.ok(chk.indexOf('if (userId == null) return pass(go(next));') < chk.indexOf('pendingInviteNext('));
});

// ---------------------------------------------------------------- 2. name the game

test('2. a Run CFP league: THE RUN · CFP, pick 6 players each round, Set your six -> the pick screen', () => {
  assert.deepEqual(gameHeadline(RUN_CFB), {
    sport: 'cfb', title: 'THE RUN · CFP', line: 'Pick 6 players each round', cta: 'Set your six',
    pickHref: '/run/cfp/pick', homeHref: '/run/cfp',
  });
  const nfl = gameHeadline(RUN_NFL);
  assert.equal(nfl.title, 'THE RUN · NFL');
  assert.equal(nfl.pickHref, '/run/nfl/pick');
  assert.equal(gameHeadline([{ game_type: 'run', sport: 'mlb' }]), null, 'October is not a football Run');
  assert.equal(gameHeadline([{ game_type: 'pickem', sport: 'cfb' }]), null);
  assert.equal(gameHeadline([]), null);
  assert.deepEqual(runGameOf([{ game_type: 'daily', sport: 'all' }, ...RUN_CFB]), RUN_CFB[0]);
});

test('2. a join lands on the league\'s Join step (join-first), never the board; the banner only names your own league', () => {
  assert.equal(joinedHref(19, RUN_CFB), '/run/cfp/join?league=19');
  assert.equal(joinedHref(18, RUN_NFL), '/run/nfl/join?league=18');
  assert.equal(joinedHref(5, [{ game_type: 'daily', sport: 'all' }]), null, 'other leagues: the league home');
  const mine = [{ id: 19, name: 'Gogna NCAA' }];
  assert.equal(joinedLeague('19', mine).name, 'Gogna NCAA');
  assert.equal(joinedLeague(['19', '4'], mine).name, 'Gogna NCAA');
  assert.equal(joinedLeague('18', mine), null, 'not yours: no banner');
  assert.equal(joinedLeague('x', mine), null);
  assert.equal(joinedLeague(undefined, mine), null);
});

test('2. wiring: /j/ shows the headline and the CTA; Your six shows the banner with Set your six', () => {
  const j = code('app/j/[code]/page.js');
  assert.match(j, /lg\.headline && \(\s*<div className="lv-invited" data-invite-game=\{lg\.headline\.sport\}>\s*<p className="lv-title">\{lg\.headline\.title\}<\/p>\s*<p className="lv-invited-name">\{lg\.headline\.line\}<\/p>/);
  // a member is no longer shown the preview at all: /j/ sends them to the league (15 Dec, lib/leagues/invite.js memberLandHref)
  assert.match(j, /if \(lg && p\.already\) redirect\(memberLandHref\(lg\)\);/);
  assert.match(j, /after=\{lg\.headline \? `Then \$\{lg\.headline\.cta\.toLowerCase\(\)\}\.` : null\}/);
  const inv = code('lib/leagues/invite.js');
  assert.match(inv, /headline: gameHeadline\(rows\)/);
  assert.match(inv, /landHref: joinedHref\(lg\.id, rows, process\.env, \{ crew: isCrewLeague\(lg\.scope, rows\) \}\)/, 'a crew lands on the Run join step too (Part B)');
  const five = code('app/run/cfp/page.js');
  assert.match(five, /const joined = joinedLeague\(q\.joined, leagues\);/);
  assert.match(five, /href=\{`\$\{sc\.base\}\/pick`\} data-set-six>Set your six<\/Link>/);
  assert.match(five, /<h2>\{sc\.eyebrow\}<\/h2>/);
  assert.match(code('app/run/nfl/page.js'), /CfpFivePage\(\{ \.\.\.props, sport: 'nfl' \}\)/, 'NFL passes searchParams through');
  // the typed-code join goes where the server says, too
  assert.match(code('components/leagues/LeaguesHome.js'), /router\.push\(res\.landHref \?\? `\/leagues\/\$\{res\.leagueId\}`\)/);
});

// ---------------------------------------------------------------- 3. record the attempt (pure)

test('3. a refusal row: kind, a per-reason-per-day key, our own payload', () => {
  const r = joinAttemptRow({ reason: 'full', via: 'link', now: new Date('2026-12-05T16:47:00Z') });
  assert.deepEqual(r, { kind: 'join_refused', periodKey: 'full:2026-12-05', payload: { reason: 'full', via: 'link', count: 1 }, at: '2026-12-05T16:47:00.000Z' });
  const e = joinAttemptRow({ reason: 'failed', via: 'code', error: 'x'.repeat(500), now: new Date('2026-12-05T00:00:00Z') });
  assert.equal(e.kind, 'join_error');
  assert.equal(e.payload.error.length, 300);
  assert.deepEqual([...STRIP_KINDS], ['join', 'period_winner', 'took_first', 'chopped']);
});

test('3. wiring: a thrown join is recorded and still thrown; the strip reads STRIP_KINDS only; 159 widens the CHECK', () => {
  const inv = code('lib/leagues/invite.js');
  assert.match(inv, /catch \(e\) \{[\s\S]*?writeJoinAttempt\(lg\.id, uid, \{ reason: 'failed', via, error: e\?\.message \?\? e, now \}\)\.catch\(\(\) => \{\}\);\s*throw e;/);
  assert.match(inv, /writeJoinAttempt\(lg\.id, uid, \{ reason: k, via, now \}\)\.catch\(/);
  assert.match(code('lib/leagues/events.js'), /WHERE e\.league_id = \$\{leagueId\} AND e\.kind = ANY\(\$\{\[\.\.\.STRIP_KINDS\]\}::text\[\]\)/);
  const mig = src('migrations/159_league_join_attempts.sql');
  assert.match(mig, /CHECK \(kind IN \('join', 'period_winner', 'took_first', 'chopped', 'join_refused', 'join_error'\)\)/);
  assert.match(mig, /^-- UNDO:/m);
});

// ---------------------------------------------------------------- 3. on DEV

const core = await import('./core.js');
const invite = await import('./invite.js');
const events = await import('./events.js');
const { sql } = await import('../db.js');

const NS = `jrt-${process.pid}-${Date.now()}`;
const leagueIds = [];
let owner; let joiner; let third;

before(async () => {
  [owner] = await sql`INSERT INTO users (email) VALUES (${`${NS}-owner@example.invalid`}) RETURNING id`;
  [joiner] = await sql`INSERT INTO users (email) VALUES (${`${NS}-joiner@example.invalid`}) RETURNING id`;
  [third] = await sql`INSERT INTO users (email) VALUES (${`${NS}-third@example.invalid`}) RETURNING id`;
});

after(async () => {
  if (leagueIds.length) await sql`DELETE FROM player_leagues WHERE id = ANY(${leagueIds})`;
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM player_leagues WHERE id = ANY(${leagueIds}))
         + (SELECT count(*) FROM league_members WHERE league_id = ANY(${leagueIds}))
         + (SELECT count(*) FROM league_events WHERE league_id = ANY(${leagueIds})) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('3. DEV: a full Run league refuses, records join_refused once a day with a count, and keeps it out of the strip; then the join lands on Your six', async () => {
  const lg = await core.createRunLeague(owner.id, `CFB ${NS}`.slice(0, 40), { sport: 'cfb', season: 2026 });
  assert.equal(lg.ok, true, lg.reason);
  leagueIds.push(lg.leagueId);
  const [{ invite_token: token }] = await sql`SELECT invite_token FROM player_leagues WHERE id = ${lg.leagueId}`;

  // the preview names the game
  const p = await invite.invitePreview(token, joiner.id);
  assert.equal(p.league.headline.title, 'THE RUN · CFP');
  assert.equal(p.league.landHref, `/run/cfp/join?league=${lg.leagueId}`);
  assert.equal(p.league.boardHref, `/run/cfp/board?league=${lg.leagueId}`);

  // full: two seats (the cap's floor), the owner and a third member in them
  await sql`UPDATE player_leagues SET max_members = 2 WHERE id = ${lg.leagueId}`;
  await sql`INSERT INTO league_members (league_id, user_id) VALUES (${lg.leagueId}, ${third.id})`;
  const now = new Date();
  const r1 = await invite.joinByInvite(joiner.id, token, { now });
  assert.equal(r1.ok, false);
  assert.equal(r1.code, 'full');
  await invite.joinByInvite(joiner.id, token, { now });
  const rows = await sql`SELECT kind, period_key, payload FROM league_events WHERE league_id = ${lg.leagueId} AND user_id = ${joiner.id}`;
  assert.equal(rows.length, 1, 'one row per reason per day');
  assert.equal(rows[0].kind, 'join_refused');
  assert.equal(rows[0].period_key, `full:${now.toISOString().slice(0, 10)}`);
  assert.equal(rows[0].payload.reason, 'full');
  assert.equal(rows[0].payload.via, 'link');
  assert.equal(rows[0].payload.count, 2, 'the repeat bumps the count');
  assert.ok(rows[0].payload.last_at);

  const strip = await events.latestEvents(lg.leagueId, { limit: 10 });
  assert.ok(strip.every((e) => e.kind !== 'join_refused'), 'never in "Latest in the league"');

  // open a seat: the join lands on Your six, and the join line says which door
  await sql`UPDATE player_leagues SET max_members = 12 WHERE id = ${lg.leagueId}`;
  const r2 = await invite.joinByInvite(joiner.id, token);
  assert.equal(r2.ok, true);
  assert.equal(r2.landHref, `/run/cfp/join?league=${lg.leagueId}`);
  const [j] = await sql`SELECT payload FROM league_events WHERE league_id = ${lg.leagueId} AND user_id = ${joiner.id} AND kind = 'join'`;
  assert.deepEqual(j.payload, { via: 'link' });
  const again = await invite.joinByInvite(joiner.id, token);
  assert.equal(again.already, true);
  assert.equal(again.landHref, `/run/cfp/join?league=${lg.leagueId}`);

  // the joiner's board list has the league, so the banner names it
  const { leaguesForBoard } = await import('./boardScope.js');
  const mine = await leaguesForBoard(joiner.id, 'run', 'cfb');
  assert.equal(joinedLeague(String(lg.leagueId), mine)?.id, lg.leagueId);
});
