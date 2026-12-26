// components/run/cfp/runJoinScreens.test.mjs - JOIN-FIRST on The Run (mock Join4), mounted in jsdom: the Join step
// (Add my six / Pick a different six, the Sportsvyn opt-in with nothing preselected), the CONTEST picker and Manage
// contests, the "Same six as my Sportsvyn contest" switch, the first-six crew sheet (all OFF), the hub, and Your six's
// six on a league (links carry the league, the burned line is this contest's). The actions are stubs; every rule they
// stand for is lib/run/joinFirstRun.test.mjs's.

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { install } from '../../../lib/testing/nextResolve.mjs';
import { stubPath } from '../../../lib/testing/stubDir.mjs';

install();
const F = (n) => stubPath(`__rj_${n}.mjs`);
const MAP = { 'next/link': 'link', 'next/navigation': 'nav' };
registerHooks({ resolve(spec, ctx, next) {
  if (MAP[spec]) return { url: pathToFileURL(F(MAP[spec])).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runCfp')) return { url: pathToFileURL(F('action')).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runLeague')) return { url: pathToFileURL(F('leagueAction')).href, shortCircuit: true };
  return next(spec, ctx);
} });

let React, act, createRoot, html, M = {}, action, nav, view;
const roots = new Set();
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  writeFileSync(F('nav'), "export const pushes = []; export let refreshes = 0; export function useRouter(){return {push:(h)=>pushes.push(h),refresh(){refreshes+=1;}};}\n");
  writeFileSync(F('action'), [
    'export const calls = [];', 'export let reply = { ok: true };', 'export function setReply(r){reply=r;}',
    'export async function saveCfpPickAction(...a){calls.push({save:a});return reply;}',
    'export async function clearCfpPickAction(...a){calls.push({clear:a});return reply;}',
    'export async function submitSixAction(...a){calls.push({submit:a});return reply;}',
    'export async function enterRunContestAction(...a){calls.push({enter:a});return reply;}',
    'export async function setRunLinkAction(...a){calls.push({link:a});return reply;}',
    'export async function changeRunContestsAction(...a){calls.push({change:a});return reply;}',
  ].join('\n') + '\n');
  writeFileSync(F('leagueAction'), 'export async function createRunLeagueAction(){return {ok:false};}\nexport async function joinRunLeagueAction(){return {ok:false};}\n');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://sportsvyn.test/run/cfp' });
  global.window = dom.window; global.document = dom.window.document; global.self = dom.window;
  Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
  global.HTMLElement = dom.window.HTMLElement; global.IS_REACT_ACT_ENVIRONMENT = true;
  React = await import('react'); ({ act } = React);
  ({ createRoot } = await import('react-dom/client'));
  const { renderToStaticMarkup } = await import('react-dom/server');
  html = (C, props, kids) => renderToStaticMarkup(React.createElement(C, props, kids));
  const rc = await import('./RunContests.js');
  Object.assign(M, { Bar: rc.RunContestBar, Link: rc.RunLinkSwitch, Ask: rc.RunCrewAsk, Hub: rc.RunHub });
  const js = await import('./RunJoinStep.js');
  M.Join = js.default; M.SvStep = js.RunSportsvynStep;
  M.Five = (await import('./CfpFive.js')).default;
  view = await import('../../../lib/run/cfpView.js');
  action = await import(pathToFileURL(F('action')).href);
  nav = await import(pathToFileURL(F('nav')).href);
});
afterEach(() => { for (const r of roots) { try { act(() => r.unmount()); } catch { /* gone */ } } roots.clear(); action.calls.length = 0; nav.pushes.length = 0; action.setReply({ ok: true }); });
after(() => { for (const n of ['link', 'nav', 'action', 'leagueAction']) { try { unlinkSync(F(n)); } catch { /* gone */ } } });

async function mount(C, props) {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host); roots.add(root);
  await act(async () => { root.render(React.createElement(C, props)); });
  return host;
}
const click = async (el) => { assert.ok(el, 'element exists'); await act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }); };

const COUNTS = 'Counts on the Sportsvyn board too · earns coins';

test('THE JOIN STEP (14 Dec): "Same six as my Sportsvyn contest" is ON by default; no yes/no; the one line is there', async () => {
  const host = await mount(M.Join, { base: '/run/cfp', contestId: 7, league: { id: 4, name: 'Keeper league', crew: false }, inSportsvyn: false });
  assert.match(host.textContent, /✓ YOU’RE IN/); assert.match(host.textContent, /KEEPER LEAGUE/);
  assert.match(host.textContent, /YOUR SIX FOR THIS LEAGUE/);
  assert.match(host.querySelector('[data-join-opt="linked"]').textContent, /Same six as my Sportsvyn contest/);
  assert.equal(host.querySelector('[data-join-opt="linked"] input').checked, true, 'linked is the default');
  assert.equal(host.querySelector('[data-join-go]').disabled, false, 'no question to answer first');
  for (const sel of ['[data-also-sv]', '[data-sv-yes]', '[data-sv-no]', '.jf-yn', '.jf-also']) assert.equal(host.querySelector(sel), null, sel);
  assert.doesNotMatch(host.textContent, /Also enter the Sportsvyn contest|Yes, enter it|No thanks|unless you tap Yes|needs the Sportsvyn contest/);
  assert.equal(host.querySelector('[data-counts-line]').textContent, COUNTS);
  await click(host.querySelector('[data-join-go]'));
  assert.deepEqual(action.calls, [{ enter: [7, { leagueId: 4, linked: true }] }]);
  assert.deepEqual(nav.pushes, ['/run/cfp?league=4'], 'lands on Your six for the league');
});

test('THE JOIN STEP: "Pick a different six" still works and sends linked: false', async () => {
  const host = await mount(M.Join, { base: '/run/nfl', contestId: 8, league: { id: 5, name: 'Work', crew: true }, inSportsvyn: false });
  await click(host.querySelector('[data-join-opt="own"] input'));
  assert.equal(host.querySelector('[data-join-opt="own"] input').checked, true);
  assert.equal(host.querySelector('[data-counts-line]').textContent, COUNTS, 'the line stays: the league still counts there');
  await click(host.querySelector('[data-join-go]'));
  assert.deepEqual(action.calls, [{ enter: [8, { leagueId: 5, linked: false }] }]);
  assert.deepEqual(nav.pushes, ['/run/nfl?league=5']);
});

test('THE JOIN STEP for a reader already in the Sportsvyn contest: the same step; a refusal prints the server line', async () => {
  action.setReply({ ok: false, line: 'Every team in this round has kicked off - join from the next round.' });
  const host = await mount(M.Join, { contestId: 9, league: { id: 6, name: 'Pals', crew: false }, inSportsvyn: true, svFilled: 4 });
  assert.equal(host.querySelector('[data-also-sv]'), null);
  assert.match(host.textContent, /4 of 6 set/);
  assert.equal(host.querySelector('[data-counts-line]').textContent, COUNTS);
  await click(host.querySelector('[data-join-go]'));
  assert.match(host.querySelector('[data-join-error]').textContent, /kicked off/);
  assert.deepEqual(nav.pushes, []);
});

test('?to=sportsvyn: ENTER is one tap and goes to Your six', async () => {
  const host = await mount(M.SvStep, { base: '/run/cfp', contestId: 3 });
  await click(host.querySelector('[data-sv-enter]'));
  assert.deepEqual(action.calls, [{ enter: [3, {}] }]); assert.deepEqual(nav.pushes, ['/run/cfp']);
});

test('THE CONTEST PICKER + MANAGE CONTESTS: entered contests only; the sheet switches send on / off', async () => {
  const entered = [{ key: 'sportsvyn', id: null, name: 'Sportsvyn contest' }, { key: 'league-4', id: 4, name: 'Keeper league', crew: false, linked: true }];
  const leagues = [{ id: 4, name: 'Keeper league', crew: false }, { id: 9, name: 'Work', crew: true }];
  const host = await mount(M.Bar, { base: '/run/cfp', contestId: 7, entered, current: 'league-4', leagues, inSportsvyn: true });
  assert.match(host.textContent, /CONTEST/);
  assert.deepEqual([...host.querySelectorAll('option')].map((o) => o.textContent), ['Sportsvyn contest', 'Keeper league']);
  assert.equal(host.querySelector('select').value, 'league-4');
  assert.equal(host.querySelector('[data-contests-line]').textContent, 'In 2 contests · Manage ›');
  await click(host.querySelector('[data-contests-open]'));
  assert.equal(host.querySelector('[data-contest-switch="4"]').getAttribute('aria-checked'), 'true');
  assert.equal(host.querySelector('[data-contest-switch="9"]').getAttribute('aria-checked'), 'false', 'a crew is OFF until switched on');
  await click(host.querySelector('[data-contest-switch="9"]'));
  await click(host.querySelector('[data-contest-switch="4"]'));
  await click(host.querySelector('[data-contests-apply]'));
  assert.deepEqual(action.calls, [{ change: [7, { on: [9], off: [4] }] }]);
  assert.deepEqual(nav.pushes, ['/run/cfp'], 'the league on screen was taken out: back to the default contest');
});

test('THE SWITCH: ON says edits follow; flipping it OFF asks the server; without the Sportsvyn contest it is off and says why', async () => {
  const host = await mount(M.Link, { contestId: 7, leagueId: 4, linked: true, inSportsvyn: true });
  assert.match(host.textContent, /Same six as my Sportsvyn contest/);
  assert.match(host.textContent, /On: changes to your Sportsvyn six show here too/);
  await click(host.querySelector('[data-link-switch]'));
  assert.deepEqual(action.calls, [{ link: [7, 4, false] }]);
  const off = await mount(M.Link, { contestId: 7, leagueId: 4, linked: false, inSportsvyn: true });
  assert.match(off.textContent, /Off: this league has its own six and its own burned list/);
  const no = await mount(M.Link, { contestId: 7, leagueId: 4, linked: false, inSportsvyn: false });
  assert.equal(no.querySelector('[data-link-switch]').disabled, true);
  assert.match(no.textContent, /Enter the Sportsvyn contest to use the same six here/);
});

test('THE FIRST-SIX CREW SHEET: every crew OFF; DONE with none switched on adds nothing', async () => {
  window.localStorage.clear();
  const crews = [{ id: 9, name: 'Work' }, { id: 11, name: 'Family' }];
  const host = await mount(M.Ask, { contestId: 7, crews, askKey: 'k1' });
  assert.match(host.textContent, /ALSO PLAY THIS SIX IN:/);
  assert.deepEqual([...host.querySelectorAll('[data-crew-switch]')].map((b) => b.getAttribute('aria-checked')), ['false', 'false']);
  await click(host.querySelector('[data-crew-apply]'));
  assert.deepEqual(action.calls, [], 'nothing switched on, nothing sent');
  assert.equal(window.localStorage.getItem('k1'), '1', 'asked once');
  const again = await mount(M.Ask, { contestId: 7, crews, askKey: 'k1' });
  assert.equal(again.querySelector('[data-crew-ask]'), null, 'not asked again on this device');
  const h2 = await mount(M.Ask, { contestId: 7, crews, askKey: 'k2' });
  await click(h2.querySelector('[data-crew-switch="11"]'));
  await click(h2.querySelector('[data-crew-apply]'));
  assert.deepEqual(action.calls, [{ change: [7, { on: [11], off: [] }] }]);
});

test('THE HUB: ENTER and JOIN are taps; nothing is entered by rendering it', async () => {
  const host = await mount(M.Hub, { base: '/run/cfp', contestId: 7, leagues: [{ id: 4, name: 'Keeper league', crew: false }] });
  assert.deepEqual(action.calls, []);
  assert.equal(host.querySelector('[data-hub-league="4"] a').getAttribute('href'), '/run/cfp/join?league=4');
  await click(host.querySelector('[data-sv-enter]'));
  assert.deepEqual(action.calls, [{ enter: [7, {}] }]);
  const out = html(M.Hub, { signedIn: false, signinHref: '/signin?next=x' });
  assert.match(out, /SIGN IN TO PLAY/);
});

test('YOUR SIX ON A LEAGUE: every link carries the league; the burned line is this contest\'s (mock copy)', () => {
  const slots = view.fiveSlots({ pool: { byClub: {} }, slots: [] });
  const h = html(M.Five, { contestId: 9, slots, canEnter: true, signedIn: true, burned: [], boards: [], contest: { leagueId: 4, joinFirst: true } });
  assert.match(h, /href="\/run\/cfp\/pick\?slot=qb&amp;league=4"/);
  assert.match(h, /<b>Burned in this contest:<\/b> nobody yet\. Each contest keeps its own burned list, so a different six here never uses up a player in your Sportsvyn contest\./);
  assert.match(h, /data-burn-contest="4"/);
  const today = html(M.Five, { contestId: 9, slots, canEnter: true, signedIn: true, burned: [], boards: [] });
  assert.match(today, /Burned so far:/, 'without join-first the screen is today\'s');
  assert.match(today, /href="\/run\/cfp\/pick\?slot=qb"/);
});

test('THE SWITCH REPAINTS ON THE TAP: aria-checked flips at once, the page refreshes; a refusal flips it back with the line', async () => {
  const sw = (h) => h.querySelector('[data-link-switch]');
  const r0 = nav.refreshes;
  const host = await mount(M.Link, { contestId: 7, leagueId: 4, linked: true, inSportsvyn: true });
  assert.equal(sw(host).getAttribute('aria-checked'), 'true');
  await click(sw(host));
  assert.equal(sw(host).getAttribute('aria-checked'), 'false', 'off without a reload');
  assert.match(host.textContent, /Off: this league has its own six/);
  assert.equal(nav.refreshes, r0 + 1, 'and the page is asked for the new six');
  // a refused relink (a locked slot differs): back to off, with the server's line
  action.setReply({ ok: false, line: 'A game in this six has kicked off with a different player. You can relink next round.' });
  const h2 = await mount(M.Link, { contestId: 7, leagueId: 4, linked: false, inSportsvyn: true });
  await click(sw(h2));
  assert.equal(sw(h2).getAttribute('aria-checked'), 'false', 'rolled back');
  assert.match(h2.querySelector('[data-link-error]').textContent, /kicked off/);
  assert.equal(nav.refreshes, r0 + 1, 'no refresh on a refusal');
});

test('THE SHEETS: switches move on the tap; a refused SAVE puts them back to what is saved, with the line', async () => {
  action.setReply({ ok: false, line: 'Every team in this round has kicked off - join from the next round.' });
  const entered = [{ key: 'sportsvyn', id: null, name: 'Sportsvyn contest' }, { key: 'league-4', id: 4, name: 'Keeper league', linked: true }];
  const leagues = [{ id: 4, name: 'Keeper league', crew: false }, { id: 9, name: 'Work', crew: true }];
  const host = await mount(M.Bar, { contestId: 7, entered, current: 'sportsvyn', leagues, inSportsvyn: true });
  await click(host.querySelector('[data-contests-open]'));
  await click(host.querySelector('[data-contest-switch="9"]'));
  assert.equal(host.querySelector('[data-contest-switch="9"]').getAttribute('aria-checked'), 'true');
  await click(host.querySelector('[data-contests-apply]'));
  assert.equal(host.querySelector('[data-contest-switch="9"]').getAttribute('aria-checked'), 'false', 'rolled back');
  assert.equal(host.querySelector('[data-contest-switch="4"]').getAttribute('aria-checked'), 'true');
  assert.match(host.querySelector('[data-contests-error]').textContent, /kicked off/);
  window.localStorage.clear();
  const ask = await mount(M.Ask, { contestId: 7, crews: [{ id: 9, name: 'Work' }], askKey: 'k3' });
  await click(ask.querySelector('[data-crew-switch="9"]'));
  assert.equal(ask.querySelector('[data-crew-switch="9"]').getAttribute('aria-checked'), 'true');
  await click(ask.querySelector('[data-crew-apply]'));
  assert.equal(ask.querySelector('[data-crew-switch="9"]').getAttribute('aria-checked'), 'false');
  assert.ok(ask.querySelector('[role="alert"]'), 'the line shows and the sheet stays');
});
