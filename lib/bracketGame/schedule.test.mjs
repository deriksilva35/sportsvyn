// lib/bracketGame/schedule.test.mjs - the pick cards' strip: bowl + date (PT), from the staged match, else the
// committee's announced schedule, else TBD; and load.js's gamesFrom puts it on every slot after round one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripOf, gameDate, ANNOUNCED } from './schedule.js';
import { cfpShape } from './shape.js';
import { install } from '../testing/nextResolve.mjs';
install();

const PT = 'America/Los_Angeles'; const ET = 'America/New_York';
test('the 2026 quarterfinals: bowl + date from the announced schedule, in the reader zone', () => {
  for (const tz of [PT, ET, 'America/Chicago', 'America/Denver']) {
    assert.equal(stripOf(2026, 'QF-2', null, tz), 'Fiesta Bowl · Dec 30', `${tz}: Wed Dec 30 4:30 PM PT is Dec 31 in UTC, Dec 30 in every US zone`);
    assert.equal(stripOf(2026, 'QF-1', null, tz), 'Peach Bowl · Jan 1');
    assert.equal(stripOf(2026, 'QF-3', null, tz), 'Cotton Bowl · Jan 1');
    assert.equal(stripOf(2026, 'QF-4', null, tz), 'Rose Bowl · Jan 1', '5:00 PM PT Jan 1 is Jan 2 UTC');
    assert.equal(stripOf(2026, 'F', null, tz), 'National Championship · Jan 25');
  }
});

test('unknown is TBD; a staged match wins over the announcement', () => {
  assert.equal(stripOf(2026, 'SF-14'), 'TBD · TBD', 'Orange/Sugar pairings were never announced');
  assert.equal(stripOf(2031, 'QF-1'), 'TBD · TBD');
  assert.equal(stripOf(2026, 'QF-1', { bowl: 'Orange Bowl', kickoffAt: '2026-12-31T20:00:00Z', tbd: false }, PT), 'Orange Bowl · Dec 31');
  assert.equal(stripOf(2026, 'QF-1', { bowl: null, kickoffAt: null }, PT), 'Peach Bowl · Jan 1', 'a match missing a part takes it from the announcement');
  assert.equal(stripOf(2026, 'SF-23', { bowl: 'Sugar Bowl', kickoffAt: '2027-01-16T00:30:00Z', tbd: true }, PT), 'Sugar Bowl · TBD', 'a TBD kickoff is no date');
  assert.equal(gameDate('nonsense', PT), null);
});

test('every announced slot exists in the CFP shape (a typo would silently show TBD)', () => {
  const ids = new Set(cfpShape().slots.map((s) => s.id));
  for (const k of Object.keys(ANNOUNCED[2026])) assert.ok(ids.has(k), k);
});

test('gamesFrom: R1 = round label + kickoff; QF onwards = the strip, nothing on the right', async () => {
  const { gamesFrom } = await import('../../app/bracket/cfp/load.js');
  const field = new Map(Array.from({ length: 12 }, (_, i) => [i + 1, 200 + i + 1]));
  const contest = { season: 2026, shape: cfpShape(), field };
  const g = gamesFrom(contest, [], 'America/Los_Angeles');
  assert.equal(Object.keys(g).length, 11);
  assert.equal(g['QF-1'].strip, 'Peach Bowl · Jan 1');
  assert.equal(g['QF-1'].when, null);
  assert.equal(g['R1-8v9'].strip, null);
  assert.match(g['R1-8v9'].when, /Dec 18/, 'the announced R1 kickoff, in the reader zone');
  // a staged QF row (bye seed 1 v the R1 winner, seed 9) is found by seeds and its bowl used
  const staged = gamesFrom(contest, [{ home_team_id: 201, away_team_id: 209, kickoff_at: '2027-01-01T21:00:00Z', tbd: false, bowl: 'Peach Bowl' }], 'America/New_York');
  assert.equal(staged['QF-1'].strip, 'Peach Bowl · Jan 1');
});
