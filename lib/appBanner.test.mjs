// lib/appBanner.test.mjs - the App Store URL flag (APP_STORE_URL) that the "Get the app" bar reads.
// The old inline Draftvyn banner (components/appstore/AppBanner.js and its wrapper) was removed on
// 15 Dec; its component tests went with it, and these are the lib tests that still apply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { APP_STORE_URL_ENV, normalizeAppStoreUrl, appStoreUrl, shouldShowAppBanner } from './appBanner.js';

const src = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const REAL_URL = 'https://apps.apple.com/us/app/draftvyn/id6740000000';

test('the flag ships DARK: no env value means no banner anywhere', () => {
  for (const env of [{}, { [APP_STORE_URL_ENV]: '' }, { [APP_STORE_URL_ENV]: '   ' }]) {
    assert.equal(appStoreUrl(env), null, `env ${JSON.stringify(env)} produced a URL`);
    assert.equal(shouldShowAppBanner({ shell: false, url: appStoreUrl(env) }), false);
  }
  // undefined env object must not throw - a server render with no env at all is
  // a "no banner", not a 500 on the homepage.
  assert.equal(appStoreUrl(undefined), null);
});

test('a real App Store listing turns it on', () => {
  assert.equal(appStoreUrl({ [APP_STORE_URL_ENV]: REAL_URL }), REAL_URL);
  assert.equal(shouldShowAppBanner({ shell: false, url: REAL_URL }), true);
  // Surrounding whitespace is the single likeliest paste error; it should work.
  assert.equal(appStoreUrl({ [APP_STORE_URL_ENV]: `  ${REAL_URL}\n` }), REAL_URL);
});

test('a malformed or off-host value fails CLOSED, never to a wrong link', () => {
  const BAD = [
    'apps.apple.com/us/app/draftvyn/id1',   // no scheme
    'http://apps.apple.com/us/app/x/id1',   // not https
    'https://example.com/draftvyn',         // not Apple
    'https://apps.apple.com.evil.test/x',   // lookalike host
    'https://play.google.com/store/apps',   // right idea, wrong store
    'TODO', 'null', 'undefined', 'true',    // placeholder values people type
    '/sim',                                 // a relative path is not a listing
  ];
  for (const raw of BAD) {
    assert.equal(normalizeAppStoreUrl(raw), null, `accepted bad value: ${raw}`);
    assert.equal(shouldShowAppBanner({ shell: false, url: raw }), false, `showed for: ${raw}`);
  }
  // Non-strings (a mis-typed env shim) must not throw either.
  for (const raw of [null, undefined, 42, {}, []]) {
    assert.equal(normalizeAppStoreUrl(raw), null);
  }
});

test('the legacy itunes.apple.com host still resolves', () => {
  // Apple 301s these to apps.apple.com; an older listing URL should not be
  // treated as a typo and silently dropped.
  assert.ok(normalizeAppStoreUrl('https://itunes.apple.com/us/app/draftvyn/id1'));
});

test('shell suppresses the banner even with a perfectly valid URL', () => {
  assert.equal(shouldShowAppBanner({ shell: true, url: REAL_URL }), false);
  assert.equal(shouldShowAppBanner({ shell: true, url: null }), false);
  // Truthy non-boolean shell values (a prop threaded as a string or object)
  // must suppress too - failing open here is the expensive direction.
  for (const shell of ['sim-app', 1, {}]) {
    assert.equal(shouldShowAppBanner({ shell, url: REAL_URL }), false, `shell=${String(shell)} rendered`);
  }
  // Defaults: called with nothing at all, it stays dark.
  assert.equal(shouldShowAppBanner(), false);
});

test('the shell check precedes the flag check in the decision', () => {
  const s = src('lib/appBanner.js');
  const fn = s.slice(s.indexOf('export function shouldShowAppBanner'));
  assert.ok(fn.indexOf('if (shell) return false') < fn.indexOf('normalizeAppStoreUrl'),
    'shell must be checked before the URL, so no flag value can enable it in the app');
});


test('THE OLD INLINE BANNER IS GONE (15 Dec): the top bar replaces it on the home page and /sim', () => {
  for (const f of ['components/appstore/AppBanner.js', 'components/appstore/GetTheAppBanner.js', 'components/appstore/appBannerCopy.js', 'components/appstore/app-banner.css']) {
    assert.equal(existsSync(new URL(`../${f}`, import.meta.url)), false, f);
  }
  const files = execFileSync('git', ['ls-files', 'app', 'components'], { cwd: new URL('..', import.meta.url) }).toString().split('\n').filter((f) => f.endsWith('.js'));
  const hits = files.filter((f) => /GetTheAppBanner|appstore\/AppBanner/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')));
  assert.deepEqual(hits, [], 'nothing mounts or imports the old banner');
});
