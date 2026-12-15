// lib/coins/launch.test.mjs - LAUNCH MODE: coins and the meter are live, the
// drawing is not. COINS_DRAW is on only when it says 'on'; unset is off.
//
// Proves (1) the flag convention, (2) the Drum renders prizes "start soon" with
// NO drop button/steppers/confirm sheet, while the meter still renders, (3) the
// drop route REFUSES in launch mode (not just hidden), (4) the close route
// no-ops, with a log line, and never reaches runClose. The routes are run for
// real from a copy in test-tmp/ with their alias imports stubbed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transformSync } from '@babel/core';
import { stubPath } from '../testing/stubDir.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const abs = (r) => pathToFileURL(path.join(REPO, r)).href;
const { coinsEnabled, coinsDrawEnabled, coinsLaunchMode } = await import('./mint.js');
const files = [];
const mk = (name, text) => { const p = stubPath(name); writeFileSync(p, text); files.push(p); return p; };
after(() => { for (const f of files) { try { unlinkSync(f); } catch { /* gone */ } } });

test('COINS_DRAW: only an explicit "on" opens the draw; unset and anything else is launch mode', () => {
  assert.equal(coinsDrawEnabled({}), false);
  assert.equal(coinsLaunchMode({}), true);
  assert.equal(coinsDrawEnabled({ COINS_DRAW: 'off' }), false);
  assert.equal(coinsDrawEnabled({ COINS_DRAW: '' }), false);
  assert.equal(coinsDrawEnabled({ COINS_DRAW: ' ON ' }), true);
  assert.equal(coinsLaunchMode({ COINS_DRAW: 'on' }), false);
  assert.equal(coinsEnabled({ COINS: 'on', COINS_DRAW: 'off' }), true, 'COINS stays independent');
});

// ---- the Drum and the strip, rendered ----------------------------------
let Drum, Strip, render, h;
before(async () => {
  const linkStub = mk(`__launch_link_${process.pid}.mjs`, `import { createElement } from 'react';\nexport default function Link({ href, children, ...r }) { return createElement('a', { href, ...r }, children); }\n`);
  const compile = (rel, tag) => {
    let src = readFileSync(path.join(REPO, rel), 'utf8').replace(/^'use client';/m, '');
    src = src.replace(`from 'next/link'`, `from '${pathToFileURL(linkStub).href}'`)
      .replace(/from '@\/(lib\/[^']+)'/g, (_, r) => `from '${abs(r)}.js'`);
    assert.doesNotMatch(src, /from '@\//, 'every alias import was rewritten');
    const { code } = transformSync(src, { filename: rel, presets: [['@babel/preset-react', { runtime: 'automatic' }]] });
    return mk(`__launch_${tag}_${process.pid}.mjs`, code);
  };
  Drum = (await import(pathToFileURL(compile('components/coins/DrumClient.js', 'drum')).href)).default;
  Strip = (await import(pathToFileURL(compile('components/coins/CoinStrip.js', 'strip')).href)).default;
  ({ renderToStaticMarkup: render } = await import('react-dom/server'));
  h = (await import('react')).createElement;
});

const view = {
  week: { id: 1, ordinal: 3, opensAt: '2026-11-24T17:00:00Z', closesAt: '2026-12-01T17:00:00Z' },
  cap: 20,
  drums: [
    { prize_key: 'gc25', title: '$25 Gift Card', kind: 'gift_card', value_cents: 2500, count: 2, coins: 0, players: 0, lowest: false },
    { prize_key: 'cap', title: 'Sportsvyn Cap', kind: 'merch', value_cents: 2000, count: 1, coins: 0, players: 0, lowest: true },
  ],
  me: { minted: 4, dropped: 0, inHand: 4, mine: {}, earned: [], meter: { into: 40, toNext: 60 }, eligible: true },
};

test('launch: prizes read "start soon", no drop button, no steppers, no sheet; the meter still renders', () => {
  const html = render(h(Drum, { view, countdownText: '2d 3h', launch: true }));
  assert.match(html, /PRIZES START SOON/);
  assert.match(html, /Prizes start soon/i);
  assert.doesNotMatch(html, /<button/i, 'no button of any kind: no drop, no stepper, no sheet');
  assert.doesNotMatch(html, /DROP|PICK A DRUM|IN HAND|Closes in/);
  assert.match(html, /role="progressbar"/, 'the meter is still there');
  assert.match(html, /60 points to your next coin/);
  assert.match(html, /2 × \$25 GIFT CARDS/i, 'the prizes are shown');
});

test('control: with the draw on, the same view has the drop bar', () => {
  const html = render(h(Drum, { view, countdownText: '2d 3h', launch: false }));
  assert.match(html, /DROP \d* ?COIN|PICK A DRUM/);
  assert.match(html, /Drop one more coin/);
});

test('the Play strip in launch mode keeps the meter and drops the drawing line', () => {
  const html = render(h(Strip, { view, now: new Date('2026-11-30T12:00:00Z'), launch: true }));
  assert.match(html, /role="progressbar"/);
  assert.match(html, /Start soon/);
  assert.doesNotMatch(html, /DRAWING TUE|not dropped yet/);
});

// ---- the routes, run for real ------------------------------------------
async function loadRoute(rel, tag, stubs) {
  let src = readFileSync(path.join(REPO, rel), 'utf8');
  src = src.replace(/from '@\/(lib\/[^']+)'/g, (_, r) => {
    const key = `@/${r}`;
    if (stubs[key]) return `from '${pathToFileURL(stubs[key]).href}'`;
    return `from '${abs(r)}.js'`;
  }).replace(`from '@/auth'`, `from '${pathToFileURL(stubs['@/auth']).href}'`);
  assert.doesNotMatch(src, /from '@\//, `${rel}: every alias rewritten`);
  return import(pathToFileURL(mk(`__launch_${tag}_${process.pid}.mjs`, src)).href);
}

test('the drop route REFUSES in launch mode, before auth, drum or db are touched', async () => {
  const boom = mk(`__launch_boom_${process.pid}.mjs`, `export const sql = new Proxy(()=>{}, { apply() { throw new Error('db touched'); }, get() { throw new Error('db touched'); } });\nexport const ageGateResponse = () => { throw new Error('age touched'); };\nexport const dropCoins = () => { throw new Error('dropCoins reached'); };\nexport const auth = async () => { throw new Error('auth touched'); };\n`);
  const route = await loadRoute('app/api/coins/drop/route.js', 'drop', {
    '@/auth': boom, '@/lib/db': boom, '@/lib/auth/ageGateDb': boom, '@/lib/coins/drum': boom,
  });
  const before = { c: process.env.COINS, d: process.env.COINS_DRAW };
  try {
    process.env.COINS = 'on';
    for (const draw of [undefined, 'off']) {
      if (draw === undefined) delete process.env.COINS_DRAW; else process.env.COINS_DRAW = draw;
      const res = await route.POST(new Request('http://x/api/coins/drop', { method: 'POST', body: JSON.stringify({ prize_key: 'gc25', qty: 1 }) }));
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error, 'drops start soon');
    }
    process.env.COINS_DRAW = 'on';
    await assert.rejects(route.POST(new Request('http://x', { method: 'POST', body: '{}' })), /auth touched/, 'with the draw on the route proceeds past the gate');
  } finally {
    for (const [k, v] of [['COINS', before.c], ['COINS_DRAW', before.d]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('the close route no-ops with a log line when COINS_DRAW is off, and never runs the close', async () => {
  const recorded = [];
  const stub = mk(`__launch_close_stub_${process.pid}.mjs`, `
export const sql = {};
export const cronAuthorized = () => true;
export const withAdvisoryLock = async () => { throw new Error('lock taken'); };
export const recordRun = async () => { throw new Error('recordRun reached'); };
export const recordDecision = async (_s, d) => { (globalThis.__coinsDecisions ??= []).push(d); };
export const maybeAlert = async () => {};
export const runClose = async () => { throw new Error('runClose reached'); };
export const openCurrentWeek = async () => { (globalThis.__coinsOpened ??= []).push(1); return { id: 17 }; };
export const makeResultsSender = () => null;
export const notifyPersonalized = () => null;
`);
  const route = await loadRoute('app/api/cron/coins-close/route.js', 'close', {
    '@/lib/db': stub, '@/lib/pollers/cronAuth': stub, '@/lib/pollers/lock': stub, '@/lib/pollers/runRecorder': stub,
    '@/lib/pollers/alerts': stub, '@/lib/coins/close': stub, '@/lib/coins/resultsEmail': stub, '@/lib/push/notify': stub,
    '@/auth': stub,
  });
  const env0 = { c: process.env.COINS, d: process.env.COINS_DRAW };
  const log0 = console.log; const lines = [];
  console.log = (...a) => lines.push(a.join(' '));
  try {
    process.env.COINS = 'on';
    for (const draw of [undefined, 'off']) {
      if (draw === undefined) delete process.env.COINS_DRAW; else process.env.COINS_DRAW = draw;
      const res = await route.GET(new Request('http://x/api/cron/coins-close?slot=pdt'));
      assert.deepEqual(await res.json(), { decision: 'skipped-draw-off', week: 17 }, 'launch mode still opens the week at the close');
    }
    process.env.COINS_DRAW = 'on';
    await assert.rejects(route.GET(new Request('http://x')), /lock taken/, 'with the draw on it goes on to take the lock');
  } finally {
    console.log = log0;
    for (const [k, v] of [['COINS', env0.c], ['COINS_DRAW', env0.d]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.ok(lines.some((l) => /\[coins-close\].*COINS_DRAW.*no-op/.test(l)), 'a clear log line');
  assert.equal(globalThis.__coinsDecisions.filter((d) => d.kind === 'skipped-draw-off').length, 2);
  assert.equal(globalThis.__coinsOpened.length, 2, 'each launch-mode firing opens (idempotently) the current week');
  assert.deepEqual(globalThis.__coinsDecisions.find((d) => d.kind === 'skipped-draw-off').summary, { week: 17 });
  void recorded;
});
