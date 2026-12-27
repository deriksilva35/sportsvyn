// lib/featured.test.mjs - Play's FEATURED section (mock B, 8 Dec 2026): visibility by flag, every card
// state, the link targets, and the section drawn under PLAY above The Daily.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { stubPath } from './testing/stubDir.mjs';
import { install } from './testing/nextResolve.mjs';
import { FEATURED, FEATURED_LABEL, featuredFor, featuredSections, practiceCard, PRACTICE_SENTENCE, bracketCard, runCard, cfpSeasonOf, BRACKET_SENTENCE, RUN_SENTENCE } from './featured.js';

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
  'run-cfp': { round: 1, locksAt: LOCK, open: false, listed: false, live: false, settled: false, set: false, signedIn: false },
};

test('VISIBILITY: bracket on BRACKET_CFP_LOBBY; fantasy on RUN_CFP alone (preview); off -> never loaded', async () => {
  const called = [];
  const entries = FEATURED.map((e) => ({ ...e, load: async () => { called.push(e.key); return STATE[e.key]; } }));
  assert.deepEqual(await featuredFor(7, { now: BEFORE, env: {}, entries }), []);
  assert.deepEqual(called, [], 'flags off: nothing read');
  assert.deepEqual((await featuredFor(7, { now: BEFORE, env: { BRACKET_CFP_LOBBY: 'on' }, entries })).map((c) => c.key), ['bracket-cfp']);
  // RUN_CFP alone shows the fantasy card (as PREVIEW); the lobby flag is not needed for a preview.
  const run = await featuredFor(7, { now: BEFORE, env: { RUN_CFP: 'on' }, entries });
  assert.deepEqual(run.map((c) => [c.key, c.button.label]), [['run-cfp', 'PREVIEW']]);
  // RUN_CFP_LOBBY without RUN_CFP: the pages are closed, so no card.
  assert.deepEqual((await featuredFor(7, { now: BEFORE, env: { RUN_CFP_LOBBY: 'on' }, entries })).length, 0);
  // BRACKET_CFP alone (pages open by link) never lists the bracket.
  assert.deepEqual((await featuredFor(7, { now: BEFORE, env: { BRACKET_CFP: 'on' }, entries })).length, 0);
});

test('LINK TARGETS, NAMES, ICONS in config order; a loader that throws or finds nothing hides only its card', async () => {
  assert.equal(FEATURED_LABEL, 'COLLEGE FOOTBALL PLAYOFF');
  const both = await featuredFor(null, { now: BEFORE, env: ON, entries: stubbed(STATE) });
  assert.deepEqual(both.map((c) => [c.key, c.name, c.icon, c.href]), [
    ['bracket-cfp', 'NCAA BRACKET CHALLENGE', 'bracket', '/bracket/cfp'],
    ['run-cfp', 'NCAA PLAYOFF FANTASY', 'football', '/run/cfp'],
  ]);
  const errs = [];
  assert.deepEqual(await featuredFor(7, { now: BEFORE, env: ON, entries: stubbed(STATE, { boom: true }), onError: (n) => errs.push(n) }), []);
  assert.deepEqual(errs, ['featured:bracket-cfp', 'featured:run-cfp'], 'each failure is reported');
  const noBracket = await featuredFor(7, { now: BEFORE, env: ON, entries: stubbed({ ...STATE, 'bracket-cfp': null }) });
  assert.deepEqual(noBracket.map((c) => c.key), ['run-cfp']);
});

const btn = (c) => `${c.button.label}/${c.button.tone}`;

test('NFL PRACTICE (27 Dec): its own section right below the CFP cards, on RUN_NFL, PICK or "Your six is set" + EDIT', async () => {
  const KO = '2026-12-27T18:00:00.000Z'; // Sun Dec 27, 10:00 AM PT
  const state = { ...STATE, 'nfl-practice': { locksAt: KO, set: false, signedIn: true } };
  assert.deepEqual((await featuredFor(7, { now: BEFORE, env: ON, entries: stubbed(state) })).map((c) => c.key), ['bracket-cfp', 'run-cfp'], 'no RUN_NFL: no card');
  const all = await featuredFor(7, { now: BEFORE, env: { ...ON, RUN_NFL: 'on' }, entries: stubbed(state) });
  const p = all.find((c) => c.key === 'nfl-practice');
  assert.deepEqual([p.group, p.name, p.icon, p.href], ['nfl', 'NFL PLAYOFF FANTASY \u00b7 PRACTICE', 'football', '/run/nfl']);
  assert.equal(p.sentence, 'Weeks 17\u201318, just for fun. Real game starts with the Wild Card, Jan 16.');
  assert.equal(p.sentence, PRACTICE_SENTENCE);
  assert.equal(btn(p), 'PICK/volt');
  assert.equal(p.date, 'Locks at each kickoff \u00b7 next Sun 10:00 AM PT');
  const set = practiceCard({ locksAt: KO, set: true, signedIn: true });
  assert.deepEqual([set.sentence, btn(set)], ['Your six is set \u2713', 'EDIT/volt']);
  assert.equal(btn(practiceCard({ locksAt: KO, set: true, signedIn: false })), 'PICK/volt', 'signed out: never "set"');
  // sections: the CFP first, the NFL practice after it; an empty group is dropped
  const secs = featuredSections(all);
  assert.deepEqual(secs.map((x) => [x.group, x.label, x.items.map((c) => c.key)]), [
    ['cfp', 'COLLEGE FOOTBALL PLAYOFF', ['bracket-cfp', 'run-cfp']],
    ['nfl', 'NFL PLAYOFFS', ['nfl-practice']],
  ]);
  assert.deepEqual(featuredSections(all.filter((c) => c.group === 'nfl')).map((x) => x.group), ['nfl']);
  assert.deepEqual(featuredSections([]), []);
  // a loader with nothing (no practice round, or no kickoff ahead) hides only its card
  assert.deepEqual((await featuredFor(7, { now: BEFORE, env: { ...ON, RUN_NFL: 'on' }, entries: stubbed({ ...state, 'nfl-practice': null }) })).map((c) => c.key), ['bracket-cfp', 'run-cfp']);
});

test('THE BRACKET card: pick (signed out too), complete -> EDIT, after the lock -> pts · rank + BOARD', () => {
  const o = { now: BEFORE };
  const pick = bracketCard(STATE['bracket-cfp'], o);
  assert.deepEqual([pick.sentence, pick.date, btn(pick)], ['Pick who wins all 11 playoff games, from the first round to the title.', 'Locks Fri Dec 18 · 5:00 PM PT', 'PICK/volt']);
  assert.equal(pick.href, undefined, 'the card keeps its own href');
  assert.equal(btn(bracketCard({ locksAt: LOCK, total: 11, made: 10, complete: false, signedIn: true }, o)), 'PICK/volt');
  const done = bracketCard({ locksAt: LOCK, total: 11, made: 11, complete: true, signedIn: true }, o);
  assert.deepEqual([done.sentence, done.date, btn(done)], ['Your bracket is in ✓', 'Locks Fri Dec 18 · 5:00 PM PT', 'EDIT/volt']);
  const a = { now: AFTER };
  const after = bracketCard({ locksAt: LOCK, total: 11, made: 11, complete: true, points: 40, rank: 3, of: 41, signedIn: true }, a);
  assert.deepEqual([after.sentence, after.date, btn(after), after.href], ['40 pts · 3rd of 41', 'Locked Fri Dec 18', 'BOARD/volt', '/bracket/cfp/board']);
  assert.equal(bracketCard({ locksAt: LOCK, made: 11, points: 0, rank: null, signedIn: true }, a).sentence, '0 pts');
  assert.equal(bracketCard(STATE['bracket-cfp'], a).sentence, BRACKET_SENTENCE, 'signed out after the lock: the plain sentence');
  // THE LOCK LINE IS THE SAME FOR EVERYONE: the card takes no reader zone.
  for (const tz of [null, 'America/New_York', 'Europe/London']) assert.equal(bracketCard(STATE['bracket-cfp'], { now: BEFORE, tz }).date, 'Locks Fri Dec 18 · 5:00 PM PT');
});

test('THE FANTASY card: PREVIEW until Rd 1 opens AND it is listed; then PICK; set -> EDIT; live; final', () => {
  const pre = runCard(STATE['run-cfp']);
  assert.deepEqual([pre.sentence, pre.date, btn(pre)], ["Pick 6 players each round. Once a player's used, he's gone.", 'Round 1 opens Fri Dec 18', 'PREVIEW/outline']);
  assert.equal(btn(runCard({ ...STATE['run-cfp'], listed: true })), 'PREVIEW/outline', 'listed but no round open yet: still a preview');
  assert.equal(btn(runCard({ ...STATE['run-cfp'], open: true })), 'PREVIEW/outline', 'open but RUN_CFP_LOBBY off: a preview');
  const open = runCard({ ...STATE['run-cfp'], open: true, listed: true });
  assert.deepEqual([open.sentence, open.date, btn(open)], [RUN_SENTENCE, "Locks at each kickoff · first game Fri 5:00 PM PT", 'PICK/volt']);
  assert.equal(runCard({ ...STATE['run-cfp'], open: true, listed: true, set: true }).sentence, RUN_SENTENCE, 'signed out never says set');
  const set = runCard({ ...STATE['run-cfp'], open: true, listed: true, set: true, signedIn: true });
  assert.deepEqual([set.sentence, btn(set)], ['Your six is set ✓', 'EDIT/volt']);
  const live = runCard({ round: 2, open: true, listed: true, live: true, signedIn: true, rank: 5, of: 30 });
  assert.deepEqual([live.sentence, live.date, btn(live)], ['Rd 2 live · 5th of 30', 'Round 2 in play', 'BOARD/volt']);
  assert.equal(runCard({ round: 2, open: true, listed: true, live: true, signedIn: false, rank: 5, of: 30 }).sentence, 'Rd 2 live');
  assert.equal(runCard({ round: 3, open: true, listed: true, settled: true, signedIn: true }).sentence, 'Rd 3 final · next round soon');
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

test('THE SECTION: pink header + "Free · N games", the whole card is the link (bar, sentence, date, button); empty -> nothing', () => {
  assert.equal(html(Row, { items: [] }), '');
  const items = [
    { key: 'bracket-cfp', name: 'NCAA BRACKET CHALLENGE', icon: 'bracket', href: '/bracket/cfp', sentence: 'Your bracket is in ✓', date: 'Locks Fri Dec 18 · 5:00 PM PT', button: { label: 'EDIT', tone: 'volt' } },
    { key: 'run-cfp', name: 'NCAA PLAYOFF FANTASY', icon: 'football', href: '/run/cfp', sentence: RUN_SENTENCE, date: 'Round 1 opens Fri Dec 18', button: { label: 'PREVIEW', tone: 'outline' } },
  ];
  const h = html(Row, { items, label: FEATURED_LABEL });
  assert.match(h, /<span class="pl-fb-l">COLLEGE FOOTBALL PLAYOFF<\/span><span class="pl-fb-n">Free · 2 games<\/span>/);
  assert.match(h, /<a class="pl-fb-c" data-featured-key="bracket-cfp" href="\/bracket\/cfp"><span class="pl-fb-bar"><svg[^>]*>.*<\/svg><span class="pl-fb-name">NCAA BRACKET CHALLENGE<\/span><\/span>.*Your bracket is in ✓.*Locks Fri Dec 18 · 5:00 PM PT.*class="pl-fb-b pl-fb-b--volt" data-button="EDIT">EDIT .*<\/a>/);
  assert.match(h, /data-featured-key="run-cfp" href="\/run\/cfp">.*class="pl-fb-b pl-fb-b--outline" data-button="PREVIEW">PREVIEW /);
  assert.equal((h.match(/<a /g) ?? []).length, 2, 'one link per card, nothing nested');
  assert.match(html(Row, { items: items.slice(0, 1) }), /Free · 1 game</);
  const css = readFileSync(new URL('../components/games/play.css', import.meta.url), 'utf8');
  assert.match(css, /\.pl-fb-c \{[^}]*border: 2px solid var\(--arcade-live\)/, 'the existing pink border');
  assert.match(css, /\.pl-fb-c \{[^}]*border-radius: 18px/, 'radius 18, as the mock');
  assert.match(css, /\.pl-fb-bar \{[^}]*background: var\(--arcade-live\)/);
  assert.match(css, /\.pl-fb-b \{[^}]*min-height: 44px/, 'the button is a 44px target');
  assert.match(css, /\.pl-fb-g \{ display: grid; grid-template-columns: 1fr;/, 'stacked at 390px');
  assert.match(css, /@media \(min-width: 720px\) \{ \.pl-fb-g \{ grid-template-columns: repeat\(2/, 'side by side from 720px');
});

test('PLACEMENT: under PLAY, above The Daily; the lobby read carries it', () => {
  const src = readFileSync(new URL('../components/games/LobbyV3.js', import.meta.url), 'utf8');
  const top = src.indexOf('<h1>Play</h1>'); const feat = src.indexOf('<FeaturedRow'); const daily = src.indexOf('<DailyBanner');
  assert.match(src, /\(v\.featuredSections \?\? \[\{ group: 'cfp', label: v\.featuredLabel, items: v\.featured \?\? \[\] \}\]\)\.map\(\(s\) => \(\s*<FeaturedRow key=\{s\.group\} items=\{s\.items\} label=\{s\.label\} \/>/, 'one FeaturedRow per section');
  assert.ok(top > -1 && feat > top && daily > feat, 'PLAY < FEATURED < The Daily');
  const read = readFileSync(new URL('./games/lobbyV3.js', import.meta.url), 'utf8');
  assert.match(read, /S\('featured', \(\) => featuredFor\(uid,/);
  assert.match(read, /featured: featured \?\? \[\], featuredLabel: FEATURED_LABEL, featuredSections: featuredSections\(featured \?\? \[\]\)/);
});
