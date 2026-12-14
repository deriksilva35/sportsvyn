// components/bracketGame/joinFirst.test.mjs - the JOIN-FIRST screens MOUNTED (mocks docs/design/mocks/join-first):
//   Join1  ContestsHub     the Sportsvyn contest card ("N in", JOIN · FILL A BRACKET) and YOUR LEAGUES, each its JOIN
//   Join2  BracketContests after a save in the Sportsvyn contest: "use it in a league too?", nothing checked, caps
//   Join3  EnterContest    pick a bracket for a league; "Also enter it in the Sportsvyn contest?" - NOTHING preselected
// The server's rules are lib/bracketGame/joinFirst.test.mjs; this holds the screens to them.

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { install } from '../../lib/testing/nextResolve.mjs';
import { stubPath } from '../../lib/testing/stubDir.mjs';
install();

const F = (n) => stubPath(`__jf_${n}.mjs`);
const MAP = { 'next/link': 'link', 'next/navigation': 'nav' };
registerHooks({ resolve(spec, ctx, next) {
  if (MAP[spec]) return { url: pathToFileURL(F(MAP[spec])).href, shortCircuit: true };
  if (spec.endsWith('app/actions/bracket.js')) return { url: pathToFileURL(F('action')).href, shortCircuit: true };
  return next(spec, ctx);
} });

let React, act, createRoot, M = {}, nav;
const roots = new Set();
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  writeFileSync(F('nav'), "export const pushes = []; export let refreshes = 0; export function useRouter(){return {push(h){pushes.push(h);},refresh(){refreshes++;},replace(h){pushes.push(h);}};}\nexport function redirect(){throw new Error('redirect');}\nexport function notFound(){throw new Error('notFound');}\nexport function usePathname(){return '/bracket/cfp/board';}\nexport function useSearchParams(){return new URLSearchParams();}\n");
  writeFileSync(F('action'), 'export async function saveBracket(){return {ok:true};}\n');
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://sportsvyn.test/bracket/cfp' });
  global.window = dom.window; global.document = dom.window.document; global.self = dom.window;
  Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
  global.HTMLElement = dom.window.HTMLElement; global.IS_REACT_ACT_ENVIRONMENT = true;
  React = await import('react'); ({ act } = React);
  ({ createRoot } = await import('react-dom/client'));
  M.Hub = (await import('./ContestsHub.js')).default;
  M.Enter = (await import('./EnterContest.js')).default;
  M.Contests = (await import('./BracketContests.js')).default;
  nav = await import(pathToFileURL(F('nav')).href);
});
afterEach(() => { for (const r of roots) { try { act(() => r.unmount()); } catch { /* gone */ } } roots.clear(); document.getElementById('root').innerHTML = ''; nav.pushes.length = 0; window.localStorage.clear(); });
after(() => { for (const n of ['link', 'nav', 'action']) { try { unlinkSync(F(n)); } catch { /* gone */ } } });

async function mount(C, props) {
  const host = document.getElementById('root');
  const root = createRoot(host); roots.add(root);
  await act(async () => root.render(React.createElement(C, props)));
  return host;
}
const click = async (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
const recorder = () => { const calls = []; const r = (name, reply = { ok: true }) => async (...a) => { calls.push([name, ...a]); return typeof reply === 'function' ? reply(...a) : reply; }; return { calls, r }; };

const LEAGUES = [
  { id: 4, name: 'Keeper league', crew: false, cap: 2, used: 1, entrants: 8, rulesLine: 'Upset bonus · 2 brackets each' },
  { id: 6, name: 'Silva Family', crew: true, cap: 1, used: 0, entrants: 4, rulesLine: 'Standard · 1 bracket each' },
];

test('JOIN1: the Sportsvyn contest is a card you join ("N in", up to 5); each league its own JOIN or your state', async () => {
  const rec = recorder();
  const host = await mount(M.Hub, { signedIn: true, sportsvyn: { entrants: 1284, used: 0, cap: 5 }, leagues: LEAGUES, actions: { enter: rec.r('enter', { ok: true, entryId: 31 }) } });
  assert.match(host.querySelector('[data-contest="sportsvyn"]').textContent, /SPORTSVYN CONTEST1,284 inEveryone on Sportsvyn, one public board\. Up to 5 brackets\./);
  assert.match(host.querySelector('[data-contest="league-4"]').textContent, /Keeper league8 in · Upset bonus · 2 brackets each✓ 1 of 2/);
  assert.equal(host.querySelector('[data-join-league="6"]').getAttribute('href'), '/bracket/cfp/join?league=6');
  assert.match(host.querySelector('[data-contest="league-6"]').textContent, /Silva Family · Crew/);
  assert.match(host.textContent, /\+ Start a league · Join with code/);
  assert.match(host.textContent, /You’re only in a contest you join\. The Sportsvyn contest is one more contest, not automatic\./);
  // no bracket yet: one tap makes 'My bracket' in the Sportsvyn contest and opens it
  await click(host.querySelector('[data-join-sv="fresh"]'));
  assert.deepEqual(rec.calls, [['enter', { leagueId: null, name: 'My bracket' }]]);
  assert.deepEqual(nav.pushes, ['/bracket/cfp?b=31']);
});

test('JOIN1: with brackets the Sportsvyn JOIN picks one; once in, it says so; signed out, JOIN signs in', async () => {
  let host = await mount(M.Hub, { signedIn: true, hasBrackets: true, sportsvyn: { entrants: 3, used: 0, cap: 5 }, leagues: [] });
  assert.equal(host.querySelector('[data-join-sv="pick"]').getAttribute('href'), '/bracket/cfp/join?to=sportsvyn');
  act(() => [...roots].forEach((r) => r.unmount())); roots.clear();
  host = await mount(M.Hub, { signedIn: true, hasBrackets: true, sportsvyn: { entrants: 3, used: 2, cap: 5 }, leagues: [] });
  assert.match(host.querySelector('[data-joined="sportsvyn"]').textContent, /You’re in · 2 brackets/);
  assert.match(host.querySelector('[data-join-sv="more"]').textContent, /ADD A BRACKET · 2 OF 5/);
  act(() => [...roots].forEach((r) => r.unmount())); roots.clear();
  host = await mount(M.Hub, { signedIn: false, signinHref: '/signin?next=x', sportsvyn: { entrants: 3, used: 0, cap: 5 }, leagues: [] });
  assert.equal(host.querySelector('[data-join-sv="signin"]').getAttribute('href'), '/signin?next=x');
});

const BR = [
  { id: 7, name: 'Chalk', made: 11, total: 11, champ: 'Georgia', inSportsvyn: false, leagueIds: [] },
  { id: 9, name: 'Chaos', made: 4, total: 11, champ: null, inSportsvyn: true, leagueIds: [4] },
];
const TARGET = { kind: 'league', id: 4, name: 'Keeper league', rulesLine: 'Upset bonus · 2 brackets each', cap: 2, used: 1 };

const COUNTS = 'Counts on the Sportsvyn board too · earns coins';
const FULL_5 = 'Your Sportsvyn contest is full (5 brackets), so this one counts in the league only.';

test('JOIN3 (14 Dec): "YOU\'RE IN", the league\'s rules, a bracket of yours or a new one; NO yes/no - one line says it counts on the Sportsvyn board too', async () => {
  const rec = recorder();
  const host = await mount(M.Enter, { target: { ...TARGET, sv: { cap: 5, used: 1 } }, brackets: BR, actions: { enter: rec.r('enter', { ok: true, entryId: 7 }) } });
  assert.match(host.textContent, /✓ YOU’RE IN/);
  assert.match(host.textContent, /KEEPER LEAGUENCAA Bracket Challenge · Upset bonus · 2 brackets each/);
  assert.match(host.querySelector('[data-use="7"]').textContent, /Use one I have: Chalk11 of 11 · champ Georgia/);
  assert.equal(host.querySelector('[data-use="9"]'), null, 'a bracket already in this league is not offered');
  // the yes/no step is gone, before and after a bracket is picked
  await click(host.querySelector('[data-use="7"] input'));
  for (const sel of ['[data-also-sportsvyn]', '[data-also]', '.jf-yn', '.jf-also']) assert.equal(host.querySelector(sel), null, sel);
  assert.doesNotMatch(host.textContent, /Also enter|Yes, add it|No thanks|unless you tap Yes/);
  assert.equal(host.querySelector('[data-counts-line]').textContent, COUNTS);
  assert.equal(host.querySelector('[data-sv-full]'), null);
  await click(host.querySelector('[data-continue]'));
  assert.deepEqual(rec.calls, [['enter', { leagueId: 4, entryId: 7, name: null }]], 'no answer to give: the server puts it in the Sportsvyn contest too');
  assert.deepEqual(nav.pushes, ['/bracket/cfp?b=7']);
});

test('JOIN3: the Sportsvyn contest full for a bracket that is not in it: the league-only line replaces the counts line', async () => {
  const host = await mount(M.Enter, { target: { ...TARGET, sv: { cap: 5, used: 5 } }, brackets: BR });
  await click(host.querySelector('[data-use="7"] input'));
  assert.equal(host.querySelector('[data-sv-full]').textContent, FULL_5);
  assert.equal(host.querySelector('[data-counts-line]'), null);
  assert.ok(host.querySelector('[data-continue]'), 'it can still join the league');
});

test('JOIN3: a new bracket needs a good name; a server refusal is printed', async () => {
  const rec = recorder();
  const host = await mount(M.Enter, { target: TARGET, brackets: BR, actions: { enter: rec.r('enter', () => ({ ok: false, line: 'This league takes up to 2 brackets each.' })) } });
  await click(host.querySelector('[data-use="new"] input'));
  await click(host.querySelector('[data-continue]'));
  assert.equal(rec.calls.length, 0, 'an empty name is stopped on the screen');
  assert.match(host.querySelector('[data-enter-error]').textContent, /Give your bracket a name/);
  const input = host.querySelector('[data-new-name]');
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'Upsets'); input.dispatchEvent(new window.Event('input', { bubbles: true })); });
  await click(host.querySelector('[data-continue]'));
  assert.deepEqual(rec.calls, [['enter', { leagueId: 4, entryId: null, name: 'Upsets' }]]);
  assert.match(host.querySelector('[data-enter-error]').textContent, /up to 2 brackets each/);
  assert.deepEqual(nav.pushes, []);
});

test('JOIN3: the Sportsvyn step has no counts line and no question', async () => {
  const host = await mount(M.Enter, { target: { kind: 'sportsvyn', id: null, name: 'The Sportsvyn contest', cap: 5, used: 1 }, joined: false, brackets: BR });
  assert.equal(host.querySelector('[data-use="9"]'), null, 'already in the Sportsvyn contest');
  await click(host.querySelector('[data-use="7"] input'));
  assert.equal(host.querySelector('[data-also-sportsvyn]'), null);
  assert.equal(host.querySelector('[data-counts-line]'), null);
  assert.doesNotMatch(host.textContent, /YOU’RE IN/);
});

test('JOIN2: after a save in the Sportsvyn contest, "use it in a league too?" - nothing checked, a full league disabled; Skip stays skipped', async () => {
  const rec = recorder();
  const leagues = [{ ...LEAGUES[0], used: 1 }, { ...LEAGUES[1], used: 1 }];   // Silva Family: 1 of 1 - full
  const host = await mount(M.Contests, { entryId: 9, name: 'Chaos', inSportsvyn: true, leagueIds: [], sportsvyn: { used: 1, cap: 5 }, leagues, actions: { change: rec.r('change') } });
  assert.match(host.querySelector('[data-contests-line]').textContent, /^In 1 contest · Manage ›$/);
  await act(async () => { window.dispatchEvent(new window.CustomEvent('bk:saved', { detail: { entryId: 9 } })); });
  const sheet = host.querySelector('[data-contests-sheet="saved"]');
  assert.match(sheet.textContent, /✓ SAVED IN THE SPORTSVYN CONTESTUSE “CHAOS” IN A LEAGUE TOO\?/);
  assert.match(sheet.querySelector('[data-contest-box="4"]').textContent, /Keeper league1 of 2 used/);
  assert.equal(sheet.querySelector('[data-contest-box="6"] input').disabled, true, 'a league at its cap');
  assert.ok([...sheet.querySelectorAll('input')].every((i) => !i.checked), 'nothing preselected');
  assert.equal(sheet.querySelector('[data-contests-apply]').disabled, true);
  await click(sheet.querySelector('[data-contest-box="4"] input'));
  assert.match(sheet.querySelector('[data-contests-apply]').textContent, /ADD TO 1 LEAGUE$/);
  await click(sheet.querySelector('[data-contests-apply]'));
  assert.deepEqual(rec.calls, [['change', 9, [4], []]]);
  // skip: it does not ask again for this bracket
  await act(async () => { window.dispatchEvent(new window.CustomEvent('bk:saved', { detail: { entryId: 9 } })); });
  await click(host.querySelector('[data-contests-skip]'));
  await act(async () => { window.dispatchEvent(new window.CustomEvent('bk:saved', { detail: { entryId: 9 } })); });
  assert.equal(host.querySelector('[data-contests-sheet]'), null);
});

test('JOIN2: not asked for a bracket outside the Sportsvyn contest; the line says "Not in a contest yet · Manage ›" and edits both ways', async () => {
  const rec = recorder();
  const host = await mount(M.Contests, { entryId: 7, name: 'Chalk', inSportsvyn: false, leagueIds: [], sportsvyn: { used: 5, cap: 5 }, leagues: LEAGUES, actions: { change: rec.r('change') } });
  await act(async () => { window.dispatchEvent(new window.CustomEvent('bk:saved', { detail: { entryId: 7 } })); });
  assert.equal(host.querySelector('[data-contests-sheet]'), null);
  assert.match(host.querySelector('[data-contests-line]').textContent, /^Not in a contest yet · Manage ›$/);
  await click(host.querySelector('[data-contests-open]'));
  const sheet = host.querySelector('[data-contests-sheet="edit"]');
  assert.equal(sheet.querySelector('[data-contest-box="sv"] input').disabled, true, 'the Sportsvyn contest is full (5 of 5)');
  await click(sheet.querySelector('[data-contest-box="6"] input'));
  await click(sheet.querySelector('[data-contests-apply]'));
  assert.deepEqual(rec.calls, [['change', 7, [6], []]]);
});

test('WIRING: the pick page shows the game page to a reader with no bracket; the join page gates first and 404s a league that is not yours', () => {
  const pick = readFileSync(new URL('../../app/bracket/cfp/page.js', import.meta.url), 'utf8');
  assert.match(pick, /const hub = data\?\.multi === true && !askedB && \(g\.uid == null \|\| data\.brackets\.length === 0\);/);
  assert.match(pick, /<BracketContests key=\{cur\.id\}/);
  const join = readFileSync(new URL('../../app/bracket/cfp/join/page.js', import.meta.url), 'utf8');
  const body = join.slice(join.indexOf('export default'));
  assert.ok(body.indexOf('await bracketGate(') < body.indexOf('readContest('), 'gate first');
  assert.match(join, /if \(!lg\) notFound\(\);/);
  const picker = readFileSync(new URL('./BracketPicker.js', import.meta.url), 'utf8');
  assert.match(picker, /new window\.CustomEvent\('bk:saved'/);
});

test('NAMES ON BOARDS (PROD, 9 Dec): a house bracket never prints a name; the default "My bracket" is never printed; a chosen name is', async () => {
  const { shownBracketName, DEFAULT_NAME } = await import('../../lib/bracketGame/names.js');
  assert.equal(DEFAULT_NAME, 'My bracket');
  assert.equal(shownBracketName('My bracket'), null);
  assert.equal(shownBracketName('My bracket', true), null);
  assert.equal(shownBracketName('The Chalk', true), null, 'the house: never, whatever it is called');
  assert.equal(shownBracketName('Chaos'), 'Chaos');
  assert.equal(shownBracketName(null), null);
  const { boardRowsOf } = await import('../../app/bracket/cfp/load.js');
  const rows = boardRowsOf({ rules: null, rows: [
    { handle: 'sportsvyn_og', bracketName: 'My bracket', isHouse: false, primary: true },
    { handle: 'The_Chalk', bracketName: 'My bracket', isHouse: true, primary: true },
    { handle: 'The_Fade', bracketName: 'The Fade', isHouse: true, primary: true },
    { handle: 'dana', bracketName: 'Chaos', isHouse: false, primary: false },
  ] });
  assert.deepEqual(rows.map((r) => r.bracketName), [null, null, null, 'Chaos']);
  const html = (await import('react-dom/server')).renderToStaticMarkup(React.createElement((await import('./BracketBoard.js')).default, { rows, boards: [] }));
  assert.doesNotMatch(html, /My bracket/);
  assert.doesNotMatch(html, /The Fade/);
  assert.match(html, /dana<span class="bk-bn"> · Chaos/);
  assert.match(html, /A board ranks only the brackets entered in its contest/, 'the caption is the join-first rule');
  assert.doesNotMatch(html, /Every bracket is on the Sportsvyn board/);
  const load = readFileSync(new URL('../../app/bracket/cfp/load.js', import.meta.url), 'utf8');
  assert.match(load, /bracketName: shownBracketName\(v\.bracketName, house\)/, 'the tree header prints the same');
});

test('SERVER-SAFE (dev shot, 9 Dec: /bracket/cfp 500\'d): no server page calls a named export of a client screen', () => {
  for (const f of ['../../app/bracket/cfp/page.js', '../../app/bracket/cfp/join/page.js', '../../app/bracket/cfp/board/page.js', '../../app/bracket/cfp/load.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /import \w+, \{[^}]*\} from '@\/components\/bracketGame\/(ContestsHub|EnterContest|BracketContests)'/, f);
    assert.doesNotMatch(src, /import \{[^}]*\} from '@\/components\/bracketGame\/(ContestsHub|EnterContest|BracketContests)'/, f);
  }
  for (const f of ['./ContestsHub.js', './EnterContest.js', './BracketContests.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(src.startsWith("'use client'"), f);
    assert.doesNotMatch(src, /^export (const|function) /m, `${f}: only its default export`);
  }
});

test('CONTESTS LINE: "In N contests · Manage ›", singular for one, "Not in a contest yet" for none; it opens the sheet listing the contests', async () => {
  const two = await mount(M.Contests, { entryId: 3, name: 'Chaos', inSportsvyn: true, leagueIds: [4], sportsvyn: { used: 1, cap: 5 }, leagues: LEAGUES });
  assert.equal(two.querySelector('[data-contests-line]').textContent, 'In 2 contests · Manage ›');
  assert.equal(two.querySelector('[data-playing-in]'), null, 'the old "Playing in:" block is gone');
  await click(two.querySelector('[data-contests-open]'));
  const sheet = two.querySelector('[data-contests-sheet="edit"]');
  assert.match(sheet.textContent, /Sportsvyn contest/); assert.match(sheet.textContent, /Keeper league/);
  for (const r of roots) act(() => r.unmount()); roots.clear();
  const one = await mount(M.Contests, { entryId: 3, name: 'Chaos', inSportsvyn: true, leagueIds: [], sportsvyn: { used: 1, cap: 5 }, leagues: LEAGUES });
  assert.equal(one.querySelector('[data-contests-line]').textContent, 'In 1 contest · Manage ›');
  for (const r of roots) act(() => r.unmount()); roots.clear();
  const none = await mount(M.Contests, { entryId: 3, name: 'Chaos', inSportsvyn: false, leagueIds: [], sportsvyn: { used: 1, cap: 5 }, leagues: LEAGUES });
  assert.equal(none.querySelector('[data-contests-line]').textContent, 'Not in a contest yet · Manage ›');
});
