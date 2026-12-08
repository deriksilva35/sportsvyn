// components/bracketGame/bracketPicker.test.mjs - the pick screen MOUNTED (real engine, the real 12-team
// shape), plus the flags: pages fail closed, and the Play card is listed only by BRACKET_CFP_LOBBY.
//
// THE ENGINE IS NOT RE-TESTED HERE (lib/bracketGame/engine.test.mjs owns the flow-forward rule); this
// holds the SCREEN to it: the count, the chips, the warning that names what a change cleared, the
// tiebreak line, and what is sent to the server.

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';
import { install } from '../../lib/testing/nextResolve.mjs';
import { stubPath } from '../../lib/testing/stubDir.mjs';
install();

const F = (n) => stubPath(`__bkp_${n}.mjs`);
const MAP = { 'next/link': 'link', 'next/navigation': 'nav' };
registerHooks({ resolve(spec, ctx, next) {
  if (MAP[spec]) return { url: pathToFileURL(F(MAP[spec])).href, shortCircuit: true };
  if (spec.endsWith('app/actions/bracket.js')) return { url: pathToFileURL(F('action')).href, shortCircuit: true };
  return next(spec, ctx);
} });

let React, act, createRoot, Picker, cfpShape, nav, action;
const roots = new Set();
before(async () => {
  writeFileSync(F('link'), "import React from 'react'; export default function Link({href,children,...r}){return React.createElement('a',{...r,href:String(href)},children);}\n");
  writeFileSync(F('nav'), "export let refreshes = 0; export function useRouter(){return {push(){},refresh(){refreshes++;}};}\n");
  writeFileSync(F('action'), 'export const calls = []; export let reply = { ok: true };\nexport function setReply(r){reply=r;}\nexport async function saveBracket(input){calls.push(input);return reply;}\n');
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://sportsvyn.test/bracket/cfp' });
  global.window = dom.window; global.document = dom.window.document; global.self = dom.window;
  Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
  global.HTMLElement = dom.window.HTMLElement; global.IS_REACT_ACT_ENVIRONMENT = true;
  React = await import('react'); ({ act } = React);
  ({ createRoot } = await import('react-dom/client'));
  Picker = (await import('./BracketPicker.js')).default;
  ({ cfpShape } = await import("../../lib/bracketGame/shape.js")); SHAPE = cfpShape();
  nav = await import(pathToFileURL(F('nav')).href);
  action = await import(pathToFileURL(F('action')).href);
});
afterEach(() => { for (const r of roots) { try { act(() => r.unmount()); } catch { /* gone */ } } roots.clear(); document.getElementById('root').innerHTML = ''; });
after(() => { for (const n of ['link', 'nav', 'action']) { try { unlinkSync(F(n)); } catch { /* gone */ } } });

let SHAPE;
const NAMES = ['', 'Georgia', 'Utah', 'Notre Dame', 'Wake Forest', 'Texas', 'Tennessee', 'Miami', 'BYU', 'Indiana', 'Texas Tech', 'Iowa', 'Boise State'];
const id = (seed) => 100 + seed;
const FIELD = NAMES.slice(1).map((_, i) => [i + 1, id(i + 1)]);
const TEAMS = Object.fromEntries(NAMES.slice(1).map((n, i) => [id(i + 1), { name: n, abbr: n.slice(0, 3).toUpperCase(), seed: i + 1 }]));
// The chalk bracket: every game won by the higher seed.
const CHALK = { 'R1-5v12': id(5), 'R1-6v11': id(6), 'R1-7v10': id(7), 'R1-8v9': id(8),
  'QF-1': id(1), 'QF-2': id(2), 'QF-3': id(3), 'QF-4': id(4), 'SF-14': id(1), 'SF-23': id(2), F: id(1) };

async function mount(props = {}) {
  const host = document.getElementById('root');
  const root = createRoot(host); roots.add(root);
  await act(async () => root.render(React.createElement(Picker, {
    shape: SHAPE, fieldPairs: FIELD, teams: TEAMS, games: {}, picks: {}, tb: null, canEdit: true, signinHref: '/signin?x', ...props })));
  return host;
}
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
const type = (el, v) => act(async () => {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  set.call(el, v); el.dispatchEvent(new window.Event('input', { bubbles: true }));
});
const team = (host, slot, seed) => host.querySelector(`[data-slot="${slot}"] [data-team="${id(seed)}"]`);
const chip = (host, key) => host.querySelector(`[data-round-chip="${key}"]`);

test('an empty bracket: 0 of 11, four round chips, the first round open, later rounds say they wait', async () => {
  const h = await mount();
  assert.match(h.querySelector('[data-progress]').textContent, /0 of 11/);
  assert.deepEqual([...h.querySelectorAll('[data-round-chip]')].map((c) => c.textContent), ['First round', 'Quarters', 'Semis', 'Title']);
  assert.equal(chip(h, 'first_round').getAttribute('aria-pressed'), 'true');
  assert.equal(h.querySelectorAll('.bk-game').length, 4);
  assert.match(h.querySelector('.bk-sec h2').textContent, /First Rounds?/);
  assert.match(h.textContent, /10 pts each/);
  await click(chip(h, 'quarterfinal'));
  assert.equal(h.querySelectorAll('.bk-game').length, 4);
  assert.equal(h.querySelectorAll('[data-tbd]').length, 4, 'each QF has a side that waits on a first-round pick');
  assert.match(h.querySelector('[data-save]').textContent, /SAVE · 0 OF 11/);
});

test('the nudge: "N of 11 - finish before Fri Dec 18 · 5:00 PM PT" while unfinished, gone when complete or read-only', async () => {
  const { contestLockLabel } = await import('../../lib/time/contestLock.js');
  const when = contestLockLabel('2026-12-19T01:00:00Z');
  assert.equal(when, 'Fri Dec 18 · 5:00 PM PT');
  const h = await mount({ picks: { 'R1-5v12': id(5) }, nudgeWhen: when });
  assert.equal(h.querySelector('[data-nudge]').textContent, '1 of 11 - finish before Fri Dec 18 · 5:00 PM PT');
  const full = await mount({ picks: CHALK, nudgeWhen: 'Fri 5 PM' });
  assert.ok(!full.querySelector('[data-nudge]'));
  const ro = await mount({ picks: {}, canEdit: false, nudgeWhen: 'Fri 5 PM' });
  assert.ok(!ro.querySelector('[data-nudge]'));
});

test('picking: YOUR PICK marks the team, the count moves, a finished round gets its check', async () => {
  const h = await mount();
  await click(team(h, 'R1-5v12', 5));
  assert.match(team(h, 'R1-5v12', 5).textContent, /YOUR PICK/);
  assert.equal(team(h, 'R1-5v12', 5).getAttribute('aria-pressed'), 'true');
  assert.match(h.querySelector('[data-progress]').textContent, /1 of 11/);
  assert.doesNotMatch(chip(h, 'first_round').textContent, /✓/);
  for (const [slot, seed] of [['R1-6v11', 6], ['R1-7v10', 7], ['R1-8v9', 8]]) await click(team(h, slot, seed));
  assert.match(chip(h, 'first_round').textContent, /First round ✓/);
  assert.match(h.querySelector('[data-save]').textContent, /SAVE · 4 OF 11/);
});

test('a change that clears later picks says so, naming each one', async () => {
  // BYU (8) is carried all the way to the title: R1-8v9, QF-1, SF-14 and F all name it.
  const h = await mount({ picks: { ...CHALK, 'QF-1': id(8), 'SF-14': id(8), F: id(8) } });
  assert.match(h.querySelector('[data-save]').textContent, /SAVE · 11 OF 11/);
  assert.ok(!h.querySelector('[data-clear-warning]'), 'no warning before a change');
  await click(team(h, 'R1-8v9', 9));
  const w = h.querySelector('[data-clear-warning]');
  assert.ok(w, 'the warning is on screen');
  assert.deepEqual([...w.querySelectorAll('[data-cleared]')].map((s) => s.getAttribute('data-cleared')), ['QF-1', 'SF-14', 'F']);
  assert.match(w.textContent, /cleared 3 later picks/);
  assert.match(w.textContent, /BYU in the Quarterfinal/, 'it names the team and the round');
  assert.match(w.textContent, /BYU in the National Championship/);
  assert.match(h.querySelector('[data-save]').textContent, /SAVE · 8 OF 11/);
  // A pick that clears nothing leaves no warning (BYU back in, the later rounds are empty).
  await click(team(h, 'R1-8v9', 8));
  assert.ok(!h.querySelector('[data-clear-warning]'), 'a pick that clears nothing leaves no warning');
});

test('the champion and the tiebreak: the footer, the server words, what is sent', async () => {
  const h = await mount({ picks: CHALK, tb: { champ: 31, opp: 24 } });
  const champ = h.querySelector('[data-champion]').cloneNode(true);
  champ.querySelectorAll('.bk-mk').forEach((m) => m.remove());   // the mark's fallback disc prints letters
  assert.match(champ.textContent, /YOUR CHAMPION\s*Georgia/);
  assert.match(h.textContent, /Ties go to the closest total \(31 \+ 24 = 55\)\. Still tied: closest winning margin\./);
  assert.equal(h.querySelector('[data-tb="champ"]').value, '31');
  assert.equal(h.querySelector('[data-tb="opp"]').value, '24');
  action.calls.length = 0;
  await click(h.querySelector('[data-save]'));
  assert.deepEqual(action.calls, [{ picks: CHALK, tiebreak: { champ: 31, opp: 24 } }]);
  assert.match(h.querySelector('[data-saved]').textContent, /counts in every contest you entered it in/);
  assert.ok(nav.refreshes >= 1, 'the page refreshes after a save');
  // Before the title is picked the footer says how to set the champion.
  const none = await mount({ picks: {} });
  assert.match(none.textContent, /Pick the title game to set it/);
});

test('a partial save sends what is picked, a bad tiebreak is stopped on the screen, a server refusal is printed', async () => {
  const h = await mount({ picks: { 'R1-5v12': id(5) } });
  action.calls.length = 0;
  await click(h.querySelector('[data-save]'));
  assert.deepEqual(action.calls, [{ picks: { 'R1-5v12': id(5) }, tiebreak: null }]);
  assert.match(h.querySelector('[data-saved]').textContent, /Saved · 1 of 11/);
  await type(h.querySelector('[data-tb="champ"]'), '20');
  await type(h.querySelector('[data-tb="opp"]'), '27');
  action.calls.length = 0;
  await click(h.querySelector('[data-save]'));
  assert.equal(action.calls.length, 0, 'champion not higher: never sent');
  assert.match(h.querySelector('[data-save-error]').textContent, /champion higher/);
  await type(h.querySelector('[data-tb="champ"]'), '31');
  await type(h.querySelector('[data-tb="opp"]'), '24');
  action.setReply({ ok: false, reason: 'locked', line: 'The bracket is locked. Picks closed at the first kickoff.' });
  await click(h.querySelector('[data-save]'));
  assert.match(h.querySelector('[data-save-error]').textContent, /locked/);
  action.setReply({ ok: true });
});

test('signed out: the bracket is read-only and the CTA signs in', async () => {
  const h = await mount({ picks: {}, canEdit: false });
  assert.ok([...h.querySelectorAll('.bk-team:not(.tbd)')].every((b) => b.disabled), 'no team can be picked');
  assert.ok(!h.querySelector('[data-save]'));
  assert.equal(h.querySelector('[data-signin]').getAttribute('href'), '/signin?x');
  action.calls.length = 0;
  await click(team(h, 'R1-5v12', 5));
  assert.equal(action.calls.length, 0);
  assert.match(h.querySelector('[data-progress]').textContent, /0 of 11/);
});

test('the games carry the bowl and time from the matches, else the round label', async () => {
  const h = await mount({ games: { 'R1-5v12': { bowl: 'Orange Bowl', when: 'Fri Dec 19 · 5:00 PM PT' } } });
  const hd = h.querySelectorAll('.bk-game-hd');
  assert.equal(hd[0].textContent, 'Orange BowlFri Dec 19 · 5:00 PM PT');
  assert.equal(hd[1].textContent, 'First Round');
});

// ---- the flags ------------------------------------------------------------

test('FLAGS FAIL CLOSED: only the exact word on opens the pages; off is the admin account alone', async () => {
  const { bracketAccess } = await import('../../lib/bracketGame/flag.js');
  for (const v of [undefined, '', 'off', 'true', '1', 'yes']) {
    assert.deepEqual(bracketAccess({ env: { BRACKET_CFP: v }, userId: 77 }), { view: false, enter: false, mode: 'closed' }, String(v));
  }
  assert.equal(bracketAccess({ env: {}, userId: null }).view, false);
  assert.equal(bracketAccess({ env: {}, userId: 1 }).mode, 'admin', 'the admin preview, as the Run');
  assert.deepEqual(bracketAccess({ env: { BRACKET_CFP: 'on' }, userId: null }), { view: true, enter: false, mode: 'public' });
  assert.equal(bracketAccess({ env: { BRACKET_CFP: 'on' }, userId: 77 }).enter, true);
});

test('EVERY PAGE opens with the gate, before it reads anything', () => {
  for (const p of ['page.js', 'board/page.js', 'how/page.js', '[handle]/page.js']) {
    const src = readFileSync(new URL(`../../app/bracket/cfp/${p}`, import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('export default'));
    assert.ok(body.indexOf('await bracketGate(') > -1, `${p} calls the gate`);
    assert.ok(body.indexOf('await bracketGate(') < Math.min(...['readContest(', 'loadBoard(', 'loadTree(', 'loadPick('].map((f) => (body.indexOf(f) < 0 ? 1e9 : body.indexOf(f)))), `${p}: gate first`);
  }
  const gate = readFileSync(new URL('../../app/bracket/cfp/gate.js', import.meta.url), 'utf8');
  assert.match(gate, /if \(!access\.view\) notFound\(\)/);
});

test('THE PLAY CARD is listed only by BRACKET_CFP_LOBBY (with the game open); open by link lists nothing', async () => {
  const { PLAY_REGISTRY, listedGames, bracketItem } = await import('../../lib/games/playRegistry.js');
  const e = PLAY_REGISTRY.find((x) => x.key === 'cfb-bracket');
  assert.ok(e, 'registered');
  assert.equal(e.sport, 'cfb'); assert.equal(e.href, '/bracket/cfp');
  assert.ok(!listedGames(PLAY_REGISTRY, {}).includes(e));
  assert.ok(!listedGames(PLAY_REGISTRY, { BRACKET_CFP: 'on' }).includes(e), 'open by link is not listed');
  assert.ok(!listedGames(PLAY_REGISTRY, { BRACKET_CFP_LOBBY: 'on' }).includes(e), 'a lobby flag alone never lists a closed game');
  assert.ok(listedGames(PLAY_REGISTRY, { BRACKET_CFP: 'on', BRACKET_CFP_LOBBY: 'on' }).includes(e));
  assert.ok(!listedGames(PLAY_REGISTRY, { BRACKET_CFP: 'on', BRACKET_CFP_LOBBY: 'true' }).includes(e));
  assert.ok(!listedGames(PLAY_REGISTRY, { RUN_CFP: 'on', RUN_CFP_LOBBY: 'on' }).includes(e), 'the Run flags do not list it');
  // The read asks the flag itself: off is no state, so no row.
  const prev = { a: process.env.BRACKET_CFP, b: process.env.BRACKET_CFP_LOBBY };
  try {
    delete process.env.BRACKET_CFP; delete process.env.BRACKET_CFP_LOBBY;
    assert.equal(await e.read({ now: new Date(), uid: null }), null);
  } finally { for (const [k, v] of [['BRACKET_CFP', prev.a], ['BRACKET_CFP_LOBBY', prev.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  // The item: open -> "N of 11 picked" + the lock; locked -> points at the bracket.
  const NOW = new Date('2026-12-10T18:00:00Z');
  const contest = { locksAt: '2026-12-19T01:00:00Z', settled: false };
  const open = bracketItem(e, { contest, made: 4, total: 11, complete: false }, { signedIn: true, now: NOW });
  assert.equal(open.status, '4 of 11 picked'); assert.equal(open.locksAt, '2026-12-19T01:00:00.000Z'); assert.equal(open.cta, 'FINISH BRACKET');
  assert.equal(bracketItem(e, { contest, made: 0, total: 11 }, { signedIn: false, now: NOW }).status, 'Pick all 11 games');
  const locked = bracketItem(e, { contest, made: 11, total: 11 }, { signedIn: true, now: new Date('2026-12-20T00:00:00Z') });
  assert.equal(locked.locksAt, null); assert.match(locked.status, /Locked/);
  assert.equal(bracketItem(e, null, IN()), null);
});
const IN = () => ({ signedIn: true, now: new Date() });

test('HELMETS on the pick screen: 28px left of seed + name in every team row and the champion; 18px in the tiebreak row', async () => {
  const h = await mount({ picks: CHALK });
  // a helmet is an <img width>, a fallback disc a <span style="width">: the size either way
  const px = (el) => el.getAttribute('width') ?? String(parseInt(el.style.width, 10));
  const rows = [...h.querySelectorAll('.bk-team:not(.tbd)')];
  assert.ok(rows.length > 0);
  for (const r of rows) {
    const first = r.firstElementChild;
    assert.equal(first.className, 'bk-mk', 'the mark comes first, before the seed');
    assert.equal(px(first.querySelector('[data-teammark]')), '28');
  }
  assert.equal(px(h.querySelector('[data-champion] .bk-champ .bk-mk [data-teammark]')), '28');
  const tb = [...h.querySelectorAll('.bk-tb .nm .bk-mk [data-teammark]')];
  assert.equal(tb.length, 2, 'champion and opponent in the tiebreak row');
  assert.ok(tb.every((x) => px(x) === '18'));
});
