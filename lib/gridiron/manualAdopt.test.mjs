// lib/gridiron/manualAdopt.test.mjs - a hand-entered CFP game gives way to CFBD's in place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pickManualRow, ADOPT_WINDOW_H } from './manualAdopt.js';
import { manualRow, entryProblem } from '../../scripts/cfp-manual-schedule.mjs';

// Saturday 19 Dec 2026, three first-round games 3.5 h apart (PT 9:00, 12:30, 16:30).
const rows = [
  { id: 1, home_team_id: 6, away_team_id: 11, kickoff_at: '2026-12-19T17:00:00Z', metadata: {} },
  { id: 2, home_team_id: 5, away_team_id: 12, kickoff_at: '2026-12-19T20:30:00Z', metadata: {} },
  { id: 3, home_team_id: 7, away_team_id: 10, kickoff_at: '2026-12-20T00:30:00Z', metadata: {} },
];

test('the same pair adopts, in either order, even with neighbours in the window', () => {
  assert.equal(pickManualRow({ homeTeamId: 5, awayTeamId: 12, kickoffAt: '2026-12-19T20:30:00Z' }, rows).row.id, 2);
  assert.equal(pickManualRow({ homeTeamId: 10, awayTeamId: 7, kickoffAt: '2026-12-20T00:30:00Z' }, rows).row.id, 3);
});

test('a moved kickoff inside the window still adopts its own pair', () => {
  assert.equal(pickManualRow({ homeTeamId: 6, awayTeamId: 11, kickoffAt: '2026-12-19T19:00:00Z' }, rows).row.id, 1);
});

test('nothing in the window is an ordinary new game', () => {
  assert.equal(pickManualRow({ homeTeamId: 5, awayTeamId: 12, kickoffAt: '2026-12-25T20:30:00Z' }, rows), null);
  assert.ok(ADOPT_WINDOW_H < 24);
});

test('a quarterfinal row with only its bye team adopts by that team', () => {
  const qf = [
    { id: 9, home_team_id: 1, away_team_id: null, kickoff_at: '2027-01-01T21:00:00Z', metadata: { bowl: 'Peach Bowl' } },
    { id: 8, home_team_id: 3, away_team_id: null, kickoff_at: '2027-01-01T17:00:00Z', metadata: { bowl: 'Cotton Bowl' } },
    { id: 7, home_team_id: 4, away_team_id: null, kickoff_at: '2027-01-02T01:00:00Z', metadata: { bowl: 'Rose Bowl' } },
  ];
  assert.equal(pickManualRow({ homeTeamId: 1, awayTeamId: 8, kickoffAt: '2027-01-01T21:00:00Z' }, qf).row.id, 9);
  // No club known yet on CFBD's side: the bowl in its notes decides.
  assert.equal(pickManualRow({ homeTeamId: null, awayTeamId: null, kickoffAt: '2027-01-01T21:00:00Z',
    notes: 'College Football Playoff Quarterfinal at the Chick-fil-A Peach Bowl' }, qf).row.id, 9);
});

test('two candidates and nothing to tell them apart is ambiguous, never a guess', () => {
  const r = pickManualRow({ homeTeamId: 99, awayTeamId: 98, kickoffAt: '2026-12-19T19:00:00Z' }, rows);
  assert.deepEqual(r.ambiguous.sort(), [1, 2, 3]);
});

test('the script row: manual mark, no cfbd id, CFBD-shaped round, ISO kickoff', () => {
  const g = { slot: 'R1-8v9', stage: 'first_round', home: 'BYU', away: 'Indiana', homeSeed: 8, awaySeed: 9,
    kickoff: '2026-12-18T17:00:00-08:00', venue: 'LaVell Edwards Stadium', bowl: null };
  assert.equal(entryProblem(g), null);
  const r = manualRow(g, { season: 2026, homeId: 104, awayId: 129 });
  assert.equal(r.kickoff_at, '2026-12-19T01:00:00.000Z');
  assert.deepEqual(r.external_ids, { source: 'manual' });
  assert.equal(r.metadata.cfbd_notes, 'College Football Playoff First Round');
  assert.deepEqual(r.metadata.cfbd_playoff, { competition: 'cfp', round: 'first_round', homeSeed: 8, awaySeed: 9 });
  assert.equal(r.slug, 'cfb-2026-post-manual-r1-8v9');
  assert.match(entryProblem({ ...g, kickoff: '2026-12-18T17:00:00' }), /offset/);
});

test('the sync adopts before its upsert pool and never inserts an ambiguous game', () => {
  const src = fs.readFileSync(new URL('./sync.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function syncCfbGames'));
  assert.ok(fn.indexOf('adoptManualRows(') > 0 && fn.indexOf('adoptManualRows(') < fn.indexOf('await pool('));
  const adopt = src.slice(src.indexOf('async function adoptManualRows'), src.indexOf('export function isCfpGame'));
  assert.match(adopt, /byId\.delete/);
  assert.match(adopt, /isCfpGame/);
});
