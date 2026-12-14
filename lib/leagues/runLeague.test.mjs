// lib/leagues/runLeague.test.mjs - a league started from the football Run's board
// rides the existing league spine: createLeague with The Run as its only game, tied to
// the Run's sport + season, the creator its owner; joinLeague by code lands a member
// whose joined_at the late-join line reads. DEV, with sentinel users removed in after().
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const core = await import('./core.js');
const { sql } = await import('../db.js');
const { boardLeagueHref, countsForMember, previewColumns } = await import('../run/leagueView.js');

const NS = `runleague-${process.pid}-${Date.now()}`;
let owner; let joiner; let nfl; let cfb;

before(async () => {
  [owner] = await sql`INSERT INTO users (email) VALUES (${`${NS}-owner@example.invalid`}) RETURNING id`;
  [joiner] = await sql`INSERT INTO users (email) VALUES (${`${NS}-joiner@example.invalid`}) RETURNING id`;
});
after(async () => {
  const ids = [nfl?.leagueId, cfb?.leagueId].filter(Boolean);
  if (ids.length) {
    await sql`DELETE FROM league_events WHERE league_id = ANY(${ids})`;
    await sql`DELETE FROM league_members WHERE league_id = ANY(${ids})`;
    await sql`DELETE FROM player_league_games WHERE league_id = ANY(${ids})`;
    await sql`DELETE FROM player_leagues WHERE id = ANY(${ids})`;
  }
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM player_leagues WHERE id = ANY(${ids.length ? ids : [-1]})) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('createRunLeague ties The Run + sport + season; the creator is the owner and a member', async () => {
  nfl = await core.createRunLeague(owner.id, `NFL ${NS}`.slice(0, 40), { sport: 'nfl', season: 2026 });
  assert.equal(nfl.ok, true);
  assert.match(nfl.joinCode, /^[A-Z0-9]{6}$/);
  const games = await sql`SELECT game_type, sport FROM player_league_games WHERE league_id = ${nfl.leagueId}`;
  assert.deepEqual(games.map((g) => [g.game_type, g.sport]), [['run', 'nfl']]);
  const [lg] = await sql`SELECT owner_id, start_season, late_joins, starts_at FROM player_leagues WHERE id = ${nfl.leagueId}`;
  assert.equal(lg.owner_id, owner.id);
  assert.equal(lg.start_season, 2026);
  assert.equal(lg.late_joins, true, 'friends may still come in mid-run');
  assert.equal(lg.starts_at, null, 'no start line: live at once');
  assert.deepEqual(await core.leagueMemberIds(nfl.leagueId), [owner.id]);
  assert.equal((await core.myLeagues(owner.id)).some((l) => l.id === nfl.leagueId), true, 'a chip for the owner');

  cfb = await core.createRunLeague(owner.id, `CFB ${NS}`.slice(0, 40), { sport: 'cfb', season: 2026 });
  const [g2] = await sql`SELECT sport FROM player_league_games WHERE league_id = ${cfb.leagueId}`;
  assert.equal(g2.sport, 'cfb');
});

test('createRunLeague refuses a non-football sport and a bad name', async () => {
  assert.equal((await core.createRunLeague(owner.id, 'Whoever', { sport: 'mlb', season: 2026 })).ok, false);
  assert.equal((await core.createRunLeague(owner.id, 'ab', { sport: 'nfl', season: 2026 })).ok, false);
});

test('joining by code makes a member, whose joined_at is readable, and the board URL is the league\'s', async () => {
  const res = await core.joinLeague(joiner.id, nfl.joinCode.toLowerCase());
  assert.equal(res.ok, true);
  assert.equal(res.leagueId, nfl.leagueId);
  assert.deepEqual((await core.leagueMemberIds(nfl.leagueId)).sort(), [owner.id, joiner.id].sort());
  const joins = await core.leagueMemberJoins(nfl.leagueId);
  assert.ok(joins.get(joiner.id) instanceof Date);
  assert.equal(boardLeagueHref('/run/nfl', res.leagueId), `/run/nfl/board?league=${nfl.leagueId}`);
});

test('late joiners score from the round they join', () => {
  const joined = '2026-12-05T12:00:00Z';
  assert.equal(countsForMember('2026-12-04T18:00:00Z', joined), false, 'a round that locked before they joined');
  assert.equal(countsForMember('2026-12-06T18:00:00Z', joined), true, 'the round still open when they joined');
  assert.equal(countsForMember(null, joined), true);
  assert.equal(countsForMember('2026-12-04T18:00:00Z', undefined), true, 'no join date, no cut');
});

test('previewColumns: TEST labels keyed the way runBoard keys a preview round', () => {
  const cols = previewColumns('nfl', [{ label: 'TEST RD 2', roundIndex: 2 }, { label: 'TEST RD 1', roundIndex: 1 }]);
  assert.deepEqual(cols.map((c) => [c.round, c.short, c.label]), [['wild_card', 'RD 1', 'TEST RD 1'], ['divisional', 'RD 2', 'TEST RD 2']]);
  assert.equal(previewColumns('nfl', []), null);
  assert.equal(previewColumns('nfl', [{ label: null, roundIndex: 1 }]), null);
});
