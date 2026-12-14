// lib/leagues/crewBoard.test.mjs - a crew's switcher and each game's tab, pure: ONLY members with an entry
// are rows, "N of M playing", most active game first. No database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeCrewGames, buildCrewTab, pickCrewGame, tabKeyOf } from './crewBoard.js';

const members = [1, 2, 3, 4, 5].map((id) => ({ userId: id, handle: `h${id}` }));
const res = (userId, score, extra = {}) => ({ game: 'run', sport: 'cfb', period: '2026-w1', userId, score, final: true, submittedAt: `2027-01-0${userId}T00:00:00Z`, ...extra });

test('the switcher: games with entries, most entries first; an open game with none still shows', () => {
  const g = shapeCrewGames(
    [{ game: 'daily', sport: 'all', entries: 3, players: 2 }, { game: 'run', sport: 'cfb', entries: 9, players: 4 }, { game: 'survivor', sport: 'nfl', entries: 50, players: 5 }, { game: 'junk', sport: 'x', entries: 99, players: 9 }],
    [{ game: 'run', sport: 'nfl', lockAt: '2027-01-09T18:00:00.000Z' }]);
  assert.deepEqual(g.map((x) => x.tab), ['run-cfb', 'daily-all', 'run-nfl']);
  assert.equal(g[2].open, true);
  assert.equal(g[2].entries, 0);
  assert.equal(tabKeyOf('run', 'nfl'), 'run-nfl');
  assert.equal(pickCrewGame(g, 'daily-all').tab, 'daily-all');
  assert.equal(pickCrewGame(g, 'nope').tab, 'run-cfb', 'an unknown tab falls to the most active game');
  assert.equal(pickCrewGame([], 'x'), null);
});

test('a tab ranks ONLY members with an entry; N of M playing is entrants over members', () => {
  const t = buildCrewTab({
    members, game: 'run', sport: 'cfb',
    results: [res(1, 131.2), res(2, 118.4), res(4, 96), res(99, 500)],   // 99 is not a member
  });
  assert.deepEqual(t.rows.map((r) => [r.rank, r.userId, r.total]), [[1, 1, 131.2], [2, 2, 118.4], [3, 4, 96]]);
  assert.equal(t.playing, 3);
  assert.equal(t.of, 5);
  assert.deepEqual(t.missing.map((m) => m.userId), [3, 5]);
  assert.equal(t.lastLabel, 'RD 1');
});

test('an entry with no score yet is a row (they are playing) ranked after the scored ones', () => {
  const t = buildCrewTab({ members, game: 'run', sport: 'cfb', results: [res(1, 40), res(2, null, { final: false })] });
  assert.deepEqual(t.rows.map((r) => r.userId), [1, 2]);
  assert.equal(t.playing, 2);
});

test('totals add the game\'s periods; ties share the higher place', () => {
  const t = buildCrewTab({
    members, game: 'run', sport: 'cfb',
    results: [res(1, 10), res(1, 20, { period: '2026-w2' }), res(2, 30)],
  });
  assert.deepEqual(t.rows.map((r) => [r.rank, r.total]), [[1, 30], [1, 30]]);
  assert.equal(t.lastLabel, 'RD 2');
});

test('another game\'s results never leak into this tab', () => {
  const t = buildCrewTab({ members, game: 'run', sport: 'nfl', results: [res(1, 50)] });
  assert.equal(t.playing, 0);
  assert.equal(t.rows.length, 0);
  assert.equal(t.missing.length, 5);
});
