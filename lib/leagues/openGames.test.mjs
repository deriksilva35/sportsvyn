// lib/leagues/openGames.test.mjs - the pure halves: which games are open, when a Run is final, where a
// league may be run back to. No database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeOpenGames, runFinal, runBackTargets } from './openGames.js';

const NOW = new Date('2027-01-02T12:00:00Z');
const row = (o) => ({ id: 1, sport: 'nfl', season_year: 2026, week: 1, locks_at: '2027-01-09T18:00:00Z', settled: false, meta: {}, ...o });

test('open = the soonest lock still ahead, per Run sport; settled, locked and preview rounds are not open', () => {
  const open = shapeOpenGames([
    row({ id: 1, week: 1, locks_at: '2027-01-09T18:00:00Z' }),
    row({ id: 2, week: 2, locks_at: '2027-01-16T18:00:00Z' }),            // later round of the same Run
    row({ id: 3, sport: 'cfb', locks_at: '2027-01-01T18:00:00Z' }),       // locked already
    row({ id: 4, sport: 'cfb', settled: true, locks_at: '2027-01-20T18:00:00Z' }),
    row({ id: 5, sport: 'nfl', locks_at: '2027-01-05T18:00:00Z', meta: { preview: true } }),
    row({ id: 6, sport: 'mlb', locks_at: '2027-01-20T18:00:00Z' }),        // not a football Run
  ], { now: NOW });
  assert.deepEqual(open.map((g) => [g.key, g.contestId, g.lockAt, g.season]), [['run:nfl', 1, '2027-01-09T18:00:00.000Z', 2026]]);
  assert.equal(open[0].name, 'The Run · NFL');
});

test('a sport whose flag is off is not open', () => {
  assert.deepEqual(shapeOpenGames([row({})], { now: NOW, flagOn: () => false }), []);
  assert.equal(shapeOpenGames([row({})], { now: NOW, flagOn: (s) => s === 'nfl' }).length, 1);
});

test('a Run is FINAL when every round has settled and the last round of the bracket is among them', () => {
  assert.equal(runFinal([], 'cfb'), false);
  assert.equal(runFinal([{ week: 1, settled: true }, { week: 2, settled: true }], 'cfb'), false, 'no final round yet');
  assert.equal(runFinal([{ week: 1, settled: true }, { week: 4, settled: false }], 'cfb'), false, 'one still unsettled');
  assert.equal(runFinal([{ week: 1, settled: true }, { week: 2, settled: true }, { week: 3, settled: true }, { week: 4, settled: true }], 'cfb'), true);
});

test('run-back targets: open, not already played, not already run back', () => {
  const open = [{ key: 'run:nfl', game: 'run', sport: 'nfl' }, { key: 'run:cfb', game: 'run', sport: 'cfb' }];
  assert.deepEqual(runBackTargets(open, [{ game_type: 'run', sport: 'cfb' }]).map((g) => g.key), ['run:nfl']);
  assert.deepEqual(runBackTargets(open, [{ game_type: 'run', sport: 'cfb' }], new Set(['run:nfl'])), []);
  assert.deepEqual(runBackTargets([], []), []);
});
