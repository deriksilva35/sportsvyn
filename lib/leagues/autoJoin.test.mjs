// The invite survives every sign-in door and joins on the way back (15 Dec). Pure rules + the wiring of each door.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { autoJoinFor, autoJoinPath, signInToJoinPath, pendingInviteNext, JOIN_INTENT_COOKIE, PENDING_INVITE_COOKIE } from './pendingInvite.js';
import { withJoinedFlag, joinedBannerText } from './joinedBanner.js';
import { shellSigninHref } from '../shell/signinHref.js';
import { linkPathOf, isDeepLinkPath } from '../shell/resumeRule.js';

const src = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const KEY = '64EFDVG2J9FZ';

test('auto-join only when THIS browser pressed "Sign in to join" for THIS key', () => {
  assert.equal(autoJoinFor(KEY, KEY), true);
  assert.equal(autoJoinFor(KEY.toLowerCase(), KEY), true, 'keys compare as parsed');
  assert.equal(autoJoinFor('ZZZZZZZZZZZZ', KEY), false, 'another invite');
  for (const v of [null, undefined, '', 'nonsense!']) assert.equal(autoJoinFor(v, KEY), false, String(v));
  assert.notEqual(JOIN_INTENT_COOKIE, PENDING_INVITE_COOKIE, 'viewing a page is not pressing JOIN');
  assert.equal(signInToJoinPath(KEY), `/j/${KEY}/go`);
  assert.equal(autoJoinPath(KEY), `/j/${KEY}/join`);
});

test('every sign-in door comes back to /j/<key>: Apple + email code share the callbackUrl; the app keeps its marker', () => {
  assert.equal(shellSigninHref(`/j/${KEY}`, false), `/signin?callbackUrl=${encodeURIComponent(`/j/${KEY}`)}`);
  assert.match(shellSigninHref(`/j/${KEY}`, true), new RegExp(`callbackUrl=${encodeURIComponent(`/j/${KEY}?shell=sim-app`).replace(/[?]/g, '\\?')}`));
  // A NEW ACCOUNT (and any session that signed in some other way) passes /age/check, which sends it to the invite.
  assert.deepEqual(pendingInviteNext(KEY, '/games'), { next: `/j/${KEY}`, clear: true });
  assert.deepEqual(pendingInviteNext(KEY, `/j/${KEY}`), { next: `/j/${KEY}`, clear: true });
  // THE APP'S COLD START: a tapped /j link is a deep link the resume rule never overrides (#200).
  assert.equal(linkPathOf(`https://sportsvyn.com/j/${KEY}`), `/j/${KEY}`);
  assert.equal(isDeepLinkPath(`/j/${KEY}`), true);
});

test('wiring: /go sets both cookies and goes to sign-in; /j turns the intent into the join; /join is guarded and spends it', () => {
  const go = code(src('app/j/[code]/go/route.js'));
  assert.match(go, /res\.cookies\.set\(PENDING_INVITE_COOKIE, key\.value, opts\)/);
  assert.match(go, /res\.cookies\.set\(JOIN_INTENT_COOKIE, key\.value, opts\)/);
  assert.match(go, /shellSigninHref\(back, isShell\)/);
  const page = code(src('app/j/[code]/page.js'));
  assert.match(page, /if \(isShell && userId == null && key\) redirect\(signInToJoinPath\(key\.value\)\)/, 'the app, signed out, goes through /go');
  assert.match(page, /autoJoinFor\(\(await cookies\(\)\)\.get\(JOIN_INTENT_COOKIE\)\?\.value, key\?\.value\)\) redirect\(autoJoinPath\(key\.value\)\)/);
  assert.match(page, /href=\{signInToJoinPath\(key\.value\)\}/);
  assert.match(page, /<b>Join \{lg\.name\}:<\/b> sign in to join/, 'league name first, said plainly');
  const join = code(src('app/j/[code]/join/route.js'));
  assert.match(join, /if \(!autoJoinFor\(request\.cookies\.get\(JOIN_INTENT_COOKIE\)\?\.value, key\.value\)\) return go\(here\)/, 'no cookie, no join');
  assert.match(join, /ageGateRefusal\(uid\)/);
  assert.match(join, /joinByInvite\(uid, key\.value\)/);
  assert.match(join, /withJoinedFlag\(r\.landHref \?\? `\/leagues\/\$\{r\.leagueId\}`, r\.leagueId\), \{ spend: true \}/);
});

test("You're in <league> ✓: only for the league the page shows", () => {
  assert.equal(withJoinedFlag('/run/cfp/join?league=21', 21), '/run/cfp/join?league=21&in=21');
  assert.equal(withJoinedFlag('/leagues/21', 21), '/leagues/21?in=21');
  const lg = { id: 21, name: 'Silva NCAA Fantasy' };
  assert.equal(joinedBannerText('21', lg), "You're in Silva NCAA Fantasy ✓");
  assert.equal(joinedBannerText('22', lg), null);
  assert.equal(joinedBannerText(undefined, lg), null);
  for (const rel of ['app/run/cfp/join/page.js', 'app/bracket/cfp/join/page.js']) assert.match(code(src(rel)), /inBanner = joinedBannerText\(q\.in, lg\)/, rel);
  // between rounds (no open contest) the Run step keeps the banner instead of bouncing to /run/cfp
  assert.match(code(src('app/run/cfp/join/page.js')), /if \(!contest\) \{[\s\S]*?joinedBannerText\(q\.in, lg0\)[\s\S]*?if \(!t\) redirect\(sc\.base\)/);
});

test('"Got a league code?" for signed-in readers in no leagues, on /games and both CFP games; dismissible', async () => {
  const { showsGotCode } = await import('./joinedBanner.js');
  assert.equal(showsGotCode(5, 0), true);
  assert.equal(showsGotCode(5, 2), false);
  assert.equal(showsGotCode(null, 0), false);
  for (const rel of ['app/games/page.js', 'app/run/cfp/page.js', 'app/bracket/cfp/page.js']) assert.match(src(rel), /<GotLeagueCodeGate userId=\{/, rel);
  const c = code(src('components/leagues/GotLeagueCode.js'));
  assert.match(c, /try \{\s*return window\.localStorage\.getItem\(GOT_CODE_DISMISS_KEY\)/);
  assert.match(c, /router\.push\(withJoinedFlag\(res\.landHref/);
  assert.match(code(src('components/leagues/GotLeagueCodeGate.js')), /FROM league_members WHERE user_id/);
});
