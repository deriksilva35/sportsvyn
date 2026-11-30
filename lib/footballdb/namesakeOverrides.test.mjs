// lib/footballdb/namesakeOverrides.test.mjs - fri-12: the hand table read before the matcher.
// Pure: no database. The candidate index is built in the test, in
// loadCandidateIndex()'s own shape (normalized_name -> [{ id, position, bdlPlayerId }]).

import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName } from '../gridiron/nameMatch.js';
import { resolveIdentity } from './identity.js';
import { buildOverrideIndex, loadOverrides, overrideFor, positionFits } from './namesakeOverrides.js';

const index = (rows) => {
  const m = new Map();
  for (const [name, id, position, bdlPlayerId] of rows) {
    const k = normalizeName(name);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push({ id, position, bdlPlayerId });
  }
  return m;
};
const ricky = index([['Ricky Williams', 3486, 'RB', 24823], ['Ricky Williams', 8889, 'RB', 89220]]);
const idx = buildOverrideIndex([{ season: 2000, team: 'NO', name: 'Ricky Williams', bdlPlayerId: 24823 }]);

test('override hit: the row carrying the listed BDL id wins for that season, team and name (whatever its local id)', () => {
  assert.deepEqual(overrideFor(idx, { year: 2000, team: 'NO', rawName: 'Ricky Williams', slot: 'RB' }, ricky),
    { nflPlayerId: 3486, position: 'RB' });
  // the same tie with no override is still ambiguous to the matcher
  assert.equal(resolveIdentity('Ricky Williams', 'RB', ricky, null).outcome, 'ambiguous');
});

test('bad id errors: a BDL id on no row of this name throws, it is never a guess', () => {
  const bad = buildOverrideIndex([{ season: 2000, team: 'NO', name: 'Ricky Williams', bdlPlayerId: 999999 }]);
  assert.throws(() => overrideFor(bad, { year: 2000, team: 'NO', rawName: 'Ricky Williams', slot: 'RB' }, ricky), /0 nfl_players rows/);
  // a BDL id carried by a DIFFERENT name's row is just as wrong
  const other = index([['Ricky Williams', 3486, 'RB', 24823], ['Devin Moore', 9019, 'RB', 43694]]);
  const wrong = buildOverrideIndex([{ season: 2000, team: 'NO', name: 'Ricky Williams', bdlPlayerId: 43694 }]);
  assert.throws(() => overrideFor(wrong, { year: 2000, team: 'NO', rawName: 'Ricky Williams', slot: 'RB' }, other), /0 nfl_players rows/);
});

test('position that does not fit the row errors (an LB on a WR-slot row)', () => {
  const cox = index([['Bryan Cox', 9011, 'LB', 89559], ['Bryan Cox', 7652, 'DE', 67468]]);
  const ix = buildOverrideIndex([{ season: 2001, team: 'NE', name: 'Bryan Cox', bdlPlayerId: 89559 }]);
  assert.throws(() => overrideFor(ix, { year: 2001, team: 'NE', rawName: 'Bryan Cox', slot: 'WR' }, cox), /does not fit/);
});

test('no override falls to the matcher: another season, team or name returns null', () => {
  assert.equal(overrideFor(idx, { year: 2002, team: 'NO', rawName: 'Ricky Williams', slot: 'RB' }, ricky), null);
  assert.equal(overrideFor(idx, { year: 2000, team: 'IND', rawName: 'Ricky Williams', slot: 'RB' }, ricky), null);
  assert.equal(overrideFor(idx, { year: 2000, team: 'NO', rawName: 'Aaron Brooks', slot: 'QB' }, ricky), null);
});

test('positionFits: receiving-only WR rows fit TE, RB fits FB, a defender fits nothing offensive, unknown cannot contradict', () => {
  assert.ok(positionFits('WR', 'TE'));
  assert.ok(positionFits('WR', 'UNK'));
  assert.ok(positionFits('RB', '-'));
  assert.ok(positionFits('RB', null));
  assert.ok(positionFits('RB', 'FB'));
  assert.ok(!positionFits('WR', 'LB'));
  assert.ok(!positionFits('QB', 'RB'));
});

test('the shipped table loads: integer ids, no duplicated key', () => {
  assert.throws(() => buildOverrideIndex([
    { season: 2000, team: 'NO', name: 'Ricky Williams', bdlPlayerId: 24823 },
    { season: 2000, team: 'no', name: 'RICKY WILLIAMS', bdlPlayerId: 89220 },
  ]), /duplicated/);
  const shipped = loadOverrides();
  assert.ok(shipped.size >= 1);
  for (const e of shipped.values()) assert.ok(Number.isInteger(e.bdlPlayerId));
});
