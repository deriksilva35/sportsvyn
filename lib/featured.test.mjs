// lib/featured.test.mjs - Play's FEATURED row (7 Dec 2026): hidden while a lobby flag is off, the
// status lines, the link targets, and the row drawn under PLAY above The Daily.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { stubPath } from './testing/stubDir.mjs';
import { install } from './testing/nextResolve.mjs';
import { FEATURED, featuredFor, bracketStatus, runStatus, cfpSeasonOf } from './featured.js';

const PT = 'America/Los_Angeles';
const LOCK = '2026-12-19T01:00:00Z'; // Fri Dec 18, 5:00 PM PT
const BEFORE = new Date('2026-12-10T18:00:00Z');
const AFTER = new Date('2026-12-21T18:00:00Z');
const ON = { BRACKET_CFP_LOBBY: 'on', RUN_CFP: 'on', RUN_CFP_LOBBY: 'on' };

// Stub entries: the real flags and statuses, a loader that hands back fixed state (no DB).
const stubbed = (state, { boom = false } = {}) => FEATURED.map((e) => ({
  ...e, load: async () => { if (boom) throw new Error('boom'); return state[e.key]; },
}));
const STATE = {
  'bracket-cfp': { locksAt: LOCK, total: 11, made: 0, complete: false, signedIn: false },
  'run-cfp': { round: 1, locksAt: LOCK, live: false, settled: false, set: false, signedIn: false },
};

test('HIDDEN WHEN THE FLAG IS OFF: no chip, and its loader is never called', async () => {
  const called = [];
  const entries = FEATURED.map((e) => ({ ...e, load: async () => { called.push(e.key); return STATE[e.key]; } }));
  assert.deepEqual(await featuredFor(7, { now: BEFORE, tz: PT, env: {}, entries }), []);
  assert.deepEqual(called, [], 'flags off: nothing read');
  // Only the bracket's lobby flag: one chip.
  const one = await featuredFor(7, { now: BEFORE, tz: PT, env: { BRACKET_CFP_LOBBY: 'on' }, entries });
  assert.deepEqual(one.map((c) => c.key), ['bracket-cfp']);
  // RUN_CFP_LOBBY without RUN_CFP lists nothing: never a chip to a closed page.
  assert.deepEqual((await featuredFor(7, { now: BEFORE, tz: PT, env: { RUN_CFP_LOBBY: 'on' }, entries })).length, 0);
  // The page-opening flags alone (BRACKET_CFP / RUN_CFP) never list a chip.
  assert.deepEqual((await featuredFor(7, { now: BEFORE, tz: PT, env: { BRACKET_CFP: 'on', RUN_CFP: 'on' }, entries })).length, 0);
});

test('LINK TARGETS AND NAMES, in config order; a loader that throws or finds nothing hides only its own chip', async () => {
  const both = await featuredFor(null, { now: BEFORE, tz: PT, env: ON, entries: stubbed(STATE) });
  assert.deepEqual(both.map((c) => [c.key, c.name, c.href]), [
    ['bracket-cfp', 'THE BRACKET · CFP', '/bracket/cfp'],
    ['run-cfp', 'THE RUN · CFP', '/run/cfp'],
  ]);
  const errs = [];
  assert.deepEqual(await featuredFor(7, { now: BEFORE, env: ON, entries: stubbed(STATE, { boom: true }), onError: (n) => errs.push(n) }), []);
  assert.deepEqual(errs, ['featured:bracket-cfp', 'featured:run-cfp'], 'each failure is reported');
  const noBracket = await featuredFor(7, { now: BEFORE, env: ON, entries: stubbed({ ...STATE, 'bracket-cfp': null }) });
  assert.deepEqual(noBracket.map((c) => c.key), ['run-cfp']);
});

test('THE BRACKET status: pre-pick (signed out too), complete, after the lock', () => {
  const o = { now: BEFORE, tz: PT };
  assert.equal(bracketStatus(STATE['bracket-cfp'], o), 'Pick 11 games · locks Fri Dec 18 · 5:00 PM PT', 'signed out: the pre-pick line');
  assert.equal(bracketStatus({ locksAt: LOCK, total: 11, made: 10, complete: false, signedIn: true }, o), 'Pick 11 games · locks Fri Dec 18 · 5:00 PM PT');
  assert.equal(bracketStatus({ locksAt: LOCK, total: 11, made: 11, complete: true, signedIn: true }, o), 'Bracket in · locks Fri Dec 18');
  const a = { now: AFTER, tz: PT };
  assert.equal(bracketStatus({ locksAt: LOCK, total: 11, made: 11, complete: true, points: 40, rank: 3, of: 41, signedIn: true }, a), '40 pts · 3rd of 41');
  assert.equal(bracketStatus({ locksAt: LOCK, total: 11, made: 11, complete: true, points: 0, rank: null, signedIn: true }, a), '0 pts');
  assert.equal(bracketStatus({ locksAt: LOCK, total: 11, made: 0, signedIn: true }, a), 'Locked · see the board');
  assert.equal(bracketStatus(STATE['bracket-cfp'], a), 'Locked · see the board');
  // THE LOCK LINE IS THE SAME FOR EVERYONE (7 Dec 2026): no cookie (tz null = the server's Eastern fallback),
  // an Eastern reader and a London reader all read 5:00 PM PT - a first visit used to read "8 PM".
  for (const tz of [null, undefined, 'America/New_York', 'Europe/London']) {
    assert.equal(bracketStatus(STATE['bracket-cfp'], { now: BEFORE, tz }), 'Pick 11 games · locks Fri Dec 18 · 5:00 PM PT', `tz ${tz}`);
  }
});

test('THE RUN status: pick your six (signed out too), set, live with a rank, final', () => {
  const o = { tz: PT };
  assert.equal(runStatus(STATE['run-cfp'], o), 'Pick your six · Rd 1 Fri Dec 18');
  assert.equal(runStatus({ ...STATE['run-cfp'], signedIn: true, set: false }, o), 'Pick your six · Rd 1 Fri Dec 18');
  assert.equal(runStatus({ ...STATE['run-cfp'], signedIn: true, set: true }, o), 'Your six is set');
  assert.equal(runStatus({ ...STATE['run-cfp'], set: true }, o), 'Pick your six · Rd 1 Fri Dec 18', 'signed out never says set');
  assert.equal(runStatus({ round: 2, live: true, signedIn: true, rank: 5, of: 30 }, o), 'Rd 2 live · 5th of 30');
  assert.equal(runStatus({ round: 2, live: true, signedIn: false, rank: 5, of: 30 }, o), 'Rd 2 live');
  assert.equal(runStatus({ round: 3, settled: true, signedIn: true }, o), 'Rd 3 final · next round soon');
});

test('the CFP season: December is its own year, the January final the year before', () => {
  assert.equal(cfpSeasonOf(new Date('2026-12-07T00:00:00Z')), 2026);
  assert.equal(cfpSeasonOf(new Date('2027-01-20T00:00:00Z')), 2026);
});

// ---- the drawing ----------------------------------------------------------------------------
install();
const F = (n) => stubPath(`__featured_${n}.mjs`);
registerHooks({ resolve: (spec, ctx, next) => (spec === 'next/link' ? { url: pathToFileURL(F('link')).href, shortCircuit: true } : next(spec, ctx)) });
let React; let html; let Row;
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  html = (C, p) => renderToStaticMarkup(React.createElement(C, p));
  Row = (await import('../components/games/FeaturedRow.js')).default;
});
after(() => { try { unlinkSync(F('link')); } catch { /* gone */ } });

test('THE ROW: the whole chip is the link (star, name, status, arrow); nothing drawn when empty', () => {
  assert.equal(html(Row, { items: [] }), '');
  const h = html(Row, { items: [{ key: 'bracket-cfp', name: 'THE BRACKET · CFP', href: '/bracket/cfp', status: 'Bracket in · locks Fri Dec 18' }] });
  assert.match(h, /<a class="pl-feat-c" data-featured-key="bracket-cfp" href="\/bracket\/cfp">.*★ .*THE BRACKET · CFP.*Bracket in · locks Fri Dec 18.*→<\/span><\/a>/);
  const css = readFileSync(new URL('../components/games/play.css', import.meta.url), 'utf8');
  assert.match(css, /\.pl-feat-c \{[^}]*min-height: 44px/, 'never under 44px');
  assert.match(css, /\.pl-feat-c \{[^}]*background: var\(--arcade-live\)/, 'the existing pink, no new colour');
  assert.match(css, /\.pl-feat \{[^}]*flex-wrap: wrap/, 'wraps at phone width');
});

test('PLACEMENT: under PLAY, above The Daily; the lobby read carries it', () => {
  const src = readFileSync(new URL('../components/games/LobbyV3.js', import.meta.url), 'utf8');
  const top = src.indexOf('<h1>Play</h1>'); const feat = src.indexOf('<FeaturedRow'); const daily = src.indexOf('<DailyBanner');
  assert.ok(top > -1 && feat > top && daily > feat, 'PLAY < FEATURED < The Daily');
  const read = readFileSync(new URL('./games/lobbyV3.js', import.meta.url), 'utf8');
  assert.match(read, /S\('featured', \(\) => featuredFor\(uid,/);
  assert.match(read, /featured: featured \?\? \[\]/);
});
