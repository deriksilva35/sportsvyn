// lib/house/houseBurn.test.mjs - the house never repeats its own earlier-round picks, kicked off or not.
// Receipt: NFL TEST, Dec 1-3 2026. RD 2 (263) was filed before RD 1 (264) kicked off. burnOnKickoff saw
// nothing spent, so the Chalk and the Homer each repeated four RD 1 players in RD 2.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { houseEarlierPicks, runRoundOrder } from './run.js';
import { pickRun } from './pickRun.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const CLUBS = [
  { teamId: 1, abbr: 'KC', bye: false }, { teamId: 2, abbr: 'HOU', bye: false },
  { teamId: 3, abbr: 'LAR', bye: false }, { teamId: 5, abbr: 'BUF', bye: false },
];
const FP = (id, position, teamId, ppg, team) => ({ playerId: String(id), name: `N${id}`, short: `N${id}`, kind: position, position, teamId, team, ppg });
const POOL = [
  FP(1, 'QB', 1, 25, 'KC'), FP(2, 'QB', 2, 22, 'HOU'), FP(3, 'QB', 5, 18, 'BUF'),
  FP(4, 'RB', 1, 17, 'KC'), FP(5, 'RB', 3, 15, 'LAR'), FP(11, 'RB', 5, 12, 'BUF'),
  FP(6, 'WR', 2, 16, 'HOU'), FP(7, 'WR', 3, 14, 'LAR'), FP(8, 'WR', 1, 13, 'KC'), FP(12, 'WR', 5, 11, 'BUF'),
  FP(13, 'WR', 5, 10, 'BUF'), FP(10, 'TE', 3, 11, 'LAR'), FP(14, 'TE', 5, 9, 'BUF'),
  FP(15, 'RB', 2, 8, 'HOU'), FP(16, 'WR', 3, 7.5, 'LAR'), FP(17, 'TE', 1, 7, 'KC'),
];
const lineupOf = (six) => Object.fromEntries(Object.entries(six).map(([s, p]) => [s, { playerId: p.playerId, teamId: p.teamId, name: p.name }]));

test('runRoundOrder: the week, else the preview meta.roundIndex', () => {
  assert.equal(runRoundOrder({ week: 3 }), 3);
  assert.equal(runRoundOrder({ week: null, meta: { roundIndex: '2' } }), 2);
  assert.equal(runRoundOrder({}), 0);
});

test('houseEarlierPicks: earlier rounds only, never this one or a later one', () => {
  const rows = [
    { contest_id: 264, week: null, meta: { roundIndex: 1, label: 'TEST RD 1' }, lineup: { qb: { playerId: '1' }, rb: { playerId: '4' } } },
    { contest_id: 263, week: null, meta: { roundIndex: 2, label: 'TEST RD 2' }, lineup: { qb: { playerId: '2' } } },
    { contest_id: 265, week: null, meta: { roundIndex: 3 }, lineup: { qb: { playerId: '3' } } },
  ];
  const m = houseEarlierPicks(rows, { id: 263, meta: { roundIndex: 2 } });
  assert.deepEqual([...m.entries()], [['1', 'TEST RD 1'], ['4', 'TEST RD 1']]);
  assert.equal(houseEarlierPicks(rows, { id: 264, meta: { roundIndex: 1 } }).size, 0, 'round 1 has no earlier round');
});

test('THE RECEIPT: house files round N+1 before round N kicks off -> no repeats', () => {
  // Round N's games are all in the future, so the reader's burn (burnOnKickoff) has nothing spent.
  const now = new Date('2026-12-02T12:00:00Z');
  for (const persona of ['chalk', 'homer', 'gut']) {
    const rn = pickRun(persona, POOL, { board: { round: 'wild_card', clubs: CLUBS }, used: new Map(), now, sport: 'nfl' }, () => 0.42);
    assert.ok(rn && Object.keys(rn).length >= 6, `${persona} files round N`);
    const rows = [{ contest_id: 1, week: null, meta: { roundIndex: 1, label: 'RD 1' }, lineup: lineupOf(rn) }];
    // fileRun's used = the reader's burn (empty: nothing kicked off) + the house's own earlier rounds
    const used = new Map();
    for (const [id, r] of houseEarlierPicks(rows, { id: 2, meta: { roundIndex: 2 } })) used.set(id, r);
    const rn1 = pickRun(persona, POOL, { board: { round: 'divisional', clubs: CLUBS }, used, now, sport: 'nfl' }, () => 0.42);
    const ids1 = new Set(Object.values(rn).map((p) => p.playerId));
    const repeats = Object.values(rn1 ?? {}).filter((p) => ids1.has(p.playerId)).map((p) => p.name);
    assert.deepEqual(repeats, [], `${persona} repeated ${repeats.join(', ')}`);
    // and WITHOUT the house's own burn the same filing repeats - the defect this guards
    const naive = pickRun(persona, POOL, { board: { round: 'divisional', clubs: CLUBS }, used: new Map(), now, sport: 'nfl' }, () => 0.42);
    assert.ok(Object.values(naive).some((p) => ids1.has(p.playerId)), `${persona}: the fixture must reproduce the repeat`);
  }
});

test('fileRun adds the house burn on top of the reader burn; readers keep burnOnKickoff', () => {
  const s = readFileSync(path.join(REPO, 'lib/house/run.js'), 'utf8');
  const fn = s.slice(s.indexOf('export async function fileRun'), s.indexOf('// THE DRAFT - a whole room'));
  assert.match(fn, /houseEarlierPicks\(await houseOwnRounds\(sql, userId, contest, sport\), contest\)/);
  assert.ok(fn.indexOf('houseEarlierPicks(') < fn.indexOf('pickRun(personaKey'), 'the burn is merged before the pick');
  const pool = readFileSync(path.join(REPO, 'lib/run/pool.js'), 'utf8');
  assert.doesNotMatch(pool, /houseEarlierPicks/, 'the reader burn is untouched');
});
