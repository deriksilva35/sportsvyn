import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appBarDecision, phonePlatform, isShellClient, hiddenPath, snoozed, normalizeAndroidUrl, APP_BAR_COPY, APP_BAR_SNOOZE_DAYS } from './appBar.js';

const IOS_URL = 'https://apps.apple.com/us/app/sportsvyn/id6792846231';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const CHROME_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const SHELL = `${SAFARI.replace(' Safari/604.1', '')} SportsvynApp/1`;
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const NOW = Date.parse('2026-12-15T18:00:00Z');
const base = { path: '/games', iosUrl: IOS_URL, androidUrl: null, now: NOW };

test('the copy is the one Derik wrote', () => {
  assert.equal(APP_BAR_COPY.line, 'Sportsvyn is better in the app');
  assert.equal(APP_BAR_COPY.cta, 'Get the app');
});

test('iPhone Safari and iPhone Chrome get the App Store link', () => {
  for (const ua of [SAFARI, CHROME_IOS]) assert.deepEqual(appBarDecision({ ...base, ua }), { show: true, url: IOS_URL, platform: 'ios' });
});

test('NEVER in the app: the UA token or the shell cookie, whatever else is true', () => {
  assert.equal(appBarDecision({ ...base, ua: SHELL }).show, false);
  assert.equal(appBarDecision({ ...base, ua: SAFARI, cookie: 'a=1; sv_shell=sim-app; b=2' }).show, false);
  assert.equal(isShellClient({ cookie: 'sv_shell=other' }), false);
});

test('never on desktop or iPad; Android only when an Android app exists (none today)', () => {
  assert.equal(appBarDecision({ ...base, ua: DESKTOP }).show, false);
  assert.equal(appBarDecision({ ...base, ua: IPAD }).show, false);
  assert.equal(appBarDecision({ ...base, ua: ANDROID }).why, 'no-app');
  const play = 'https://play.google.com/store/apps/details?id=com.sportsvyn.app';
  assert.deepEqual(appBarDecision({ ...base, ua: ANDROID, androidUrl: play }), { show: true, url: play, platform: 'android' });
  assert.equal(normalizeAndroidUrl('https://evil.example/x'), null);
  assert.equal(phonePlatform(DESKTOP), null);
});

test('no bar without a real App Store URL', () => {
  assert.equal(appBarDecision({ ...base, ua: SAFARI, iosUrl: null }).show, false);
  assert.equal(appBarDecision({ ...base, ua: SAFARI, iosUrl: 'http://apps.apple.com/x' }).show, false);
});

test('not on sign-in, /j/ invite pages or unsubscribe pages', () => {
  for (const path of ['/signin', '/signin/check-email', '/j/64EFDVG2J9FZ', '/unsubscribe', '/api/email/unsubscribe']) {
    assert.equal(hiddenPath(path), true, path);
    assert.equal(appBarDecision({ ...base, ua: SAFARI, path }).show, false, path);
  }
  for (const path of ['/', '/games', '/leagues/21', '/joinery']) assert.equal(hiddenPath(path), false, path);
});

test('dismiss hides it for 14 days, then it comes back; junk in storage shows it', () => {
  const day = 86_400_000;
  assert.equal(APP_BAR_SNOOZE_DAYS, 14);
  assert.equal(appBarDecision({ ...base, ua: SAFARI, dismissedAt: String(NOW - 13 * day) }).show, false);
  assert.equal(appBarDecision({ ...base, ua: SAFARI, dismissedAt: String(NOW - 14 * day - 1) }).show, true);
  for (const junk of [null, '', 'dismissed', 'NaN', '-5']) assert.equal(snoozed(junk, NOW), false, String(junk));
});

test('wiring: mounted in the root layout above the header, in flow, phone width only; storage in try/catch', () => {
  const layout = readFileSync(new URL('../app/layout.js', import.meta.url), 'utf8');
  assert.match(layout, /<GetTheAppBar iosUrl=\{appStoreUrl\(\)\} androidUrl=\{androidAppUrl\(\)\} \/>\s*\n\s*\{\/\* HEADER ABOVE/);
  const css = readFileSync(new URL('../components/appstore/app-bar.css', import.meta.url), 'utf8');
  assert.match(css, /^\.svab \{ display: none; \}$/m);
  assert.match(css, /@media \(max-width: 599px\)/);
  assert.ok(!/position:\s*(fixed|sticky|absolute)/.test(css), 'the bar pushes the page down; it never floats over it');
  const comp = readFileSync(new URL('../components/appstore/GetTheAppBar.js', import.meta.url), 'utf8');
  assert.match(comp, /try \{\s*return window\.localStorage\.getItem/);
  assert.match(comp, /try \{\s*window\.localStorage\.setItem/);
});

test('the phone menu lists PLAY once: the volt button, not a nav item too', () => {
  const h = readFileSync(new URL('../components/GlobalHeader.js', import.meta.url), 'utf8');
  const drawer = h.slice(h.indexOf('className="gh-drawer"'));
  assert.match(drawer, /NAV\.filter\(\(n\) => n\.href !== HEADER_CTA\.href\)\.map/);
});
