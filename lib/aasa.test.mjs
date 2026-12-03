// Shape tests for the Apple App Site Association content (pure; no DB/env).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APPLE_APP_SITE_ASSOCIATION as AASA } from './aasa.js';

test('declares exactly the Draftvyn appID (TeamID.BundleID)', () => {
  const details = AASA.applinks.details;
  assert.equal(details.length, 1);
  assert.equal(details[0].appID, '87BX25MUHY.com.sportsvyn.draftvyn');
});

test('AUTH IS NEVER A UNIVERSAL LINK (3 Dec): every auth path is excluded BEFORE any claim, in both forms', () => {
  const [d] = AASA.applinks.details;
  const ex = ['/api/auth/*', '/auth/*', '/signin*', '/signout*'];
  // components (iOS 13+ / macOS): first match wins, so the excludes lead.
  const lead = d.components.slice(0, ex.length);
  assert.deepEqual(lead.map((c) => [c['/'], c.exclude]), ex.map((p) => [p, true]));
  assert.ok(d.components.slice(ex.length).every((c) => c.exclude !== true), 'nothing after the excludes is excluded');
  // paths (older iOS): NOT entries lead.
  assert.deepEqual(d.paths.slice(0, ex.length), ex.map((p) => `NOT ${p}`));
  // and nothing claims an auth path anywhere.
  const claims = [...d.components.filter((c) => !c.exclude).map((c) => c['/']), ...d.paths.filter((p) => !p.startsWith('NOT '))];
  for (const c of claims) assert.doesNotMatch(c, /^\/(api\/auth|auth|signin|signout)/, c);
  assert.ok(!JSON.stringify(AASA).includes('"/api/auth/callback/*"'), 'the old callback claim is gone');
  assert.deepEqual(d.appIDs, [d.appID]);
});

test('the sim surface stays claimed', () => {
  const { paths } = AASA.applinks.details[0];
  assert.ok(paths.includes('/sim*'), 'covers /sim*');
});

test('paths cover BOTH game routes, so an Activity\'s deep link opens the app', () => {
  // The Live Activity's static attributes carry
  // https://sportsvyn.com/<league>/game/<slug>. Without the claim, tapping the
  // card opens Safari - the link works either way, which is exactly why this
  // would go unnoticed.
  const { paths } = AASA.applinks.details[0];
  assert.ok(paths.includes('/nfl/game/*'), 'covers /nfl/game/*');
  assert.ok(paths.includes('/cfb/game/*'), 'covers /cfb/game/*');
});

test('apps is an empty array (Apple requires the key present)', () => {
  assert.deepEqual(AASA.applinks.apps, []);
});

test('serializes to valid JSON', () => {
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(AASA)));
});

test('the league invite link /j/* opens the app (thu-19), alongside every existing claim', () => {
  const [d] = AASA.applinks.details;
  assert.equal(d.appID, '87BX25MUHY.com.sportsvyn.draftvyn', 'the bundle id stays draftvyn');
  assert.deepEqual(d.paths.filter((p) => !p.startsWith('NOT ')), ['/sim*', '/nfl/game/*', '/cfb/game/*', '/j/*', '/games*', '/daily*']);
  assert.deepEqual(d.components.filter((c) => !c.exclude).map((c) => c['/']), ['/sim*', '/nfl/game/*', '/cfb/game/*', '/j/*', '/games*', '/daily*']);
});

test('/j/* is claimed only because the /j/ route exists - a claim on a 404 opens the app on nothing', async () => {
  const { existsSync } = await import('node:fs');
  const page = new URL('../app/j/[code]/page.js', import.meta.url);
  assert.ok(existsSync(page), 'app/j/[code]/page.js serves the invite link');
});

test('/daily* is claimed (the Daily share link) and the routes it opens exist', async () => {
  const { existsSync } = await import('node:fs');
  assert.ok(AASA.applinks.details[0].paths.includes('/daily*'));
  for (const rel of ['../app/daily/page.js', '../app/daily/board/page.js']) {
    assert.ok(existsSync(new URL(rel, import.meta.url)), rel);
  }
});
