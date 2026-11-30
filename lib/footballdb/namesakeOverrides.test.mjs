// lib/footballdb/namesakeOverrides.test.mjs - fri-12: the hand table read before the matcher.
// Pure: no database. The candidate index is built in the test, in
// loadCandidateIndex()'s own shape (normalized_name -> [{ id, position }]).

import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName } from '../gridiron/nameMatch.js';
import { resolveIdentity } from './identity.js';
import { buildOverrideIndex, loadOverrides, overrideFor, positionFits } from './namesakeOverrides.js';

const index = (rows) => {
  const m = new Map();
  for (const [name, id, position] of rows) {
    const k = normalizeName(name);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push({ id, position });
  }
  return m;
};
const ricky = index([['Ricky Williams', 3486, 'RB'], ['Ricky Williams', 8889, 'RB']]);
const idx = buildOverrideIndex([{ season: 2000, team: 'NO', name: 'Ricky Williams', nflPlayerId: 3486 }]);

test('override hit: the listed id wins for that season, team and name', () => {
  assert.deepEqual(overrideFor(idx, { year: 2000, team: 'NO', rawName: 'Ricky Williams', slot: 'RB' }, ricky),
    { nflPlayerId: 3486, position: 'RB' });
  // the same tie with no override is still ambiguous to the matcher
  assert.equal(resolveIdentity('Ricky Williams', 'RB', ricky, null).outcome, 'ambiguous');
});

test('bad id errors: an id that is not a row of this name throws, it is never a guess', () => {
  const bad = buildOverrideIndex([{ season: 2000, team: 'NO', name: 'Ricky Williams', nflPlayerId: 999999 }]);
  assert.throws(() => overrideFor(bad, { year: 2000, team: 'NO', rawName: 'Ricky Williams', slot: 'RB' }, ricky), /no nfl_players row/);
});

test('position that does not fit the row errors (an LB on a WR-slot row)', () => {
  const cox = index([['Bryan Cox', 9011, 'LB'], ['Bryan Cox', 7652, 'DE']]);
  const ix = buildOverrideIndex([{ season: 2001, team: 'NE', name: 'Bryan Cox', nflPlayerId: 9011 }]);
  assert.throws(() => overrideFor(ix, { year: 2001, team: 'NE', rawName: 'Bryan Cox', slot: 'WR' }, cox), /does not fit/);
});

test('no override falls to the matcher: another season, team or name returns null', () => {
  assert.equal(overrideFor(idx, { year: 2002, team: 'NO', rawName: 'Ricky Williams', slot: 'RB' }, ricky), null);
  assert.equal(overrideFor(idx, { year: 2000, team: 'IND', rawName: 'Ricky Williams', slot: 'RB' }, ricky), null);
  assert.equal(overrideFor(idx, { year: 2000, team: 'NO', rawName: 'Aaron Brooks', slot: 'QB' }, ricky), null);
});

test('positionFits: receiving-only WR rows fit TE, RB fits FB, a defender fits nothing offensive', () => {
  assert.ok(positionFits('WR', 'TE'));
  assert.ok(positionFits('RB', 'FB'));
  assert.ok(!positionFits('WR', 'LB'));
  assert.ok(!positionFits('QB', 'RB'));
});

test('the shipped table loads: integer ids, no duplicated key', () => {
  assert.throws(() => buildOverrideIndex([
    { season: 2000, team: 'NO', name: 'Ricky Williams', nflPlayerId: 3486 },
    { season: 2000, team: 'no', name: 'RICKY WILLIAMS', nflPlayerId: 8889 },
  ]), /duplicated/);
  const shipped = loadOverrides();
  assert.ok(shipped.size >= 1);
  for (const e of shipped.values()) assert.ok(Number.isInteger(e.nflPlayerId));
});
