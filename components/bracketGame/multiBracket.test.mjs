// components/bracketGame/multiBracket.test.mjs - the many-brackets screens MOUNTED: the switcher (menu, new-bracket
// sheet with its validation message, rename, delete, make primary, the 5-cap), the league entry chooser (cap),
// the league's bracket settings (presets, custom points, frozen, not-yet) and the board's rules header and
// "handle · name" rows. The server's rules are lib/bracketGame/multiBracket.test.mjs; this holds the screens to them.

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { install } from '../../lib/testing/nextResolve.mjs';
import { stubPath } from '../../lib/testing/stubDir.mjs';
install();

const F = (n) => stubPath(`__mbk_${n}.mjs`);
const MAP = { 'next/link': 'link', 'next/navigation': 'nav' };
registerHooks({ resolve(spec, ctx, next) {
  if (MAP[spec]) return { url: pathToFileURL(F(MAP[spec])).href, shortCircuit: true };
  if (spec.endsWith('app/actions/runLeague')) return { url: pathToFileURL(F('leagueAction')).href, shortCircuit: true };
  if (spec.endsWith('app/actions/bracket.js')) return { url: pathToFileURL(F('action')).href, shortCircuit: true };
  return next(spec, ctx);
} });

let React, act, createRoot, M = {}, nav;
const roots = new Set();
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  writeFileSync(F('nav'), "export const pushes = []; export let refreshes = 0; export function useRouter(){return {push(h){pushes.push(h);},refresh(){refreshes++;}};}\n");
  writeFileSync(F('leagueAction'), 'export async function createRunLeagueAction(){return {ok:true};}\nexport async function joinRunLeagueAction(){return {ok:true};}\n');
  writeFileSync(F('action'), 'export async function saveBracket(){return {ok:true};}\n');
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://sportsvyn.test/bracket/cfp' });
  global.window = dom.window; global.document = dom.window.document; global.self = dom.window;
  Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
  global.HTMLElement = dom.window.HTMLElement; global.IS_REACT_ACT_ENVIRONMENT = true;
  React = await import('react'); ({ act } = React);
  ({ createRoot } = await import('react-dom/client'));
  M.Switcher = (await import('./BracketSwitcher.js')).default;
  M.Chooser = (await import('./LeagueEntryChooser.js')).default;
  M.Settings = (await import('./LeagueBracketSettings.js')).default;
  M.Board = (await import('./BracketBoard.js')).default;
  nav = await import(pathToFileURL(F('nav')).href);
});
afterEach(() => { for (const r of roots) { try { act(() => r.unmount()); } catch { /* gone */ } } roots.clear(); document.getElementById('root').innerHTML = ''; nav.pushes.length = 0; });
after(() => { for (const n of ['link', 'nav', 'action', 'leagueAction']) { try { unlinkSync(F(n)); } catch { /* gone */ } } });

async function mount(C, props) {
  const host = document.getElementById('root');
  const root = createRoot(host); roots.add(root);
  await act(async () => root.render(React.createElement(C, props)));
  return host;
}
const click = async (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
const type = async (el, value) => act(async () => {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  set.call(el, value); el.dispatchEvent(new window.Event('input', { bubbles: true }));
});
const submit = async (form) => act(async () => { form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); });

const BR = [{ id: 7, name: 'Chaos', primary: true, made: 11, total: 11 }, { id: 9, name: 'Chalk', primary: false, made: 4, total: 11 }];
const recorder = () => { const calls = []; const r = (name, reply = { ok: true }) => async (...a) => { calls.push([name, ...a]); return typeof reply === 'function' ? reply(...a) : reply; }; return { calls, r }; };

test('SWITCHER: the current bracket and its star, a menu of every bracket with ?b links, and + New bracket', async () => {
  const host = await mount(M.Switcher, { brackets: BR, currentId: 7, view: 'picks' });
  const btn = host.querySelector('[data-switcher-button]');
  assert.match(btn.textContent, /Chaos/); assert.match(btn.textContent, /★/); assert.match(btn.textContent, /▾/);
  assert.equal(host.querySelector('[data-switcher-menu]'), null, 'closed until tapped');
  await click(btn);
  const links = [...host.querySelectorAll('[data-switcher-menu] a')].map((a) => [a.getAttribute('href'), a.textContent]);
  assert.deepEqual(links.map((l) => l[0]), ['/bracket/cfp?b=7&view=picks', '/bracket/cfp?b=9&view=picks'], '?b rides with the view');
  assert.match(links[1][1], /Chalk/); assert.match(links[1][1], /4 of 11/);
  assert.ok([...host.querySelectorAll('[data-switcher-menu] button')].some((b) => /\+ New bracket/.test(b.textContent)));
  assert.match(host.querySelector('[data-new-bracket]').textContent, /\+ New bracket/);
});

test('SWITCHER: a primary offers no "make primary"; a non-primary does and sends it', async () => {
  const rec = recorder();
  const actions = { makePrimary: rec.r('primary') };
  let host = await mount(M.Switcher, { brackets: BR, currentId: 7, actions });
  assert.equal(host.querySelector('[data-switcher-manage]'), null, 'closed menu: no rename/delete row on the page');
  await click(host.querySelector('[data-switcher-button]'));
  assert.equal(host.querySelector('[data-act="primary"]'), null);
  assert.ok(host.querySelector('[data-switcher-menu] [data-act="rename"]')); assert.ok(host.querySelector('[data-switcher-menu] [data-act="delete"]'));
  assert.match(host.querySelector('[data-act="rename"]').textContent, /^Rename Chaos$/);
  assert.match(host.querySelector('[data-act="delete"]').textContent, /^Delete Chaos$/);
  assert.equal(host.querySelector('[data-switcher-menu] li:last-child [data-act="delete"]') != null, true, 'at the bottom of the list');
  for (const r of roots) act(() => r.unmount()); roots.clear();
  host = await mount(M.Switcher, { brackets: BR, currentId: 9, actions });
  await click(host.querySelector('[data-switcher-button]'));
  await click(host.querySelector('[data-switcher-menu] [data-act="primary"]'));
  assert.deepEqual(rec.calls, [['primary', 9]]);
  assert.ok(nav.refreshes >= 1);
});

test('NEW BRACKET: the name sheet shows a validation message and sends nothing until the name is good', async () => {
  const rec = recorder();
  const actions = { create: rec.r('create', { ok: true, id: 12 }) };
  const host = await mount(M.Switcher, { brackets: BR, currentId: 7, actions });
  await click(host.querySelector('[data-new-bracket]'));
  const form = host.querySelector('[data-name-sheet="new"]');
  assert.ok(form, 'the sheet opens inline');
  const input = host.querySelector('[data-name-input]');
  await submit(form);
  assert.match(host.querySelector('[data-name-error]').textContent, /Give your bracket a name/);
  await type(input, 'x'.repeat(31));
  assert.equal(host.querySelector('[data-name-error]'), null, 'typing clears the message');
  assert.match(host.querySelector('.bk-sw-count').textContent, /31 \/ 30/);
  await submit(form);
  assert.match(host.querySelector('[data-name-error]').textContent, /up to 30 characters/);
  await type(input, 'f u c k');
  await submit(form);
  assert.match(host.querySelector('[data-name-error]').textContent, /not allowed/);
  assert.equal(rec.calls.length, 0, 'nothing reached the server');
  await type(input, '  Upset   City ');
  await submit(form);
  assert.deepEqual(rec.calls, [['create', '  Upset   City ']], 'the server gets the raw text and decides (and re-trims)');
  assert.deepEqual(nav.pushes, ['/bracket/cfp?b=12'], 'lands on the new bracket');
});

test('NEW BRACKET: the server\'s refusal is shown in the sheet (a duplicate name)', async () => {
  const actions = { create: async () => ({ ok: false, line: 'You already have a bracket with that name.' }) };
  const host = await mount(M.Switcher, { brackets: BR, currentId: 7, actions });
  await click(host.querySelector('[data-new-bracket]'));
  await type(host.querySelector('[data-name-input]'), 'Chalk');
  await submit(host.querySelector('[data-name-sheet]'));
  assert.match(host.querySelector('[data-name-error]').textContent, /already have a bracket with that name/);
  assert.deepEqual(nav.pushes, []);
});

test('THE 5-CAP: at five the + New bracket is disabled and says 5 of 5; the menu has no add row', async () => {
  const five = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `B${i + 1}`, primary: i === 0, made: 0, total: 11 }));
  const host = await mount(M.Switcher, { brackets: five, currentId: 1 });
  const nb = host.querySelector('[data-new-bracket]');
  assert.equal(nb.disabled, true);
  assert.match(nb.textContent, /5 of 5/);
  await click(host.querySelector('[data-switcher-button]'));
  assert.equal(host.querySelector('[data-switcher-menu] .bk-sw-add'), null);
});

test('RENAME and DELETE: rename sends the id and name; delete asks first, says what happens to the primary, then goes to the primary', async () => {
  const rec = recorder();
  const actions = { rename: rec.r('rename'), remove: rec.r('remove') };
  const host = await mount(M.Switcher, { brackets: BR, currentId: 7, actions });
  await click(host.querySelector('[data-switcher-button]'));
  await click(host.querySelector('[data-act="rename"]'));
  assert.equal(host.querySelector('[data-name-input]').value, 'Chaos');
  await type(host.querySelector('[data-name-input]'), 'Chaos 2');
  await submit(host.querySelector('[data-name-sheet="rename"]'));
  assert.deepEqual(rec.calls, [['rename', 7, 'Chaos 2']]);
  await click(host.querySelector('[data-switcher-button]'));
  await click(host.querySelector('[data-act="delete"]'));
  const sheet = host.querySelector('[data-delete-sheet]');
  assert.match(sheet.textContent, /Delete Chaos\?/);
  assert.match(sheet.textContent, /oldest other bracket becomes the primary/);
  assert.equal(rec.calls.length, 1, 'nothing deleted until confirmed');
  await click(host.querySelector('[data-delete-confirm]'));
  assert.deepEqual(rec.calls[1], ['remove', 7]);
  assert.deepEqual(nav.pushes, ['/bracket/cfp']);
});

test('LOCKED: no edit controls at all', async () => {
  const host = await mount(M.Switcher, { brackets: BR, currentId: 7, canEdit: false });
  await click(host.querySelector('[data-switcher-button]'));
  assert.equal(host.querySelector('[data-new-bracket]'), null);
  assert.equal(host.querySelector('[data-act="rename"]'), null);
  assert.equal(host.querySelector('[data-act="delete"]'), null);
});

test('LEAGUE ENTRY CHOOSER: checkbox chips up to the cap; the rest disable; it sends the chosen ids', async () => {
  const rec = recorder();
  const three = [...BR, { id: 11, name: 'Third', primary: false }];
  const host = await mount(M.Chooser, { leagueId: 5, leagueName: 'Dorm', cap: 2, brackets: three, chosenIds: [7], actions: { saveEntries: rec.r('entries') } });
  const chip = (id) => host.querySelector(`[data-entry="${id}"]`);
  assert.equal(chip(7).getAttribute('aria-checked'), 'true');
  assert.equal(chip(9).disabled, false);
  await click(chip(9));
  assert.equal(chip(11).disabled, true, 'the cap is two');
  assert.match(host.textContent, /up to 2 brackets/);
  await click(host.querySelector('[data-chooser-save]'));
  assert.deepEqual(rec.calls, [['entries', 5, [7, 9]]]);
  assert.ok(host.querySelector('[data-chooser-saved]'));
  await click(chip(9));
  assert.equal(chip(11).disabled, false, 'freed again');
});

test('LEAGUE ENTRY CHOOSER: nothing chosen reads "play none here" (join-first: no fallback to the primary); a refusal is shown', async () => {
  const host = await mount(M.Chooser, { leagueId: 5, cap: 2, brackets: BR, chosenIds: [], actions: { saveEntries: async () => ({ ok: false, line: 'The bracket is locked.' }) } });
  assert.match(host.querySelector('[data-chooser-save]').textContent, /PLAY NONE HERE/);
  await click(host.querySelector('[data-chooser-save]'));
  assert.match(host.querySelector('[data-chooser-error]').textContent, /locked/);
});

const ROUNDS = [{ key: 'first_round', short: 'First round', points: 10 }, { key: 'quarterfinal', short: 'Quarters', points: 20 }, { key: 'semifinal', short: 'Semis', points: 40 }, { key: 'final', short: 'Title', points: 80 }];
const RULES = { maxEntries: 1, preset: 'standard', roundPoints: null, tiebreak: 'title' };

test('LEAGUE SETTINGS: entries 1-5, five scoring presets, three tiebreaks; Standard is the default and saves as such', async () => {
  const rec = recorder();
  const host = await mount(M.Settings, { leagueId: 5, rules: RULES, rounds: ROUNDS, actions: { saveRules: rec.r('rules') } });
  assert.match(host.querySelector('[data-rules-now]').textContent, /Standard · 1 bracket each/);
  assert.equal(host.querySelectorAll('[data-entries]').length, 5);
  assert.deepEqual([...host.querySelectorAll('input[name="preset"]')].map((i) => i.value), ['standard', 'upset', 'seedxround', 'flat', 'custom']);
  assert.deepEqual([...host.querySelectorAll('input[name="tiebreak"]')].map((i) => i.value), ['title', 'total', 'none']);
  assert.equal(host.querySelector('[data-custom-points]'), null);
  await click(host.querySelector('[data-entries="3"]'));
  await click(host.querySelector('input[name="preset"][value="upset"]'));
  await click(host.querySelector('input[name="tiebreak"][value="none"]'));
  await submit(host.querySelector('form'));
  assert.deepEqual(rec.calls, [['rules', 5, { maxEntries: 3, preset: 'upset', roundPoints: null, tiebreak: 'none' }]]);
});

test('LEAGUE SETTINGS: Custom shows points per round, validated whole numbers 0-1000 before anything is sent', async () => {
  const rec = recorder();
  const host = await mount(M.Settings, { leagueId: 5, rules: RULES, rounds: ROUNDS, actions: { saveRules: rec.r('rules') } });
  await click(host.querySelector('input[name="preset"][value="custom"]'));
  const inputs = [...host.querySelectorAll('[data-custom-points] input')];
  assert.equal(inputs.length, 4);
  assert.deepEqual(inputs.map((i) => i.value), ['10', '20', '40', '80'], 'seeded with the standard points');
  await type(inputs[3], '');
  await submit(host.querySelector('form'));
  assert.match(host.querySelector('[data-rules-error]').textContent, /whole numbers, 0 to 1000/);
  assert.equal(rec.calls.length, 0);
  for (const [i, v] of ['5', '10', '20', '40'].entries()) await type(inputs[i], v);
  await submit(host.querySelector('form'));
  assert.deepEqual(rec.calls, [['rules', 5, { maxEntries: 1, preset: 'custom', roundPoints: [5, 10, 20, 40], tiebreak: 'title' }]]);
});

test('LEAGUE SETTINGS: frozen at the lock (read-only, no save), and "opens shortly" before migration 160', async () => {
  let host = await mount(M.Settings, { leagueId: 5, rules: { ...RULES, preset: 'upset', maxEntries: 2 }, rounds: ROUNDS, locked: true, lockLabel: 'Fri Dec 18 · 5:00 PM PT' });
  assert.match(host.querySelector('[data-rules-now]').textContent, /Frozen at the lock \(Fri Dec 18 · 5:00 PM PT\): Upset bonus · 2 brackets each/);
  assert.equal(host.querySelector('[data-rules-save]'), null);
  assert.ok([...host.querySelectorAll('fieldset')].every((f) => f.disabled));
  for (const r of roots) act(() => r.unmount()); roots.clear();
  host = await mount(M.Settings, { leagueId: 5, rules: RULES, rounds: ROUNDS, ready: false });
  assert.match(host.textContent, /open shortly/);
  assert.equal(host.querySelector('form'), null);
});

const ROW = (o) => ({ handle: 'alice', rank: 1, points: 22, maxLeft: 22, isYou: false, house: false, champ: null, guess: null, href: null, primary: true, ...o });

test('BOARD: every bracket is a row "handle · name"; the league header shows the rules; the chooser slot renders', async () => {
  const host = await mount(M.Board, {
    rows: [ROW({ entryId: 1, bracketName: 'Chaos' }), ROW({ entryId: 2, bracketName: 'Chalk', rank: 2, primary: false }), ROW({ handle: 'me', entryId: 3, bracketName: 'My bracket', isYou: true, rank: 3 })],
    boards: [], picked: { id: 5, name: 'Dorm' }, viewerId: 1, total: 3, locked: true, maxPoints: 22,
    rules: { label: 'Upset bonus · 2 brackets each', tiebreak: 'Title game score' }, chooser: React.createElement('div', { 'data-slot': 'chooser' }, 'chooser'),
  });
  assert.match(host.querySelector('[data-rules]').textContent, /Upset bonus · 2 brackets each/);
  assert.match(host.querySelector('[data-rules]').textContent, /Tiebreak: Title game score/);
  assert.ok(host.querySelector('[data-slot="chooser"]'));
  const who = [...host.querySelectorAll('.bk-rk .who em')].map((e) => e.textContent);
  assert.deepEqual(who, ['alice · Chaos', 'alice · Chalk', 'me (you) · My bracket']); // 15 Dec: handle + (you)
  assert.deepEqual([...host.querySelectorAll('.bk-rk[data-primary]')].map((e) => e.getAttribute('data-primary')), ['1', '0', '1']);
});

test('BOARD: with no league rules (the Sportsvyn board) there is no rules header', async () => {
  const host = await mount(M.Board, { rows: [ROW({})], boards: [], picked: null, viewerId: null, total: 1, locked: false, maxPoints: 280 });
  assert.equal(host.querySelector('[data-rules]'), null);
});

test('SWITCHER: the placeholder (no bracket filed yet, id null) has no rename / delete / make primary', async () => {
  const host = await mount(M.Switcher, { brackets: [{ id: null, name: 'My bracket', primary: true, made: 0, total: 11 }], currentId: null, canEdit: true });
  assert.ok(host.querySelector('[data-switcher-button]'));
  await click(host.querySelector('[data-switcher-button]'));
  for (const a of ['rename', 'delete', 'primary']) assert.equal(host.querySelector(`[data-act="${a}"]`), null, a);
});

test('BOARD: the tie note follows the league tiebreak, and the title guess goes with "none"', async () => {
  const mk = (tiebreakKey) => mount(M.Board, { rows: [ROW({ guess: '31-24' })], boards: [], picked: { id: 5, name: 'Dorm' }, viewerId: 1, total: 1, locked: true, maxPoints: 22, rules: { label: 'Flat', tiebreak: 'x', tiebreakKey } });
  let host = await mk('none');
  assert.match(host.textContent, /no tiebreak: players tied on points share a rank/);
  assert.doesNotMatch(host.textContent, /closest margin|title-score guess/);
  for (const r of roots) act(() => r.unmount()); roots.clear();
  host = await mk('total');
  assert.match(host.textContent, /closest title-game total/);
  assert.doesNotMatch(host.textContent, /closest margin/);
  for (const r of roots) act(() => r.unmount()); roots.clear();
  host = await mount(M.Board, { rows: [ROW({})], boards: [], picked: null, viewerId: null, total: 1, locked: true, maxPoints: 280 });
  assert.match(host.textContent, /closest total, then the closest margin/, 'the Sportsvyn board keeps the title rule');
});

test('BOARD: "N playing" counts players, with the bracket count beside it when they differ', async () => {
  let host = await mount(M.Board, { rows: [ROW({})], boards: [], picked: null, viewerId: null, total: 7, players: 4, locked: false, maxPoints: 280 });
  assert.equal(host.querySelector('[data-count]').textContent, '4 playing · 7 brackets');
  for (const r of roots) act(() => r.unmount()); roots.clear();
  host = await mount(M.Board, { rows: [ROW({})], boards: [], picked: null, viewerId: null, total: 3, players: 3, locked: false, maxPoints: 280 });
  assert.equal(host.querySelector('[data-count]').textContent, '3 playing');
});

test('LEAGUE SETTINGS: an admin who can see but not enter (flag off) gets a read-only form', async () => {
  const host = await mount(M.Settings, { leagueId: 5, rules: RULES, rounds: ROUNDS, canEdit: false });
  assert.ok([...host.querySelectorAll('fieldset')].every((f) => f.disabled));
  assert.equal(host.querySelector('[data-rules-save]'), null);
  assert.ok(host.querySelector('[data-rules-closed]'));
});

test('STRICT ?b= / ?league= (Derik, 8 Dec): the pick page and the tree page 404 instead of falling back', async () => {
  const { readFileSync: rf } = await import('node:fs');
  const pick = rf(new URL('../../app/bracket/cfp/page.js', import.meta.url), 'utf8');
  assert.match(pick, /if \(askedB && \(wanted == null \|\| g\.uid == null \|\| !contest\)\) notFound\(\);/, 'junk or signed-out ?b: 404');
  assert.match(pick, /if \(askedB && data\?\.current\?\.id !== wanted\) notFound\(\);/, 'a ?b that is not one of yours: 404');
  const tree = rf(new URL('../../app/bracket/cfp/[handle]/page.js', import.meta.url), 'utf8');
  assert.match(tree, /if \(\(askedB && wanted == null\) \|\| \(askedLeague && leagueQ == null\)\) notFound\(\);/);
  assert.match(tree, /if \(t\.kind === 'missing' && \(askedB \|\| askedLeague \|\| !me\)\) notFound\(\);/, 'a bracket the reader may not open: 404, even under /me');
});
