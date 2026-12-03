// lib/run/nflInjuries.test.mjs - the NFL injury sync's plan, PURE, and its guardrails (Derik, 3 Dec).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapStatus, noteOf, planSync, syncDue, FeedShrunkError, syncNflInjuries } from './nflInjuries.js';

const F = (id, status, comment = null, pos = 'WR', name = `P ${id}`) => ({
  player: { id, first_name: name.split(' ')[0], last_name: name.split(' ').slice(1).join(' '), position_abbreviation: pos, team: { abbreviation: 'LAR' } },
  status, comment, date: '2026-12-03T16:00:00Z' });
const players = new Map([['1', { id: 101, position: 'WR' }], ['2', { id: 102, position: 'RB' }], ['3', { id: 103, position: 'TE' }], ['4', { id: 104, position: 'QB' }]]);

test('THE MAP: Out / IR / PUP / NFI / suspended -> OUT; Questionable / Doubtful -> Q; anything else is not ours', () => {
  for (const s of ['Out', 'IR', 'IR-R', 'PUP-R', 'PUP-P', 'NFI-R', 'Reserve-Sus', 'Suspended']) assert.equal(mapStatus(s), 'out', s);
  for (const s of ['Questionable', 'Doubtful']) assert.equal(mapStatus(s), 'q', s);
  for (const s of ['Probable', '', null, 'Active']) assert.equal(mapStatus(s), null, String(s));
  assert.equal(noteOf(F(1, 'IR', 'Placed on IR (knee).')), 'IR - Placed on IR (knee).');
  assert.equal(noteOf(F(1, 'Out')), 'Out');
  const comment = `Nacua (knee/toe) is expected to be sidelined ${'for a long while '.repeat(15)}after surgery`;
  const long = noteOf(F(1, 'IR', comment));
  const full = `IR - ${comment}`;
  assert.ok(long.length <= 200 && long.endsWith('…'), long);
  const kept = long.slice(0, -1);
  assert.ok(full.startsWith(kept) && full[kept.length] === ' ', 'cut at a word, never mid-word');
  assert.match(long, /^IR - Nacua \(knee\/toe\)/);
});

test('THE PLAN: new and changed rows are written; an unchanged row is not (no re-alert every 30 min)', () => {
  const current = new Map([['102', { status: 'q', note: 'Questionable', source: 'provider' }], ['103', { status: 'out', note: 'IR - knee', source: 'provider' }]]);
  const p = planSync({ feed: [F(1, 'Out', 'ankle'), F(2, 'Questionable'), F(3, 'IR', 'knee'), F(99, 'Out', null, 'RB', 'Nobody Here')], players, current });
  assert.deepEqual(p.writes, [{ playerId: 101, status: 'out', note: 'Out - ankle', why: 'new' }]);
  assert.equal(p.matched, 3);
  assert.equal(p.unmatched, 1);
  assert.deepEqual(p.unmatchedSkill.map((u) => u.name), ['Nobody Here']);
});

test('GUARDRAIL 1: an admin row is never touched; missing-from-feed -> active only for a provider row', () => {
  const current = new Map([
    ['101', { status: 'active', note: 'cleared by Derik', source: 'admin' }],   // feed says Out: admin wins
    ['102', { status: 'out', note: 'IR', source: 'provider' }],                 // gone from feed: back to active
    ['104', { status: 'out', note: 'admin out', source: 'admin' }],             // gone from feed: admin, untouched
  ]);
  const p = planSync({ feed: [F(1, 'Out')], players, current });
  assert.deepEqual(p.writes, [{ playerId: 102, status: 'active', note: null, why: 'cleared_from_feed' }]);
  assert.equal(p.adminKept, 1);
});

test('GUARDRAIL 1: an empty feed, or under half of the last run, changes NOTHING (it throws before any write)', () => {
  const current = new Map([['102', { status: 'out', note: 'IR', source: 'provider' }]]);
  assert.throws(() => planSync({ feed: [], players, current, previousCount: 500 }), FeedShrunkError);
  assert.throws(() => planSync({ feed: Array.from({ length: 249 }, (_, i) => F(1000 + i, 'IR')), players, current, previousCount: 500 }), /under half/);
  assert.doesNotThrow(() => planSync({ feed: Array.from({ length: 250 }, (_, i) => F(1000 + i, 'IR')), players, current, previousCount: 500 }));
  assert.doesNotThrow(() => planSync({ feed: [F(1, 'Out')], players, current, previousCount: null }), 'the first run has nothing to compare');
});

test('GUARDRAIL 1: a failed fetch writes nothing (the error reaches the caller, no SQL ran)', async () => {
  const sql = Object.assign(async () => { throw new Error('no SQL may run'); }, {});
  await assert.rejects(() => syncNflInjuries(sql, { fetchPage: async () => { throw new Error('BDL 503'); } }), /BDL 503/);
});

test('GUARDRAIL 2: the swap alert fires on a change INTO out only, once', async () => {
  const calls = []; const alerts = [];
  let current = [{ player_id: 102, status: 'q', note: 'Questionable', source: 'provider' }];
  const sql = async (strings, ...vals) => {
    const q = strings.join('?'); calls.push(q);
    if (q.includes('FROM players p')) return [...players].map(([bid, p]) => ({ id: p.id, full_name: `P ${bid}`, position: p.position, bid }));
    if (q.includes('FROM player_status WHERE sport') && q.includes('source FROM')) return current;
    if (q.includes('FROM sync_runs')) return [];
    if (q.startsWith('SELECT status FROM player_status')) return current.filter((r) => r.player_id === vals[1]).map((r) => ({ status: r.status }));
    if (q.includes('INSERT INTO player_status')) return [{ status: vals[2], updated_at: new Date(1000) }];
    return [];
  };
  const send = async (key, users) => { alerts.push(key); return { ok: true, users: users.length }; };
  const feed = { data: [F(2, 'Out', 'hamstring'), F(3, 'Questionable')], meta: {} };
  const r = await syncNflInjuries(sql, { fetchPage: async () => feed, send, gamesFor: async () => [] });
  assert.equal(r.written, 2);
  assert.equal(r.alerts, 1, 'q -> out alerts; a new Q does not');
  // the same feed again: nothing written, nothing alerted
  current = [{ player_id: 102, status: 'out', note: 'Out - hamstring', source: 'provider' }, { player_id: 103, status: 'q', note: 'Questionable', source: 'provider' }];
  const again = await syncNflInjuries(sql, { fetchPage: async () => feed, send, gamesFor: async () => [] });
  assert.equal(again.planned, 0);
  assert.equal(again.alerts, 0);
});

test('CADENCE: every 30 min, and once inside the 2 h before each lock', () => {
  const now = new Date('2026-12-06T16:00:00Z');
  assert.equal(syncDue({ lastAt: null, now }).due, true);
  assert.equal(syncDue({ lastAt: new Date(now - 31 * 60_000), now }).why, 'every_30_min');
  assert.equal(syncDue({ lastAt: new Date(now - 10 * 60_000), now }).due, false);
  const lock = new Date(now.getTime() + 115 * 60_000);   // 1h55 away: the 2 h window opened 5 min ago
  assert.equal(syncDue({ lastAt: new Date(now - 10 * 60_000), locks: [lock], now }).why, 'pre_lock');
  assert.equal(syncDue({ lastAt: new Date(now - 2 * 60_000), locks: [lock], now }).due, false, 'already ran inside the window');
  assert.equal(syncDue({ lastAt: new Date(now - 10 * 60_000), locks: [new Date(now - 60_000)], now }).due, false, 'a passed lock');
});
