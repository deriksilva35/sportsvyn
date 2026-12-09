import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamOptions, visibleRows, withTeam, readShowUsed, writeShowUsed, showUsedKey } from './pickerFilter.js';

test('DROPDOWN ORDER: playing clubs first, alphabetical by abbr; bye then out in labelled groups', () => {
  const teams = [{ teamId: 1, abbr: 'TEX' }, { teamId: 2, abbr: 'BYU', seed: 6 }, { teamId: 3, abbr: 'OSU', off: 'out' }, { teamId: 4, abbr: 'GA', off: 'bye' }, { teamId: 5, abbr: 'ALA', off: 'bye' }, { teamId: 6, abbr: 'ake' }];
  const o = teamOptions(teams, { offName: 'Rd 1' });
  assert.deepEqual(o.playing.map((t) => t.abbr), ['ake', 'BYU', 'TEX']);
  assert.deepEqual(o.groups.map((g) => [g.label, g.teams.map((t) => t.abbr)]), [['Bye in Rd 1', ['ALA', 'GA']], ['Out', ['OSU']]]);
  assert.deepEqual(teamOptions([{ teamId: 1, abbr: 'SF' }, { teamId: 2, abbr: 'DAL' }]).groups, [], 'NFL: one flat list');
});

const R = (id, over = {}) => ({ playerId: id, eligible: true, teamId: 1, day: 'd1', playing: true, mine: false, usedIn: null, ...over });
test('VISIBLE ROWS: used hidden by default; Show used keeps rank order; Playing only hides bye / out, never used', () => {
  const rows = [R('a'), R('u1', { usedIn: 'first_round' }), R('b'), R('o', { playing: false }), R('u2', { usedIn: 'first_round', playing: false })];
  const ids = (x) => visibleRows(rows, x).map((r) => r.playerId);
  assert.deepEqual(ids({}), ['a', 'b'], 'default: used hidden, bye/out hidden');
  assert.deepEqual(ids({ showUsed: true }), ['a', 'u1', 'b'], 'used at his ranked place, not last');
  assert.deepEqual(ids({ playingOnly: false }), ['a', 'b', 'o'], 'Playing only OFF: bye / out shown, used still hidden');
  assert.deepEqual(ids({ playingOnly: false, showUsed: true }), rows.map((r) => r.playerId));
  assert.deepEqual(ids({ team: 2 }), []);
  assert.deepEqual(visibleRows([R('m', { mine: true, usedIn: 'x' })], {}).map((r) => r.playerId), ['m'], 'your own six stays');
});

test('?team= is preserved and other params ride along', () => {
  assert.equal(withTeam('?slot=wr2', 5), '?slot=wr2&team=5');
  assert.equal(withTeam('?slot=wr2&team=5', 7), '?slot=wr2&team=7');
  assert.equal(withTeam('?slot=wr2&team=5', 'all'), '?slot=wr2');
  assert.equal(withTeam('', 'all'), '');
});

test('SHOW USED storage is per user and guarded', () => {
  const mem = new Map();
  const ok = { localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) } };
  assert.equal(readShowUsed(7, ok), false, 'default OFF');
  assert.equal(writeShowUsed(7, true, ok), true);
  assert.equal(readShowUsed(7, ok), true);
  assert.equal(readShowUsed(8, ok), false, 'scoped by user');
  assert.equal(showUsedKey(7), 'sv:run:showUsed:7');
  const boom = { localStorage: { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } } };
  assert.equal(readShowUsed(7, boom), false);
  assert.equal(writeShowUsed(7, true, boom), false);
  assert.equal(readShowUsed(7, null), false);
});
