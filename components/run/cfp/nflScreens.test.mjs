// components/run/cfp/nflScreens.test.mjs - The Run · NFL's screens: the CFP's components drawn for sport
// 'nfl' (run-nfl-1). The strip reads WC / DIV / CONF / SB LXI, every link stays under /run/nfl, the
// eyebrow says NFL, the rules say "the 1 seed in each conference" - and the CFP's own screens are
// byte-for-byte what cfpScreens.test.mjs pins (they pass no sport).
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

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const F = (n) => stubPath(`__nflscr_${n}.mjs`);
const MAP = { 'next/link': 'link', 'next/navigation': 'nav' };
registerHooks({ resolve(spec, ctx, next) {
  if (MAP[spec]) return { url: pathToFileURL(F(MAP[spec])).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runCfp')) return { url: pathToFileURL(F('action')).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runLeague')) return { url: pathToFileURL(F('action')).href, shortCircuit: true };
  return next(spec, ctx);
} });

let React, act, createRoot, html, M = {}, view, action, nav;
const roots = new Set();
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  writeFileSync(F('nav'), "export const pushes = []; export function useRouter(){return {push:(h)=>pushes.push(h),refresh(){}};}\n");
  writeFileSync(F('action'), [
    'export const calls = [];', 'export let reply = { ok: true };',
    'export async function saveCfpPickAction(c,s,p){calls.push({c,s,p});return reply;}',
    'export async function clearCfpPickAction(c,s){calls.push({c,s,clear:true});return reply;}',
    'export async function submitSixAction(c,l){calls.push({c,l,submit:true});return reply;}',
    'export async function createRunLeagueAction(){return reply;}', 'export async function joinRunLeagueAction(){return reply;}',
  ].join('\n') + '\n');
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://sportsvyn.test/run/nfl' });
  global.window = dom.window; global.document = dom.window.document; global.self = dom.window;
  Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
  global.HTMLElement = dom.window.HTMLElement; global.IS_REACT_ACT_ENVIRONMENT = true;
  React = await import('react'); ({ act } = React);
  ({ createRoot } = await import('react-dom/client'));
  const { renderToStaticMarkup } = await import('react-dom/server');
  html = (C, props) => renderToStaticMarkup(React.createElement(C, props));
  for (const n of ['CfpFive', 'CfpPicker', 'CfpPlayerCard', 'CfpBoard', 'CfpLive', 'CfpHow', 'CfpHead']) M[n] = (await import(`./${n}.js`)).default;
  view = await import('../../../lib/run/cfpView.js');
  action = await import(pathToFileURL(F('action')).href);
  nav = await import(pathToFileURL(F('nav')).href);
});
afterEach(() => { for (const r of roots) { try { act(() => r.unmount()); } catch { /* gone */ } } roots.clear(); });
after(() => { for (const n of ['link', 'nav', 'action']) { try { unlinkSync(F(n)); } catch { /* gone */ } } });

const NOW = new Date();
const H = 3_600_000;
const at = (ms) => new Date(NOW.getTime() + ms).toISOString();
const CLUBS = [
  { teamId: 20, abbr: 'DEN', seed: 1, bye: true },
  { teamId: 21, abbr: 'BUF', seed: 3, bye: false, opponent: 'JAX' }, { teamId: 22, abbr: 'JAX', seed: 6, bye: false, opponent: 'BUF' },
];
const GAMES = [{ matchId: '1', kickoffAt: at(30 * H), status: 'scheduled', homeTeamId: 21, awayTeamId: 22 }];
const P = (id, teamId, position, ppg) => ({ playerId: String(id), name: `Full ${id}`, short: `P. ${id}`, position, kind: position, teamId, team: CLUBS.find((c) => c.teamId === teamId).abbr, ppg });
const POOL = { byClub: { 21: [P(210, 21, 'QB', 24.1), P(211, 21, 'WR', 15)], 22: [P(220, 22, 'WR', 12)] } };

test('THE STRIP reads WC / DIV / CONF / SB LXI with the published dates, the round in play marked', () => {
  const strip = view.roundStrip({ sport: 'nfl', current: 'wild_card' });
  const h = html(M.CfpFive, { slots: view.fiveSlots(null), strip, base: '/run/nfl', canEnter: false, signedIn: false });
  assert.deepEqual([...h.matchAll(/data-round="(\w+)" data-state="(\w+)"/g)].map((m) => `${m[1]}:${m[2]}`),
    ['wild_card:on', 'divisional:ahead', 'conference:ahead', 'super_bowl:ahead']);
  assert.match(h, /<b>WC<\/b><span>Jan 16-18<\/span>/);
  assert.match(h, /<b>DIV<\/b><span>Jan 23-24<\/span>/);
  assert.match(h, /<b>CONF<\/b><span>Jan 31<\/span>/);
  assert.match(h, /<b>SB LXI<\/b><span>Feb 14<\/span>/);
});

test('YOUR SIX for the NFL: QB, RB, WR, TE, FLEX, FLEX, every link under /run/nfl, nothing under /run/cfp', () => {
  const slots = view.fiveSlots({ contest: { sport: 'nfl' }, pool: POOL, slots: [{ slot: 'qb', playerId: '210', teamId: 21, name: 'P. 210', team: 'BUF' }] });
  const h = html(M.CfpFive, { contestId: 9, slots, strip: view.roundStrip({ sport: 'nfl' }), base: '/run/nfl', canEnter: true, signedIn: true,
    burned: [{ playerId: '9', name: 'Old Pick', short: 'WC' }],
    boards: [{ key: 'sportsvyn', name: 'Sportsvyn', href: '/run/nfl/board' }] });
  assert.deepEqual([...h.matchAll(/data-slot="(\w+)" data-filled/g)].map((m) => m[1]), ['qb', 'rb', 'wr1', 'te', 'flex', 'flex2']);
  assert.match(h, /href="\/run\/nfl\/pick\?slot=wr1">\+ Add a WR</);
  assert.match(h, /href="\/run\/nfl\/pick\?slot=te">\+ Add a TE</);
  assert.match(h, /href="\/run\/nfl\/pick\?slot=qb">Swap</);
  assert.doesNotMatch(h, /\/run\/cfp/);
  assert.match(h, /Old Pick \(WC\)/);
});

test('THE HEAD says NFL: eyebrow, aria label, the four tabs under /run/nfl; the CFP\'s stays CFP', () => {
  const h = html(M.CfpHead, { sport: 'nfl', tab: 'live' });
  assert.match(h, /<span class="cf-eb">THE RUN · NFL<\/span>/);
  assert.match(h, /aria-label="The Run · NFL"/);
  assert.match(h, /<h1 class="cf-title">The Run · NFL<\/h1>/);
  assert.deepEqual([...h.matchAll(/class="cf-tab[^"]*"[^>]*href="([^"]+)"/g)].map((m) => m[1]),
    ['/run/nfl', '/run/nfl/live', '/run/nfl/board', '/run/nfl/how']);
  assert.match(html(M.CfpHead, { sport: 'nfl', preview: true }), /data-preview="1">PREVIEW</);
  const cfp = html(M.CfpHead, {});
  assert.match(cfp, /THE RUN · CFP/);
  assert.deepEqual([...cfp.matchAll(/class="cf-tab[^"]*"[^>]*href="([^"]+)"/g)].map((m) => m[1]),
    ['/run/cfp', '/run/cfp/live', '/run/cfp/board', '/run/cfp/bracket', '/run/cfp/how']);   // the CFP alone has a Bracket tab
});

test('THE PICKER for the NFL: player links under /run/nfl, the bye club says why, the burn tags with its round', async () => {
  const rows = view.pickRows({ byClub: { ...POOL.byClub, 20: [P(200, 20, 'QB', 30)] } },
    { slot: 'qb', clubs: CLUBS, games: GAMES, now: NOW, sport: 'nfl', used: { 210: 'wild_card' } });
  const h = html(M.CfpPicker, { rows, contestId: 9, slot: 'qb', slotLabel: 'QB', teams: CLUBS.filter((c) => !c.bye), days: [], canEnter: true, base: '/run/nfl' });
  assert.doesNotMatch(h, /data-player="210"/, 'a used player is hidden by default');
  assert.match(h, /<option value="21">BUF · 3<\/option>/);
  // SHOW USED, remembered per user on this device: he comes back greyed at his ranked place, tagged, ADD disabled.
  window.localStorage.setItem('sv:run:showUsed:5', '1');
  const root = createRoot(document.getElementById('root')); roots.add(root);
  await act(async () => root.render(React.createElement(M.CfpPicker, { rows, contestId: 9, slot: 'qb', slotLabel: 'QB', teams: CLUBS.filter((c) => !c.bye), days: [], canEnter: true, base: '/run/nfl', uid: 5 })));
  const used = document.querySelector('[data-player="210"]');
  assert.ok(used, 'Show used was restored from storage');
  assert.match(used.querySelector('a').getAttribute('href'), /^\/run\/nfl\/player\/210\?slot=qb/);
  assert.equal(used.getAttribute('data-tag'), 'Used in WC');
  assert.equal(used.querySelector('button').disabled, true);
  assert.doesNotMatch(document.body.innerHTML, /\/run\/cfp/);
  window.localStorage.removeItem('sv:run:showUsed:5');
  // a throwing localStorage does not break the page
  const real = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('denied'); } });
  try {
    await act(async () => root.render(React.createElement(M.CfpPicker, { rows, contestId: 9, slot: 'qb', slotLabel: 'QB', teams: CLUBS.filter((c) => !c.bye), days: [], canEnter: true, base: '/run/nfl', uid: 6 })));
    assert.equal(document.querySelector('[data-player="210"]'), null, 'default OFF when storage throws');
    await act(async () => document.querySelector('[data-show-used]').click());
    assert.ok(document.querySelector('[data-player="210"]'), 'the tap still works this visit');
  } finally { Object.defineProperty(window, 'localStorage', real); }
  const bye = rows.find((r) => r.playerId === '200');
  assert.equal(bye.reason, 'club_has_bye');
  assert.match(bye.reasonLine, /1 seed in each conference/);
});

test('ADD on the NFL picker saves through the same action and lands back on /run/nfl', async () => {
  // the TE slot is TE only: the WR is greyed there
  const te = view.pickRows(POOL, { slot: 'te', clubs: CLUBS, games: GAMES, now: NOW, sport: 'nfl' });
  assert.equal(te.find((r) => r.playerId === '211').reason, 'wrong_kind');
  const rows = view.pickRows(POOL, { slot: 'wr1', clubs: CLUBS, games: GAMES, now: NOW, sport: 'nfl' });
  const root = createRoot(document.getElementById('root')); roots.add(root);
  await act(async () => root.render(React.createElement(M.CfpPicker, { rows, contestId: 9, slot: 'wr1', teams: CLUBS, days: [], canEnter: true, base: '/run/nfl' })));
  action.calls.length = 0;
  await act(async () => document.querySelector('[data-add="211"]').click());
  assert.deepEqual(action.calls[0], { c: 9, s: 'wr1', p: { playerId: '211', teamId: 21, kind: 'WR', position: 'WR', name: 'P. 211', team: 'BUF' } });
  assert.equal(nav.pushes.at(-1), '/run/nfl');
});

test('HOW IT WORKS for the NFL: the rules name the one bye seed; the scoring card is the Weekly\'s PPR table', () => {
  const h = html(M.CfpHow, { rules: view.cfpRules('nfl'), card: view.scoringCard() });
  assert.match(h, /Pick 6 a round: QB, RB, WR, TE, FLEX, FLEX\. each FLEX takes RB, WR or TE/);
  assert.match(h, /Your one six counts/);
  assert.doesNotMatch(h, /five/i);
  assert.match(h, /The 1 seed in each conference has a first-round bye/);
  assert.match(h, /burned for the rest of the postseason/);
  assert.match(h, /data-score-key="rec"/);
  assert.doesNotMatch(h, /Seeds 1-4/);
});

test('THE ROUTES: /run/nfl renders the CFP pages with sport nfl; the gate is the sport\'s own flag', () => {
  const read = (f) => readFileSync(path.join(REPO, f), 'utf8');
  const pins = [
    ['app/run/nfl/page.js', '../cfp/page', 'CfpFivePage'],
    ['app/run/nfl/pick/page.js', '../../cfp/pick/page', 'CfpPickPage'],
    ['app/run/nfl/player/[id]/page.js', '../../../cfp/player/[id]/page', 'CfpPlayerPage'],
    ['app/run/nfl/board/page.js', '../../cfp/board/page', 'CfpBoardPage'],
    ['app/run/nfl/live/page.js', '../../cfp/live/page', 'CfpLivePage'],
    ['app/run/nfl/how/page.js', '../../cfp/how/page', 'CfpHowPage'],
  ];
  for (const [f, from, fn] of pins) {
    const src = read(f);
    assert.match(src, new RegExp(`import ${fn} from '${from.replace(/[.[\]\\]/g, '\\$&')}'`), f);
    assert.match(src, new RegExp(`${fn}\\(\\{ \\.\\.\\.props, sport: 'nfl' \\}\\)`), f);
    assert.match(src, /export const dynamic = 'force-dynamic'/, f);
    assert.match(src, /The Run · NFL/, f);
  }
  // every CFP page takes the sport and gates on it; none hardcodes a /run/cfp link any more
  for (const f of ['app/run/cfp/page.js', 'app/run/cfp/pick/page.js', 'app/run/cfp/live/page.js', 'app/run/cfp/board/page.js',
    'app/run/cfp/how/page.js', 'app/run/cfp/player/[id]/page.js']) {
    const src = read(f);
    assert.match(src, /sport = CFP_SPORT/, f);
    assert.match(src, /cfpGate\(.*\{ sport \}\)/, f);
    assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//, ''), /['"`]\/run\/cfp/, `${f} builds its links from the sport's base`);
  }
  const gate = read('app/run/cfp/gate.js');
  assert.match(gate, /cfpContext\(uid, \{ now: new Date\(\), sport \}\)/);
  assert.match(gate, /if \(!ctx\.access\.view\) notFound\(\)/);
  // the action reads the sport off the CONTEST the pick names, so a CFP flag never opens an NFL pick
  const lib = read('lib/run/cfp.js');
  assert.match(lib, /isFootballSport\(c\.sport\)/);
});

test('YOUR SIX on a TEST round says the picks are cleared and the leagues stay (3 Dec); a real round does not', () => {
  const slots = view.fiveSlots({ contest: { sport: 'nfl' }, pool: POOL, slots: [] });
  const t = html(M.CfpFive, { contestId: 9, slots, strip: [], base: '/run/nfl', canEnter: true, signedIn: true, preview: true });
  assert.match(t, /data-preview-note="1">Test round - picks are cleared after it settles\. Your leagues stay\.</);
  const r = html(M.CfpFive, { contestId: 9, slots, strip: [], base: '/run/nfl', canEnter: true, signedIn: true });
  assert.doesNotMatch(r, /data-preview-note/);
});
