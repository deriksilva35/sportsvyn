// components/run/cfp/cfpScreens.test.mjs - The Run · CFP's six screens,
// RENDERED (and the picker MOUNTED for its chips and its ADD).
//
// LINEUP PRIVACY BEFORE THE LOCK is asserted on the RENDERED live screen: the
// rows go through liveRowsFrom exactly as the page sends them, and another
// reader's not-yet-kicked-off name must not be anywhere in the HTML.

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync, readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { install } from '../../../lib/testing/nextResolve.mjs';
import { stubPath } from '../../../lib/testing/stubDir.mjs';
install();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const F = (n) => stubPath(`__cfp_${n}.mjs`);
const MAP = { 'next/link': 'link', 'next/navigation': 'nav' };
registerHooks({ resolve(spec, ctx, next) {
  if (MAP[spec]) return { url: pathToFileURL(F(MAP[spec])).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runCfp')) return { url: pathToFileURL(F('action')).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runLeague')) return { url: pathToFileURL(F('leagueAction')).href, shortCircuit: true };
  return next(spec, ctx);
} });

let leagueView, lineupView;
let React, act, createRoot, html, M = {}, view, action, nav, leagueAction;
const roots = new Set();
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  writeFileSync(F('nav'), "export const pushes = []; export function useRouter(){return {push:(h)=>pushes.push(h),refresh(){}};}\n");
  writeFileSync(F('action'), [
    'export const calls = [];', 'export let reply = { ok: true };', 'export function setReply(r){reply=r;}',
    'export async function saveCfpPickAction(c,s,p){calls.push({c,s,p});return reply;}',
    'export async function clearCfpPickAction(c,s){calls.push({c,s,clear:true});return reply;}',
    'export async function submitSixAction(c,l){calls.push({c,l,submit:true});return reply;}',
  ].join('\n') + '\n');
  writeFileSync(F('leagueAction'), [
    'export const calls = [];', 'export let reply = { ok: true };', 'export function setReply(r){reply=r;}',
    'export async function createRunLeagueAction(sport,name){calls.push({create:[sport,name]});return reply;}',
    'export async function joinRunLeagueAction(sport,code){calls.push({join:[sport,code]});return reply;}',
  ].join('\n') + '\n');
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://sportsvyn.test/run/cfp' });
  global.window = dom.window; global.document = dom.window.document; global.self = dom.window;
  Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
  global.HTMLElement = dom.window.HTMLElement; global.IS_REACT_ACT_ENVIRONMENT = true;
  React = await import('react'); ({ act } = React);
  ({ createRoot } = await import('react-dom/client'));
  const { renderToStaticMarkup } = await import('react-dom/server');
  html = (C, props) => renderToStaticMarkup(React.createElement(C, props));
  for (const n of ['CfpLeagueActions', 'CfpFive', 'CfpPicker', 'CfpPlayerCard', 'CfpBoard', 'CfpLive', 'CfpHow', 'CfpHead']) M[n] = (await import(`./${n}.js`)).default;
  M.BoardsControl = (await import('../../boards/BoardsControl.js')).default;
  view = await import('../../../lib/run/cfpView.js');
  leagueView = await import('../../../lib/run/leagueView.js');
  lineupView = await import('../../../lib/run/lineupView.js');
  M.CfpRoundSwitch = (await import('./CfpLive.js')).CfpRoundSwitch;
  action = await import(pathToFileURL(F('action')).href);
  nav = await import(pathToFileURL(F('nav')).href);
  leagueAction = await import(pathToFileURL(F('leagueAction')).href);
});
afterEach(() => { for (const r of roots) { try { act(() => r.unmount()); } catch { /* gone */ } } roots.clear(); });
after(() => { for (const n of ['link', 'nav', 'action', 'leagueAction']) { try { unlinkSync(F(n)); } catch { /* gone */ } } });

const NOW = new Date();
const H = 3_600_000;
const at = (ms) => new Date(NOW.getTime() + ms).toISOString();
const CLUBS = [
  { teamId: 10, abbr: 'OSU', seed: 5, bye: false, opponent: 'TEN' }, { teamId: 11, abbr: 'TEN', seed: 12, bye: false, opponent: 'OSU' },
  { teamId: 12, abbr: 'UGA', seed: 6, bye: false, opponent: 'IU' }, { teamId: 13, abbr: 'IU', seed: 11, bye: false, opponent: 'UGA' },
];
const GAMES = [
  { matchId: '1', kickoffAt: at(-H), status: 'live', homeTeamId: 12, awayTeamId: 13 },
  { matchId: '2', kickoffAt: at(30 * H), status: 'scheduled', homeTeamId: 10, awayTeamId: 11 },
];
const P = (id, teamId, position, ppg, extra = {}) => ({ playerId: String(id), name: `Full ${id}`, short: `P. ${id}`, position, kind: position, teamId, team: CLUBS.find((c) => c.teamId === teamId).abbr, ppg, ...extra });
const POOL = { byClub: {
  10: [P(100, 10, 'QB', 24.1), P(101, 10, 'WR', 15, { status: 'q', statusNote: 'ankle' }), P(102, 10, 'WR', 12, { status: 'out', statusNote: 'knee' }), P(104, 10, 'WR', 9)],
  11: [P(111, 11, 'WR', 8), P(112, 11, 'WR', 7)],
  12: [P(120, 12, 'QB', 21)],
} };
const rowsFor = (slot, extra = {}) => view.pickRows(POOL, { slot, lineup: { wr1: { playerId: '104', teamId: 10 } }, used: { 111: 'first_round' }, clubs: CLUBS, games: GAMES, now: NOW, ...extra });

const BOARDS = [
  { key: 'sportsvyn', name: 'Sportsvyn', crew: false, href: '/run/cfp/board', standing: { rank: 3, total: 41 } },
  { key: 'league-4', name: 'Silva Family', crew: false, href: '/run/cfp/board?league=4', standing: { rank: 1, total: 6 } },
  { key: 'league-9', name: 'Work', crew: true, href: '/run/cfp/board?league=9', standing: null },
];

test('SCREEN 1 - your six: round strip, six slots, "+ Add a WR", burned note, board chips', () => {
  const strip = view.roundStrip({ current: 'first_round' });
  const slots = view.fiveSlots({ pool: POOL, slots: [{ slot: 'qb', playerId: '101', teamId: 10, name: 'P. 101', team: 'OSU', game: { kickoffAt: '2026-12-20T03:30:00Z', home: false, opponent: 'TEN' } }] });
  const h = html(M.CfpFive, { contestId: 9, slots, strip, canEnter: true, signedIn: true,
    burned: [{ playerId: '9', name: 'Old Pick', short: 'RD1' }],
    boards: BOARDS });
  assert.deepEqual([...h.matchAll(/data-round="(\w+)"/g)].map((m) => m[1]), ['first_round', 'quarterfinal', 'semifinal', 'final']);
  assert.match(h, /<b>RD1<\/b><span>Dec 18-19<\/span>/);
  assert.match(h, /<b>QF<\/b><span>Dec 30 \+ Jan 1<\/span>/);
  assert.match(h, /<b>SEMIS<\/b><span>Jan 14-15<\/span>/);
  assert.match(h, /<b>FINAL<\/b><span>Jan 25<\/span>/);
  assert.deepEqual([...h.matchAll(/data-slot="(\w+)" data-filled/g)].map((m) => m[1]), ['qb', 'rb', 'wr1', 'wr2', 'flex', 'flex2']);
  assert.equal([...h.matchAll(/class="cf-pos">FLEX<\/span>/g)].length, 2, 'two FLEX rows');
  assert.match(h, /1 of 6 set/);
  assert.match(h, /href="\/run\/cfp\/pick\?slot=wr1">\+ Add a WR</);
  assert.match(h, />\+ Add an RB</);
  assert.match(h, /data-status="q">Q</, 'the picked Q wears his badge');
  assert.match(h, /Questionable · ankle/);
  assert.match(h, /data-game="1"[^>]*>Sat Dec 19 · 7:30 PM PT · @ TEN</, 'the game line sits under the name, Pacific day + clock');
  assert.doesNotMatch(h, /cf-lock/, 'no per-slot lock label while open');
  assert.match(h, /Burned so far:/);
  assert.match(h, /Old Pick \(RD1\)/);
  // THE OLD BOTTOM "Boards" SECTION IS GONE; the one control sits right under the round strip.
  assert.doesNotMatch(h, /One entry counts on every board/);
  assert.doesNotMatch(h, /<h2>Boards<\/h2>/);
  assert.doesNotMatch(h, /\+ Start a league/);
  assert.doesNotMatch(h, /class="cf-chips"/);
  assert.ok(h.indexOf('data-boards-control') > h.indexOf('data-round="final"') && h.indexOf('data-boards-control') < h.indexOf('data-five="1"'),
    'the control is under the round strip, above the picks');
  assert.match(h, /YOUR BOARDS/);
  assert.match(h, /<span class="bc-name">Sportsvyn<\/span><span class="bc-rank">3rd of 41<\/span>/);
  // Signed out: no add links, a sign-in.
  const out = html(M.CfpFive, { slots: view.fiveSlots(null), strip, canEnter: false, signedIn: false, signinHref: '/signin?x' });
  assert.doesNotMatch(out, /\/run\/cfp\/pick/);
  assert.match(out, /Sign in to set your six/);
});

test('CfpHead: PREVIEW pill only on a preview round, and the five tabs (Bracket between Board and How it works)', () => {
  assert.match(html(M.CfpHead, { preview: true }), /data-preview="1">PREVIEW</);
  assert.doesNotMatch(html(M.CfpHead, { preview: false }), /PREVIEW/);
  assert.deepEqual([...html(M.CfpHead, { tab: 'live' }).matchAll(/class="cf-tab[^"]*"[^>]*href="([^"]+)"/g)].map((m) => m[1]),
    ['/run/cfp', '/run/cfp/live', '/run/cfp/board', '/run/cfp/bracket', '/run/cfp/how']);
  assert.deepEqual([...html(M.CfpHead, { tab: 'bracket' }).matchAll(/class="cf-tab[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]),
    ['Your six', 'Live', 'Board', 'Bracket', 'How it works'], 'the label order');
  assert.match(html(M.CfpHead, { tab: 'bracket' }), /class="cf-tab on" aria-current="page" href="\/run\/cfp\/bracket">Bracket</);
  // The row scrolls sideways at 390px and never wraps: the CSS says so.
  const css = readFileSync(path.join(__dirname, '../../../app/run/cfp/cfp.css'), 'utf8');
  assert.match(css.match(/\.cf-tabs \{[^}]*\}/)[0], /overflow-x:\s*auto/);
  assert.doesNotMatch(css.match(/\.cf-tabs \{[^}]*\}/)[0], /flex-wrap:\s*wrap/);
  assert.match(css.match(/\.cf-tab \{[^}]*\}/)[0], /flex:\s*0 0 auto/);
});

test('SCREEN 2 - pick a player: team chips, Playing only ON, burned / in-your-five greyed + tagged, OUT says why, Q warns', () => {
  const rows = rowsFor('wr2');
  const h = html(M.CfpPicker, { rows, contestId: 9, slot: 'wr2', teams: CLUBS, days: [], canEnter: true });
  assert.match(h, /type="checkbox"[^>]*checked=""/, 'Playing only is on by default');
  assert.match(h, /<option value="10">OSU · 5<\/option>/);
  // Playing only hides OUT (102) and the opted-out / started ones; the WR slot shows only WRs.
  assert.doesNotMatch(h, /data-player="102"/);
  assert.doesNotMatch(h, /data-player="100"/, 'a QB is not offered for a WR slot');
  assert.match(h, /data-player="104"[^>]*data-tag="In your six"/);
  assert.doesNotMatch(h, /data-player="111"/, 'a used player is hidden by default');
  assert.match(h, /Questionable · ankle/);
  // THE GAME LINE on every row: "vs OPP" at home, then the day, the PT clock, the average.
  assert.match(h, /data-game="1">[A-Z][a-z]{2} [A-Z][a-z]{2} \d+ \u00b7 \d+:\d\d (AM|PM) PT \u00b7 vs TEN</);
  assert.doesNotMatch(h, /PST|PDT/);
  assert.match(h, /15 PPR avg/);
});

test('SCREEN 2 mounted: turning Playing only off shows OUT with its reason and a disabled ADD; ADD on a Q saves', async () => {
  const root = createRoot(document.getElementById('root')); roots.add(root);
  await act(async () => root.render(React.createElement(M.CfpPicker, { rows: rowsFor('wr2'), contestId: 9, slot: 'wr2', teams: CLUBS, days: [], canEnter: true })));
  const box = document.querySelector('[data-playing-only]');
  await act(async () => box.click());
  const out = document.querySelector('[data-player="102"]');
  assert.ok(out, 'OUT row shows with the toggle off');
  assert.match(out.textContent, /Out - he is not playing/);
  assert.equal(out.querySelector('button').disabled, true);
  // Team chip filters.
  const sel = document.querySelector('[data-team-select]');
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(sel, '11'); sel.dispatchEvent(new window.Event('change', { bubbles: true })); });
  assert.equal(document.querySelectorAll('[data-player]').length, 1, 'the used player is hidden');
  await act(async () => document.querySelector('[data-show-used]').click());
  assert.equal(document.querySelectorAll('[data-player]').length, 2, 'Show used brings him back');
  const used = document.querySelector('[data-player="111"]');
  assert.match(used.textContent, /Used in RD1/);
  assert.equal(used.querySelector('button').disabled, true, 'ADD stays disabled for a used player');
  await act(async () => document.querySelector('[data-show-used]').click());
  assert.match(window.location.search, /team=11/, '?team= follows the dropdown');
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(sel, 'all'); sel.dispatchEvent(new window.Event('change', { bubbles: true })); });
  assert.doesNotMatch(window.location.search, /team=/);
  // ADD the Q.
  action.calls.length = 0;
  // A REFUSAL STAYS ON THE LIST: it prints the server's line, does not navigate, and the button is live again.
  const pushed = nav.pushes.length;
  action.setReply({ ok: false, reason: 'game_started', line: 'His team has kicked off - he is locked.' });
  await act(async () => document.querySelector('[data-add="101"]').click());
  assert.match(document.body.textContent, /His team has kicked off - he is locked\./);
  assert.equal(nav.pushes.length, pushed, 'no navigation on a refusal');
  assert.equal(document.querySelector('[data-add="101"]').disabled, false);
  // A SAVED PICK GOES STRAIGHT BACK TO THE ROSTER, in one tap: one push, no extra step.
  action.setReply({ ok: true });
  await act(async () => document.querySelector('[data-add="101"]').click());
  assert.deepEqual(action.calls.at(-1), { c: 9, s: 'wr2', p: { playerId: '101', teamId: 10, kind: 'WR', position: 'WR', name: 'P. 101', team: 'OSU' } });
  assert.equal(nav.pushes.at(-1), '/run/cfp');
  assert.equal(nav.pushes.length, pushed + 1);
  assert.equal(document.querySelector('[data-add="101"]').textContent, 'ADDED');
});

const G = (id, d, over = {}) => ({ matchId: String(id), home: true, opponent: 'MICH', kickoffAt: `2026-11-${d}T20:00:00Z`, dnp: false, points: 21.4, line: '7-114 rec · 1 TD', ...over });

test('SCREEN 3 - player card: status + updated time, note, amber missed line, tiles, tabbed log, ADD', () => {
  const row = rowsFor('wr2').find((r) => r.playerId === '101');
  const last5 = [G(1, 28, { home: false, opponent: 'PITT', dnp: true, points: null, line: null }), G(2, 21), G(3, 14)];
  const season = [...last5, G(4, '07'), G(5, '01', { opponent: 'UNC' })];
  const card = {
    tiles: [{ key: 'ppg', label: 'PPR / G', value: '15.0' }, { key: 'gp', label: 'GP', value: '4', sub: 'of 5 team games' }],
    last5, season,
    availability: { total: 5, played: 4, missed: 1, streak: 1, lastPlayedAt: '2026-11-21T20:00:00Z', firstMissedAt: '2026-11-28T20:00:00Z', missedOfLast5: 1, neverPlayed: false, warn: true },
  };
  const h = html(M.CfpPlayerCard, { row: { ...row, slotLabel: 'WR', note: 'Cleared to return Sat', warning: null, availLine: 'Last played Nov 21 · missed 1 straight' },
    card, statusAt: 'Mon Dec 14 · 3:00 PM PT', contestId: 9, canEnter: true });
  assert.match(h, /Status: Q<\/b> · Updated Mon Dec 14 · 3:00 PM PT/);
  assert.match(h, /class="cf-badge q"/, 'the status badge sits in the header');
  // NOTE under Status, ABOVE the amber missed-games line.
  const iNote = h.indexOf('data-status-note'); const iAvail = h.indexOf('data-avail');
  assert.ok(iNote > 0 && iAvail > iNote, 'note first, then the amber line');
  assert.match(h, /data-status-note="1">Cleared to return Sat</);
  assert.match(h, /class="cf-warn" data-avail="1">Last played Nov 21 · missed 1 straight</);
  assert.match(h, /<b>15.0<\/b><span>PPR \/ G<\/span>/);
  assert.match(h, /<b>4<\/b><span>GP<\/span><small>of 5 team games<\/small>/);
  // LAST 5 is the default tab; the date and the abbreviation share one column.
  assert.match(h, /role="tab"[^>]*aria-selected="true"[^>]*data-tab-btn="last5"/);
  assert.match(h, /<th class="o">DATE · OPP<\/th><th>LINE<\/th><th class="r">PTS<\/th>/);
  assert.match(h, /<td class="o">Nov 21 · vs MICH<\/td><td>7-114 rec · 1 TD<\/td><td class="r cf-pts">21.4<\/td>/);
  // A game he missed stays in the list: "-" for line and points.
  assert.match(h, /<tr class="dnp" data-dnp="1"><td class="o">Nov 28 · @ PITT<\/td><td>-<\/td><td class="r cf-pts">-<\/td>/);
  assert.equal((h.match(/<tr/g) ?? []).length, 1 + 3, 'header + three last-5 rows (the season rows are not drawn yet)');
  assert.match(h, /data-summary="1">Played 4 of 5 · missed 1 straight since Nov 28</);
  assert.match(h, /ADD AS WR/);
  // THE SAME GAME LINE as the list's row, under the name.
  assert.match(h, /data-game="1"[^>]*>[A-Z][a-z]{2} [A-Z][a-z]{2} \d+ · \d+:\d\d (AM|PM) PT · vs TEN</);
  // No card yet: says so, still shows the pool's avg.
  const none = html(M.CfpPlayerCard, { row, card: null, contestId: 9, canEnter: false });
  assert.match(none, /Game log on the way/);
  assert.doesNotMatch(none, /ADD/);
});

test('SCREEN 3 mounted: the Season tab shows every team game, newest first, DNP rows inline', async () => {
  const row = rowsFor('wr2').find((r) => r.playerId === '101');
  const last5 = [G(1, 28, { dnp: true, points: null, line: null }), G(2, 21)];
  const season = [...last5, G(3, 14), G(4, '07'), G(5, '01')];
  const root = createRoot(document.getElementById('root')); roots.add(root);
  await act(async () => root.render(React.createElement(M.CfpPlayerCard, { row, card: { tiles: [], last5, season, availability: null }, contestId: 9, canEnter: false })));
  assert.equal(document.querySelectorAll('.cf-log tbody tr').length, 2);
  await act(async () => document.querySelector('[data-tab-btn="season"]').click());
  const rows = [...document.querySelectorAll('.cf-log tbody tr')];
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => r.querySelector('td').textContent), ['Nov 28 · vs MICH', 'Nov 21 · vs MICH', 'Nov 14 · vs MICH', 'Nov 7 · vs MICH', 'Nov 1 · vs MICH']);
  assert.equal(rows[0].dataset.dnp, '1');
  assert.equal(document.querySelector('[data-tab-btn="season"]').getAttribute('aria-selected'), 'true');
  await act(async () => document.querySelector('[data-tab-btn="last5"]').click());
  assert.equal(document.querySelectorAll('.cf-log tbody tr').length, 2);
});

test('PICK ROW: the status note (even Active) and the amber missed line show, and ADD stays enabled', () => {
  const rows = rowsFor('wr2').map((r) => (r.playerId === '101' ? { ...r, note: 'Cleared to return Sat', warning: null, availLine: 'Last played Oct 24 · missed 5 straight' } : r));
  const h = html(M.CfpPicker, { rows, contestId: 9, slot: 'wr2', teams: CLUBS, days: [], canEnter: true });
  const row = new JSDOM(h).window.document.querySelector('[data-player="101"]');
  const text = row.textContent;
  assert.ok(text.indexOf('Cleared to return Sat') > 0 && text.indexOf('Last played Oct 24 · missed 5 straight') > text.indexOf('Cleared to return Sat'));
  assert.equal(row.querySelector('[data-avail]').className, 'cf-warn', 'amber, not the red error class');
  assert.equal(row.querySelector('button[data-add]').disabled, false);
});

test('SCREEN 4 - board: the boards control; you / total / rounds left; ranked rows; house tagged', () => {
  const columns = [{ round: 'first_round', short: 'RD1' }, { round: 'quarterfinal', short: 'QF' }, { round: 'semifinal', short: 'SEMIS' }, { round: 'final', short: 'FINAL' }];
  const rows = [
    { userId: 1, handle: 'ace', rank: 1, points: 80.2, rounds: { first_round: { kind: 'points', points: 80.2 } } },
    { userId: 7, handle: 'me', rank: 2, points: 60.5, rounds: { first_round: { kind: 'live', points: 60.5 } } },
    { userId: 9, handle: 'the Chalk', house: true, rank: 3, points: 40, rounds: { first_round: { kind: 'set' } } },
  ];
  const h = html(M.CfpBoard, { rows, columns, boards: BOARDS, viewerId: 7, roundsLeft: 4, liveRound: 'first_round' });
  assert.match(h, /data-boards-control/);
  assert.match(h, /\+ Start<\/button>/);
  assert.match(h, /<b>2nd<\/b><span>You<\/span>/);
  assert.match(h, /<b>60.5<\/b><span>Total<\/span>/);
  assert.match(h, /<b>4<\/b><span>Rounds left<\/span>/);
  assert.deepEqual([...h.matchAll(/data-rank="(\d+)" data-house="(\d)"/g)].map((m) => [m[1], m[2]]), [['1', '0'], ['2', '0'], ['3', '1']]);
  assert.match(h, /<em>the Chalk<\/em><small> · house<\/small>/);
  assert.match(h, /never count for prizes/);
  assert.match(h, /class="c live">60.5</);
  assert.match(html(M.CfpBoard, { rows: [], columns, preview: true }), /Preview rounds never count toward The Run totals/);
});

test('SCREEN 5 - live round: rank, "N playing · N to go", points, LINEUP; ANOTHER READER\'S UNLOCKED PICK IS NEVER RENDERED', () => {
  const entries = [
    { userId: 7, handle: 'me', lineup: { qb: { playerId: '100', teamId: 10, name: 'My Unlocked QB', team: 'OSU' } } },
    { userId: 8, handle: 'rival', lineup: {
      qb: { playerId: '120', teamId: 12, name: 'Rival Kicked Off', team: 'UGA' },
      wr1: { playerId: '101', teamId: 10, name: 'Rival Secret WR', team: 'OSU' },
      flex: { playerId: '112', teamId: 11, name: 'Rival Secret Flex', team: 'TEN' },
    } },
  ];
  const lines = [{ player_id: '120', match_id: 1, kickoff_at: GAMES[0].kickoffAt, source: 'bdl', pass_yds: 200, pass_td: 1 }];
  const rows = view.liveRowsFrom({ entries, rows: lines, games: GAMES, viewerId: 7, now: NOW });
  const h = html(M.CfpLive, { rows, roundLabel: 'First Round' });
  assert.doesNotMatch(h, /Rival Secret WR/);
  assert.doesNotMatch(h, /Rival Secret Flex/);
  assert.doesNotMatch(h, /TEN/, 'not even the team of an unlocked pick');
  assert.equal([...h.matchAll(/Hidden until kickoff/g)].length, 2, 'two hidden slots');
  assert.match(h, /Rival Kicked Off<span class="cf-badge live">LIVE<\/span>/);
  assert.match(h, /My Unlocked QB/, 'your own five is always shown');
  assert.match(h, /1 playing · 2 to go/);
  assert.match(h, /0 playing · 1 to go/);
  assert.deepEqual([...h.matchAll(/data-user="(\d+)" data-rank="(\d+)"/g)].map((m) => [m[1], m[2]]), [['8', '1'], ['7', '2']]);
  assert.equal([...h.matchAll(/class="cf-lu">LINEUP</g)].length, 2);
});

test('SCREEN 6 - how it works: six rules (the last: private leagues are members only), and the scoring card is the table\'s', async () => {
  const { SCORING, RECEPTION_PTS } = await import('../../../lib/fantasy/scoring.js');
  const h = html(M.CfpHow, {});
  assert.equal([...h.matchAll(/data-rule="\d"/g)].length, 6);
  assert.match(h, /Private leagues are members only\. House entries play only on the Sportsvyn board/);
  const keep = SCORING.passTd;
  try {
    SCORING.passTd = keep + 7;
    const retuned = html(M.CfpHow, {});
    assert.match(retuned, new RegExp(`data-score-value="passTd">\\+${keep + 7}<`), 'a retuned table reaches the page');
  } finally { SCORING.passTd = keep; }
  assert.match(h, new RegExp(`data-score-value="rec">\\+${RECEPTION_PTS.ppr}<`));
  // AND NO TYPED NUMBER in the component's source.
  const src = readFileSync(path.join(__dirname, 'CfpHow.js'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /\b(25|10|0\.04|-2|\+4|\+6)\b/);
});

test('MLB Run files are untouched by the CFP screens (no CFP import in them)', () => {
  for (const f of ['../RunRoster.js', '../../../app/run/page.js', '../../../app/run/board/page.js', '../../../app/actions/run.js']) {
    assert.doesNotMatch(readFileSync(path.join(__dirname, f), 'utf8'), /cfp/i, f);
  }
});

test('PICK ROW: the whole body is ONE link to the card, ADD is its sibling (no interactive inside a link), chevron + hint', () => {
  const rows = rowsFor('wr2');
  const h = html(M.CfpPicker, { rows, contestId: 9, slot: 'wr2', teams: CLUBS, days: [], canEnter: true });
  assert.match(h, /Tap a name for his season and last 5/);
  const dom = new JSDOM(h).window.document;
  const row = dom.querySelector('[data-player="101"]');
  const link = row.querySelector('a.cf-rowlink');
  assert.equal(link.getAttribute('href'), '/run/cfp/player/101?slot=wr2');
  assert.ok(link.textContent.includes('P. 101') && link.textContent.includes('PPR avg'), 'the name AND the meta are inside the link');
  assert.equal(link.querySelectorAll('a, button, input').length, 0, 'nothing interactive nested in the link');
  assert.equal(link.querySelector('.cf-chev').getAttribute('aria-hidden'), 'true');
  const add = row.querySelector('button[data-add]');
  assert.ok(add && !link.contains(add), 'ADD is outside the link');
  assert.equal(row.querySelectorAll('a').length, 1, 'one link per row');
  // A base prop moves every href (the NFL Run reuses these components).
  const nfl = html(M.CfpPicker, { rows, contestId: 9, slot: 'wr2', teams: CLUBS, days: [], canEnter: true, base: '/run/nfl' });
  assert.match(nfl, /href="\/run\/nfl\/player\/101\?slot=wr2"/);
  assert.doesNotMatch(nfl, /href="\/run\/cfp\//);
});

test('PLAYER CARD ADD: same action as the row, pending/ADDED label, push back to the roster (the base), refusal stays', async () => {
  const row = rowsFor('wr2').find((r) => r.playerId === '101');
  const root = createRoot(document.getElementById('root')); roots.add(root);
  await act(async () => root.render(React.createElement(M.CfpPlayerCard, { row: { ...row, slotLabel: 'WR' }, card: null, contestId: 9, canEnter: true, base: '/run/nfl' })));
  const btn = () => document.querySelector('[data-add="101"]');
  const pushed = nav.pushes.length;
  action.setReply({ ok: false, reason: 'game_started', line: 'His team has kicked off - he is locked.' });
  await act(async () => btn().click());
  assert.match(document.body.textContent, /His team has kicked off - he is locked\./);
  assert.equal(nav.pushes.length, pushed, 'a refusal stays on the card');
  action.setReply({ ok: true });
  await act(async () => btn().click());
  assert.deepEqual(action.calls.at(-1), { c: 9, s: 'wr2', p: { playerId: '101', teamId: 10, kind: 'WR', position: 'WR', name: 'P. 101', team: 'OSU' } });
  assert.equal(nav.pushes.at(-1), '/run/nfl');
  assert.equal(btn().textContent, 'ADDED');
});

// ---------------------------------------------------------------------------
// THE BOARD'S LEAGUE ACTIONS (run-board-leagues)
// ---------------------------------------------------------------------------
const COLS = [{ round: 'wild_card', short: 'WC' }, { round: 'divisional', short: 'DIV' }, { round: 'conference', short: 'CONF' }, { round: 'super_bowl', short: 'SB' }];

test('BOARDS CONTROL on the board: the old chip row is gone; the control is in its place, Start and Join beside it; signed out they link to sign-in', () => {
  const h = html(M.CfpBoard, { rows: [], columns: COLS, boards: BOARDS, viewerId: 7, base: '/run/nfl', sport: 'nfl' });
  const doc = new JSDOM(h).window.document;
  assert.equal(doc.querySelector('.cf-chips'), null);
  assert.equal(doc.querySelector('.cf-chipbar'), null);
  assert.equal(doc.querySelector('.bc [data-current]').getAttribute('data-current'), 'sportsvyn');
  assert.equal(doc.querySelector('.bc button[data-action="start"]').textContent, '+ Start');
  assert.equal(doc.querySelector('.bc button[data-action="join"]').textContent, 'Join');
  const inLeague = new JSDOM(html(M.CfpBoard, { rows: [], columns: COLS, boards: BOARDS, picked: { id: 4, name: 'Silva Family' }, viewerId: 7 })).window.document;
  assert.match(inLeague.querySelector('.bc-cur').textContent, /Silva Family.*1st of 6/, 'the current board shows its own rank');
  const out = new JSDOM(html(M.CfpBoard, { rows: [], columns: COLS, boards: BOARDS.slice(0, 1), viewerId: null, base: '/run/nfl', sport: 'nfl', signinHref: '/signin?next=x' })).window.document;
  assert.equal(out.querySelector('[data-action="start"]').getAttribute('href'), '/signin?next=x');
  assert.equal(out.querySelector('[data-action="join"]').getAttribute('href'), '/signin?next=x');
  assert.equal(out.querySelector('button[data-action]'), null, 'no sheet to open when signed out');
});

test('BOARDS CONTROL dropdown: lists exactly the boards given, in order, each with its rank or "no entry yet"; a row navigates by href', async () => {
  const root = createRoot(document.getElementById('root')); roots.add(root);
  await act(async () => root.render(React.createElement(M.BoardsControl, { boards: BOARDS, currentKey: 'sportsvyn', sport: 'cfb', signedIn: true })));
  assert.equal(document.querySelector('.bc-list'), null, 'closed until tapped');
  await act(async () => document.querySelector('.bc-cur').click());
  const rows = [...document.querySelectorAll('.bc-row')];
  assert.deepEqual(rows.map((r) => r.getAttribute('data-board')), ['sportsvyn', 'league-4', 'league-9']);
  assert.deepEqual(rows.map((r) => r.querySelector('.bc-rank').textContent), ['3rd of 41', '1st of 6', 'no entry yet']);
  assert.deepEqual(rows.map((r) => r.getAttribute('href')), ['/run/cfp/board', '/run/cfp/board?league=4', '/run/cfp/board?league=9']);
  await act(async () => document.querySelector('[data-action="join"]').click());
  assert.ok(document.getElementById('cf-league-code'), 'Join opens the code entry');
  await act(async () => [...document.querySelectorAll('.cf-sheet-hd .cf-x')].at(-1).click());
  await act(async () => document.querySelector('[data-action="start"]').click());
  assert.ok(document.getElementById('cf-league-name'), 'Start opens the create sheet (league / crew choice)');
  assert.ok(document.querySelector('[data-scope-group]'));
});

test('BOARDS CONTROL css: a 44px control and buttons, a sheet on a phone and a popover on a wide screen', () => {
  const css = readFileSync(path.join(__dirname, '../../../app/run/cfp/boards.css'), 'utf8');
  for (const sel of ['bc-cur', 'bc-btn']) assert.match(css.match(new RegExp('\\.' + sel + ' \\{[^}]*\\}'))[0], /min-height: 44px/, sel);
  assert.match(css.match(/\.bc-list \{[^}]*\}/)[0], /position: fixed/);
  assert.match(css.slice(css.indexOf('@media (min-width: 720px)')), /\.bc-list \{ position: absolute/);
});

test('START SHEET: Create files the league on THIS sport, then shows the code and the invite link with Share', async () => {
  leagueAction.setReply({ ok: true, leagueId: 31, joinCode: 'ABC234', inviteToken: 'TOKENTOKEN12' });
  const root = createRoot(document.getElementById('root')); roots.add(root);
  await act(async () => root.render(React.createElement(M.CfpLeagueActions, { sport: 'nfl', signedIn: true })));
  await act(async () => document.querySelector('[data-action="start"]').click());
  const input = document.getElementById('cf-league-name');
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'Silva Family');
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await act(async () => document.querySelector('.cf-sheet form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  assert.deepEqual(leagueAction.calls.at(-1), { create: ['nfl', 'Silva Family'] });
  assert.equal(document.querySelector('[data-invite-code]').getAttribute('data-invite-code'), 'ABC234');
  assert.match(document.querySelector('[data-invite-link]').getAttribute('data-invite-link'), /\/j\/TOKENTOKEN12$/);
  assert.ok(document.querySelector('[data-share]'));
});

test('JOIN SHEET: a code lands on that league\'s board URL; a short code is refused without a round trip', async () => {
  leagueAction.setReply({ ok: true, leagueId: 31, href: '/run/nfl/board?league=31' });
  const root = createRoot(document.getElementById('root')); roots.add(root);
  await act(async () => root.render(React.createElement(M.CfpLeagueActions, { sport: 'nfl', signedIn: true })));
  await act(async () => document.querySelector('[data-action="join"]').click());
  const input = document.getElementById('cf-league-code');
  const type = async (v) => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, v);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  const submit = async () => act(async () => document.querySelector('.cf-sheet form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  const before = leagueAction.calls.length;
  await type('abc'); await submit();
  assert.equal(leagueAction.calls.length, before, 'no server call for a short code');
  assert.match(document.querySelector('.cf-err').textContent, /six characters/);
  await type('abc-234'); await submit();
  assert.deepEqual(leagueAction.calls.at(-1), { join: ['nfl', 'ABC234'] });
  assert.equal(nav.pushes.at(-1), '/run/nfl/board?league=31');
});

test('TEST RUN COLUMNS: the heads read the test labels, and the row cells key into them', () => {
  const columns = leagueView.previewColumns('nfl', [{ label: 'TEST RD 2', roundIndex: 2 }, { label: 'TEST RD 1', roundIndex: 1 }]);
  assert.deepEqual(columns.map((c) => c.short), ['RD 1', 'RD 2'], 'the head drops TEST (the PREVIEW tag says it)');
  assert.deepEqual(columns.map((c) => c.label), ['TEST RD 1', 'TEST RD 2']);
  const rows = [{ userId: 7, handle: 'me', rank: 1, points: 30, rounds: { wild_card: { kind: 'points', points: 10 }, divisional: { kind: 'points', points: 20 } } }];
  const doc = new JSDOM(html(M.CfpBoard, { rows, columns, viewerId: 7, preview: true, base: '/run/nfl', sport: 'nfl' })).window.document;
  assert.deepEqual([...doc.querySelectorAll('.cf-rk.hd .c')].map((c) => c.textContent), ['RD 1', 'RD 2']);
  assert.deepEqual([...doc.querySelectorAll('.cf-rk.you .c')].map((c) => c.textContent), ['10', '20']);
  assert.doesNotMatch(doc.body.textContent, /\bWC\b|\bDIV\b|CONF|SB LXI/);
});

// ---------------------------------------------------------------------------
// BOARD ROWS OPEN LINEUPS (run-board-lineups)
// ---------------------------------------------------------------------------
test('LINEUPS - every board row links to that entry\'s lineup, carrying the round and the league; the house row too', () => {
  const rows = [
    { userId: 1, handle: 'ace', rank: 1, points: 80, rounds: {} },
    { userId: 7, handle: 'me', rank: 2, points: 60, rounds: {} },
    { userId: 9, handle: 'the Chalk', house: true, rank: 3, points: 40, rounds: {} },
  ];
  const doc = new JSDOM(html(M.CfpBoard, { rows, columns: COLS, boards: BOARDS, viewerId: 7, base: '/run/nfl', sport: 'nfl', round: 'divisional', picked: { id: 4, name: 'Silva Family' } })).window.document;
  const links = [...doc.querySelectorAll('.cf-rk[data-rank] a[data-lineup-link]')];
  assert.equal(links.length, 3, 'one lineup link per row');
  assert.deepEqual(links.map((a) => a.getAttribute('href')), [
    '/run/nfl/live?league=4&entry=1&round=divisional#e-1',
    '/run/nfl/live?league=4&entry=7&round=divisional#e-7',
    '/run/nfl/live?league=4&entry=9&round=divisional#e-9',
  ]);
  assert.match(links[2].getAttribute('aria-label'), /Chalk/, 'the house row is a link like any other');
  assert.equal(lineupView.lineupHref({ base: '/run/cfp', entry: 3 }), '/run/cfp/live?entry=3#e-3', 'no round, no league: just the entry');
});

test('LINEUPS - your own row carries a "Your six" link to the Your six page, and nobody else\'s does', () => {
  const rows = [{ userId: 1, handle: 'ace', rank: 1, points: 80, rounds: {} }, { userId: 7, handle: 'me', rank: 2, points: 60, rounds: {} }];
  const doc = new JSDOM(html(M.CfpBoard, { rows, columns: COLS, viewerId: 7, base: '/run/nfl', sport: 'nfl' })).window.document;
  const six = [...doc.querySelectorAll('a[data-your-six]')];
  assert.equal(six.length, 1);
  assert.equal(six[0].textContent, 'Your six');
  assert.equal(six[0].getAttribute('href'), '/run/nfl');
  assert.ok(doc.querySelector('.cf-rk.you a[data-your-six]'), 'it is on the you row');
  assert.equal(new JSDOM(html(M.CfpBoard, { rows, columns: COLS, viewerId: null, base: '/run/nfl' })).window.document.querySelector('a[data-your-six]'), null);
  assert.equal(doc.querySelector('a a'), null, 'no link inside a link');
});

test('LINEUPS - a round header switches the round param (and keeps the league)', () => {
  const doc = new JSDOM(html(M.CfpBoard, { rows: [], columns: COLS, viewerId: 7, base: '/run/nfl', sport: 'nfl', round: 'conference', picked: { id: 4, name: 'S' } })).window.document;
  const heads = [...doc.querySelectorAll('.cf-rk.hd a[data-round-head]')];
  assert.deepEqual(heads.map((a) => a.getAttribute('href')), COLS.map((c) => `/run/nfl/board?league=4&round=${c.round}`));
  assert.equal(doc.querySelector('.cf-rk.hd .c.on a').getAttribute('data-round-head'), 'conference');
  assert.equal(lineupView.boardRoundHref({ base: '/run/cfp', round: 'quarterfinal' }), '/run/cfp/board?round=quarterfinal');
  assert.equal(lineupView.roundFromParam(COLS, 'divisional'), 'divisional');
  assert.equal(lineupView.roundFromParam(COLS, 'nope'), null, 'a round that is not a column is no choice');
  assert.equal(lineupView.roundFromParam(COLS, undefined), null);
  assert.equal(lineupView.entryFromParam('12'), 12);
  assert.equal(lineupView.entryFromParam('12; drop'), null);
});

test('LINEUPS - the Live view: another reader\'s unlocked slots carry NO player in the data, locked ones are shown, your own six is whole', () => {
  const entries = [
    { userId: 7, handle: 'me', lineup: { qb: { playerId: '100', teamId: 10, name: 'Mine Unlocked', team: 'OSU' }, wr1: { playerId: '130', teamId: 12, name: 'Mine Kicked', team: 'UGA' } } },
    { userId: 8, handle: 'rival', lineup: { qb: { playerId: '120', teamId: 12, name: 'Rival Kicked Off', team: 'UGA' }, wr1: { playerId: '101', teamId: 10, name: 'Rival Secret WR', team: 'OSU' } } },
    { userId: 9, handle: 'the Chalk', house: true, lineup: { qb: { playerId: '121', teamId: 13, name: 'House Kicked', team: 'IU' }, rb: { playerId: '111', teamId: 11, name: 'House Secret RB', team: 'TEN' } } },
  ];
  const rows = view.liveRowsFrom({ entries, rows: [], games: GAMES, viewerId: 7, now: NOW });
  const by = (id) => rows.find((r) => r.userId === id);
  // the server data: the object the page serialises
  const wire = JSON.stringify([by(8), by(9)]);
  for (const hidden of ['Rival Secret WR', 'House Secret RB', '"101"', '"111"']) assert.ok(!wire.includes(hidden), `${hidden} is not in the data`);
  assert.ok(wire.includes('Rival Kicked Off') && wire.includes('House Kicked'), 'locked slots are in the data');
  assert.equal(by(8).slots.find((s) => s.slot === 'wr1').hidden, true);
  assert.equal(by(8).slots.find((s) => s.slot === 'qb').hidden, false);
  assert.equal(by(9).slots.find((s) => s.slot === 'rb').hidden, true, 'a house entry follows the same rule');
  assert.equal(by(9).slots.find((s) => s.slot === 'qb').name, 'House Kicked');
  // your own: every slot whole, kicked off or not
  assert.ok(by(7).slots.filter((s) => s.state !== 'empty').every((s) => !s.hidden && s.name));
  assert.equal(by(7).slots.find((s) => s.slot === 'qb').name, 'Mine Unlocked');
  // the rendered view, focused on the rival, is open and says why a slot is hidden
  const doc = new JSDOM(html(M.CfpLive, { rows, roundLabel: 'First Round', focus: 8 })).window.document;
  assert.equal(doc.querySelector('#e-8 details').hasAttribute('open'), true, 'the focused entry opens');
  assert.equal(doc.querySelector('#e-9 details').hasAttribute('open'), false);
  assert.match(doc.querySelector('#e-8 [data-slot="wr1"]').textContent, /Hidden until kickoff/);
  assert.doesNotMatch(doc.body.innerHTML, /Rival Secret WR|House Secret RB/);
});

test('LINEUPS - the round switcher: one link per round that exists, the picked one on, entry and league kept', () => {
  const rounds = [{ round: 'wild_card', short: 'WC' }, { round: 'divisional', short: 'DIV' }];
  const doc = new JSDOM(html(M.CfpRoundSwitch, { rounds, current: 'divisional', base: '/run/nfl', league: 4, entry: 8 })).window.document;
  assert.deepEqual([...doc.querySelectorAll('a[data-round]')].map((a) => a.getAttribute('href')), [
    '/run/nfl/live?league=4&entry=8&round=wild_card#e-8', '/run/nfl/live?league=4&entry=8&round=divisional#e-8']);
  assert.equal(doc.querySelector('a.on').getAttribute('data-round'), 'divisional');
  assert.equal(html(M.CfpRoundSwitch, { rounds: [rounds[0]], current: 'wild_card' }), '', 'one round: nothing to switch');
});

test('TEAM MARKS: every player row draws the scoreboard TeamMark - the helmet by sport + stored abbreviation, else its fallback', () => {
  const row = (team) => ({ playerId: `9${team}`, name: `P ${team}`, short: `P ${team}`, position: 'WR', kind: 'WR', teamId: 1, team, canAdd: true, eligible: true, playing: true });
  // pick rows, 28px: a CFB helmet; the same letters on the NFL screen are the NFL helmet; no helmet = the disc
  const cfb = html(M.CfpPicker, { rows: [row('UGA'), row('ZZZ')], contestId: 9, slot: 'wr1', teams: [], days: [], canEnter: true, sport: 'cfb' });
  assert.match(cfb, /data-mark="UGA"><img[^>]*data-teammark="headgear"[^>]*src="\/headgear\/cfb\/UGA@1x\.webp"[^>]*width="28"/);
  assert.match(cfb, /data-mark="ZZZ"><span[^>]*data-teammark="abbr"/, 'no helmet: TeamMark\'s own fallback, never a broken image');
  const nfl = html(M.CfpPicker, { rows: [row('MIA')], contestId: 9, slot: 'wr1', teams: [], days: [], canEnter: true, sport: 'nfl' });
  assert.match(nfl, /src="\/headgear\/nfl\/MIA@1x\.webp"/, 'MIA on /run/nfl is the Dolphins, not the Hurricanes');
  // your six (28px) and the player card (28px) carry it too; a slot with no player draws none
  const five = html(M.CfpFive, { slots: [{ slot: 'qb', label: 'QB', playerId: '1', name: 'A', team: 'TEX', position: 'QB' }, { slot: 'rb', label: 'RB', add: '+ Add a RB', playerId: null }], strip: [], boards: [], sport: 'cfb' });
  assert.equal((five.match(/data-teammark=/g) ?? []).length, 1);
  assert.match(five, /src="\/headgear\/cfb\/TEX@1x\.webp"[^>]*width="28"/);
  const card = html(M.CfpPlayerCard, { row: { playerId: '1', name: 'A', short: 'A', team: 'IOWA', position: 'QB' }, sport: 'cfb' });
  assert.match(card, /src="\/headgear\/cfb\/IOWA@1x\.webp"/);
});

test('SUBMIT SIX: Pick N more (disabled) / Submit six / Submitted + the line / Submit changes; a refusal prints; hidden once locked', async () => {
  const { submitState, sixSignature } = await import('../../../lib/run/submitSix.js');
  const slotsCfb = ['qb', 'rb', 'wr1', 'wr2', 'flex', 'flex2'];
  const lineup = (n) => Object.fromEntries(slotsCfb.slice(0, n).map((s, i) => [s, { playerId: String(100 + i) }]));
  const five = (submit, over = {}) => html(M.CfpFive, { contestId: 9, slots: [], strip: [], canEnter: true, signedIn: true, phase: 'open', submit, ...over });
  // fewer than six: the label counts the empty slots, disabled
  let h = five(submitState({ lineup: lineup(4), sport: 'cfb' }));
  assert.match(h, /<button[^>]*disabled=""[^>]*data-submit-six[^>]*>Pick 2 more</);
  // full: enabled "Submit six"
  h = five(submitState({ lineup: lineup(6), sport: 'cfb' }));
  assert.match(h, /data-submit-state="submit"/);
  assert.doesNotMatch(h, /disabled=""[^>]*data-submit-six/);
  assert.match(h, />Submit six</);
  // not an open round, or the reader cannot enter: no button at all
  assert.doesNotMatch(five(submitState({ lineup: lineup(6), sport: 'cfb' }), { phase: 'live' }), /data-submit-six/);
  assert.doesNotMatch(five(submitState({ lineup: lineup(6), sport: 'cfb' }), { canEnter: false }), /data-submit-six/);
  assert.doesNotMatch(five(null), /data-submit-six/);
  // submitted and unchanged: "Submitted ✓", disabled, the confirmation line
  const marker = { at: 'x', sig: sixSignature(lineup(6), slotsCfb) };
  h = five(submitState({ lineup: lineup(6), sport: 'cfb', marker }));
  assert.match(h, /<button[^>]*disabled=""[^>]*data-submit-six[^>]*>Submitted \u2713</);
  assert.match(h, /Your six is in \u2713\. You can still swap players until each kickoff\./);
  // edited since: "Submit changes", enabled, no confirmation line
  h = five(submitState({ lineup: { ...lineup(6), qb: { playerId: '999' } }, sport: 'cfb', marker }));
  assert.match(h, />Submit changes</);
  assert.doesNotMatch(h, /Your six is in/);

  // MOUNTED: the tap calls the action with the contest (and the league), shows the confirmation, refreshes
  const { CfpSubmitButton } = await import('./CfpButtons.js');
  const root = createRoot(document.getElementById('root')); roots.add(root);
  const st = submitState({ lineup: lineup(6), sport: 'cfb' });
  action.calls.length = 0;
  action.setReply({ ok: false, reason: 'incomplete', line: 'Fill all six slots, then submit.' });
  await act(async () => root.render(React.createElement(CfpSubmitButton, { contestId: 9, submit: st, leagueId: 4 })));
  await act(async () => document.querySelector('[data-submit-six]').click());
  assert.match(document.body.textContent, /Fill all six slots, then submit\./);
  assert.equal(document.querySelector('[data-submit-six]').disabled, false, 'live again after a refusal');
  action.setReply({ ok: true });
  await act(async () => document.querySelector('[data-submit-six]').click());
  assert.deepEqual(action.calls.at(-1), { c: 9, l: 4, submit: true });
  assert.equal(document.querySelector('[data-submit-six]').textContent, 'Submitted \u2713');
  assert.equal(document.querySelector('[data-submit-six]').disabled, true);
  assert.match(document.body.textContent, /Your six is in \u2713\. You can still swap players until each kickoff\./);
});
