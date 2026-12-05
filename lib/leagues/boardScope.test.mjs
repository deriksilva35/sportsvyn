// lib/leagues/boardScope.test.mjs - LEAGUE vs CREW on the real read, DEV.
//
// A CFP-only member (in a CFB Run league, an NFL Run league and a Daily crew) sees, on the
// CFP board (run, cfb): the CFB league and the crew, never the NFL league; asking for the
// NFL league's id there is `missing` (the page 404s). A non-member and a signed-out reader
// asking for any id are `missing` too. myLeagues reads scope through to_jsonb, so this runs
// the same with or without migration 157.
//
// Fixture: sentinel users (@example.invalid) and three leagues, all removed and asserted
// gone in after().
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const core = await import('./core.js');
const { boardScope, leaguesForBoard } = await import('./boardScope.js');
const { sql } = await import('../db.js');

const NS = `boardscope-${process.pid}-${Date.now()}`;
let member; let outsider; let cfb; let nfl; let crew;

before(async () => {
  [member] = await sql`INSERT INTO users (email) VALUES (${`${NS}-m@example.invalid`}) RETURNING id`;
  [outsider] = await sql`INSERT INTO users (email) VALUES (${`${NS}-o@example.invalid`}) RETURNING id`;
  cfb = await core.createRunLeague(member.id, `Test cfb ${NS}`.slice(0, 40), { sport: 'cfb', season: 2026 });
  nfl = await core.createRunLeague(member.id, `Test nfl ${NS}`.slice(0, 40), { sport: 'nfl', season: 2026 });
  crew = await core.createLeague(member.id, `Test crew ${NS}`.slice(0, 40), {
    games: ['daily'], span: 'season', scoring: 'rank', format: 'table', maxMembers: 12, lateJoins: true,
  }, { anchors: { nfl: { season: 1999, week: 97, at: '1999-01-01T00:00:00Z' } }, survivor: false });
  for (const r of [cfb, nfl, crew]) assert.equal(r.ok, true, r.reason);
  // 157 is applied on DEV (CI reads DEV); createLeague does not write scope yet (the create toggle is part 2).
  await sql`UPDATE player_leagues SET scope = 'crew' WHERE id = ${crew.leagueId}`;
});

after(async () => {
  const ids = [cfb?.leagueId, nfl?.leagueId, crew?.leagueId].filter(Boolean);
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

test('myLeagues carries scope (null or stored) and the (game, sport) rows', async () => {
  const mine = await core.myLeagues(member.id);
  const nf = mine.find((l) => l.id === nfl.leagueId);
  assert.deepEqual(nf.gameRows, [{ game_type: 'run', sport: 'nfl' }]);
  assert.deepEqual(nf.games, ['run']);
  assert.ok('scope' in nf, 'scope is selected (to_jsonb, so it works before 157 too)');
});

test('the CFP board (run, cfb): the CFB league and the crew, never the NFL league', async () => {
  const leagues = await leaguesForBoard(member.id, 'run', 'cfb');
  assert.deepEqual(leagues.map((l) => l.id).sort(), [cfb.leagueId, crew.leagueId].sort());
  const scope = await boardScope(member.id, String(cfb.leagueId), { game: 'run', sport: 'cfb' });
  assert.equal(scope.picked?.id, cfb.leagueId);
  assert.equal(scope.missing, false);
  assert.deepEqual(scope.memberIds, [member.id]);
});

test('?league=<the NFL league> on the CFP board is not found - for its own member', async () => {
  const scope = await boardScope(member.id, String(nfl.leagueId), { game: 'run', sport: 'cfb' });
  assert.equal(scope.missing, true);
  assert.equal(scope.picked, null);
  assert.equal(scope.memberIds, null);
  const onNfl = await boardScope(member.id, String(nfl.leagueId), { game: 'run', sport: 'nfl' });
  assert.equal(onNfl.picked?.id, nfl.leagueId, 'and found on its own board');
});

test('a crew is on every board (Run MLB, Pick\'em, October, Weekly) for its member', async () => {
  for (const [g, s] of [['run', 'mlb'], ['pickem', 'nfl'], ['october', 'mlb'], ['weekly', 'nfl'], ['draft', 'nfl']]) {
    const scope = await boardScope(member.id, String(crew.leagueId), { game: g, sport: s });
    assert.equal(scope.picked?.id, crew.leagueId, `${g}:${s}`);
  }
});

test('a NON-MEMBER and a SIGNED-OUT reader are not found, for every league id', async () => {
  for (const l of [cfb, nfl, crew]) {
    assert.equal((await boardScope(outsider.id, String(l.leagueId), { game: 'run', sport: 'cfb' })).missing, true);
    assert.equal((await boardScope(null, String(l.leagueId), { game: 'run', sport: 'cfb' })).missing, true);
  }
  assert.equal((await boardScope(outsider.id, '99999999', { game: 'run', sport: 'cfb' })).missing, true, 'no such league');
});

test('no ?league= is the national board, not an error', async () => {
  const s = await boardScope(outsider.id, null, { game: 'run', sport: 'cfb' });
  assert.equal(s.missing, false);
  assert.equal(s.memberIds, null);
  await assert.rejects(() => boardScope(member.id, null, {}), /needs the board/);
});
