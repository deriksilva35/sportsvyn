// lib/leagues/leagueDelete.test.mjs - DELETE LEAGUE (owner) and LEAVE (member), on the real tables (DEV).
//   owner deletes -> league, members, invites, placements, events, rules gone; every ENTRY survives (bracket_entries,
//   contest_entries, a Run six) and the bracket stays on the Sportsvyn board; non-owner delete refused; a wrong name
//   refused (trimmed, case-sensitive); a fantasy league refused; a member's leave removes their membership and their
//   placements in THAT league only; a non-member leave refused; an owner cannot leave; a stale ?league= is a 404
//   (boardScope.missing / bracketBoard.missing) for a former member and for the owner.
// Season 2094 bracket contest + a Run contest (nfl, 2094); sentinel users and leagues removed in after(), which
// asserts its own teardown to ZERO.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { sql } = await import('../db.js');
const core = await import('./core.js');
const { deleteLeague } = await import('./leagueDelete.js');
const { leaveLeague } = await import('./members.js');
const { boardScope } = await import('./boardScope.js');
const { nameMatches, canDelete, canLeave } = await import('./leagueDeleteRules.js');
const { ensureBracketContest, bracketContest } = await import('../bracketGame/contest.js');
const { createBracket } = await import('../bracketGame/entries.js');
const { changePlacements, enterContest } = await import('../bracketGame/placements.js');
const { bracketBoard } = await import('../bracketGame/board.js');

const SEASON = 2094;
const NS = `leaguedel-${process.pid}-${Date.now()}`;
const now = Date.now();
const LOCK = new Date(now + 7 * 86_400_000).toISOString();
const BEFORE = new Date(now);
const ENV = { BRACKET_CFP: 'on' };
let contest; let runId; const U = {}; const leagues = [];
const o = () => ({ env: ENV, now: BEFORE, contest });
const mkUser = async (t) => (await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-${t}@example.invalid`}, ${`ld_${t}_${now % 1e6}`}) RETURNING id, handle`)[0];
const SETTINGS = { games: ['bracket'], span: 'season', scoring: 'total', format: 'table', dropWorst: false, maxMembers: 12, lateJoins: true };
async function mkLeague(owner, tag) {
  const r = await core.createLeague(owner.id, `LD ${tag} ${now % 1e5}`, SETTINGS);
  assert.equal(r.ok, true, r.reason);
  await sql`UPDATE player_leagues SET name = ${`LD ${tag} ${NS}`} WHERE id = ${r.leagueId}`;
  leagues.push(r.leagueId);
  return { ...r, name: `LD ${tag} ${NS}` };
}
const count = async (q) => Number((await q)[0].n);
const placed = async (entryId) => (await sql`SELECT COALESCE(league_id, 0) AS k FROM bracket_placements WHERE entry_id = ${entryId} ORDER BY 1`).map((r) => Number(r.k));
const gone = async (id) => (await sql`
  SELECT (SELECT count(*) FROM player_leagues WHERE id = ${id}) + (SELECT count(*) FROM league_members WHERE league_id = ${id})
       + (SELECT count(*) FROM league_invites WHERE league_id = ${id}) + (SELECT count(*) FROM league_events WHERE league_id = ${id})
       + (SELECT count(*) FROM bracket_placements WHERE league_id = ${id}) + (SELECT count(*) FROM player_league_games WHERE league_id = ${id})
       + (SELECT count(*) FROM league_bracket_settings WHERE league_id = ${id}) AS n`)[0].n;

before(async () => {
  const teams = await sql`SELECT t.id, t.abbreviation, t.name FROM teams t JOIN leagues l ON l.id = t.league_id AND l.slug = 'cfb' ORDER BY t.id LIMIT 12`;
  assert.equal(teams.length, 12);
  const seeds = teams.map((t, i) => ({ teamId: t.id, seed: i + 1, abbr: t.abbreviation, name: t.name, colors: null }));
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;   // a killed earlier run
  await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE, fileHouse: false });
  contest = await bracketContest('cfb', SEASON);
  for (const t of ['own', 'mem', 'oth', 'out']) U[t] = await mkUser(t);
  await sql`DELETE FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${SEASON}`;
  [{ id: runId }] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, settled, meta)
    VALUES ('run', 'nfl', ${SEASON}, 1, '[]'::jsonb, '2094-01-01T00:00:00Z', '2094-01-02T00:00:00Z', '2094-01-20T00:00:00Z', true, '{}'::jsonb) RETURNING id`;
});

after(async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;
  await sql`DELETE FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${SEASON}`;   // entries cascade
  for (const id of leagues) {
    await sql`DELETE FROM league_invites WHERE league_id = ${id}`;
    await sql`DELETE FROM league_events WHERE league_id = ${id}`;
    await sql`DELETE FROM league_members WHERE league_id = ${id}`;
    await sql`DELETE FROM player_league_games WHERE league_id = ${id}`;
    await sql`DELETE FROM player_leagues WHERE id = ${id}`;
  }
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM contests WHERE season_year = ${SEASON} AND game_type IN ('bracket', 'run'))
         + (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM player_leagues WHERE name LIKE ${`%${NS}%`}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('PURE: the name rule is trimmed and case-sensitive; delete is the owner of a games league; leave is a non-owner member', () => {
  assert.equal(nameMatches('  Sunday Crew ', 'Sunday Crew'), true);
  assert.equal(nameMatches('sunday crew', 'Sunday Crew'), false);
  assert.equal(nameMatches('', ''), false);
  assert.equal(nameMatches(null, 'x'), false);
  assert.equal(canDelete({ isOwner: true, kind: 'games' }), true);
  assert.equal(canDelete({ isOwner: true, kind: 'fantasy' }), false);
  assert.equal(canDelete({ isOwner: false, kind: 'games' }), false);
  assert.equal(canLeave({ isOwner: false, isMember: true }), true);
  assert.equal(canLeave({ isOwner: true, isMember: true }), false);
  assert.equal(canLeave({ isOwner: false, isMember: false }), false);
});

test('OWNER DELETES: the league and all that hangs off it go; every entry stays and still counts on the Sportsvyn board', async () => {
  const L = await mkLeague(U.own, 'doomed');
  for (const u of [U.mem, U.oth]) assert.equal((await core.joinLeague(u.id, L.joinCode)).ok, true);
  await sql`INSERT INTO league_invites (league_id, user_id, kind) VALUES (${L.leagueId}, ${U.out.id}, 'nudge')`;
  // owner's and mem's brackets: each placed in the Sportsvyn contest AND the league
  const a = await enterContest(U.own.id, { leagueId: null, name: 'Own' }, o());
  const b = await enterContest(U.mem.id, { leagueId: null, name: 'Mem' }, o());
  assert.equal((await changePlacements(U.own.id, a.entryId, { add: [L.leagueId] }, o())).ok, true);
  assert.equal((await changePlacements(U.mem.id, b.entryId, { add: [L.leagueId] }, o())).ok, true);
  await sql`INSERT INTO league_bracket_settings (league_id, contest_id) VALUES (${L.leagueId}, ${contest.id}) ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup, score, base_score, meta) VALUES (${runId}, ${U.mem.id}, '{}'::jsonb, 12, 12, '{}'::jsonb)`;
  const svBefore = (await bracketBoard(U.out.id, contest, { now: BEFORE, results: {} })).rows.length;
  assert.deepEqual(await placed(a.entryId), [0, L.leagueId]);
  assert.ok(await count(sql`SELECT count(*) AS n FROM league_events WHERE league_id = ${L.leagueId}`) >= 1, 'joins were logged');
  const entriesBefore = await count(sql`SELECT count(*) AS n FROM bracket_entries WHERE contest_id = ${contest.id}`);
  const ceBefore = await count(sql`SELECT count(*) AS n FROM contest_entries WHERE user_id = ANY(${[U.own.id, U.mem.id]})`);

  // refused first: a member, a stranger, a wrong name, a lower-cased name
  assert.equal((await deleteLeague(U.mem.id, L.leagueId, L.name)).code, 'not_owner');
  assert.equal((await deleteLeague(U.out.id, L.leagueId, L.name)).code, 'not_owner');
  assert.equal((await deleteLeague(U.own.id, L.leagueId, 'nope')).code, 'name_mismatch');
  assert.equal((await deleteLeague(U.own.id, L.leagueId, L.name.toLowerCase())).code, 'name_mismatch');
  assert.equal((await deleteLeague(U.own.id, L.leagueId, '')).code, 'name_mismatch');
  assert.equal((await deleteLeague(U.own.id, 99999999, L.name)).code, 'not_owner');
  assert.equal(await count(sql`SELECT count(*) AS n FROM player_leagues WHERE id = ${L.leagueId}`), 1, 'every refusal left the league');

  // the stale-link read BEFORE: a member sees the board
  assert.equal((await boardScope(U.mem.id, String(L.leagueId), { game: 'bracket', sport: 'cfb' })).missing, false);

  assert.deepEqual(await deleteLeague(U.own.id, L.leagueId, `  ${L.name} `), { ok: true }, 'trimmed exact name deletes');
  assert.equal(Number(await gone(L.leagueId)), 0, 'league, members, invites, events, placements, rules, games all gone');
  // entries untouched
  assert.equal(await count(sql`SELECT count(*) AS n FROM bracket_entries WHERE contest_id = ${contest.id}`), entriesBefore);
  assert.equal(await count(sql`SELECT count(*) AS n FROM contest_entries WHERE user_id = ANY(${[U.own.id, U.mem.id]})`), ceBefore);
  assert.equal(await count(sql`SELECT count(*) AS n FROM contest_entries WHERE contest_id = ${runId}`), 1, 'the Run six stays');
  assert.deepEqual(await placed(a.entryId), [0], 'still placed in the Sportsvyn contest');
  assert.deepEqual(await placed(b.entryId), [0]);
  assert.equal((await bracketBoard(U.out.id, contest, { now: BEFORE, results: {} })).rows.length, svBefore, 'the Sportsvyn board is unchanged');
  // a stale ?league= is a 404 for a former member and for the owner
  for (const u of [U.mem, U.own]) {
    assert.equal((await boardScope(u.id, String(L.leagueId), { game: 'bracket', sport: 'cfb' })).missing, true);
    assert.equal((await bracketBoard(u.id, contest, { leagueId: String(L.leagueId), now: BEFORE, results: {} })).missing, true);
  }
  assert.equal((await core.leagueDetail(L.leagueId, U.own.id).catch(() => null)) ?? null, null, 'the league home has nothing to show');
});

test('LEAVE: a member loses their membership and their placements in THAT league only; a non-member and the owner are refused', async () => {
  const L1 = await mkLeague(U.own, 'one');
  const L2 = await mkLeague(U.own, 'two');
  for (const L of [L1, L2]) { assert.equal((await core.joinLeague(U.mem.id, L.joinCode)).ok, true); assert.equal((await core.joinLeague(U.oth.id, L.joinCode)).ok, true); }
  const m = await enterContest(U.mem.id, { leagueId: null, name: 'M' }, o());
  const x = await enterContest(U.oth.id, { leagueId: null, name: 'X' }, o());
  for (const L of [L1, L2]) {
    assert.equal((await changePlacements(U.mem.id, m.entryId, { add: [L.leagueId] }, o())).ok, true);
    assert.equal((await changePlacements(U.oth.id, x.entryId, { add: [L.leagueId] }, o())).ok, true);
  }
  assert.equal((await leaveLeague(U.out.id, L1.leagueId)).code, 'not_member');
  assert.equal((await leaveLeague(U.own.id, L1.leagueId)).code, 'owner_cannot_leave');
  assert.equal(await count(sql`SELECT count(*) AS n FROM league_members WHERE league_id = ${L1.leagueId} AND user_id = ${U.own.id}`), 1, 'the owner is still in');
  assert.deepEqual(await leaveLeague(U.mem.id, L1.leagueId), { ok: true });
  assert.equal(await count(sql`SELECT count(*) AS n FROM league_members WHERE league_id = ${L1.leagueId} AND user_id = ${U.mem.id}`), 0);
  assert.deepEqual(await placed(m.entryId), [0, L2.leagueId], 'placed in the other league and the Sportsvyn contest still');
  assert.deepEqual(await placed(x.entryId), [0, L1.leagueId, L2.leagueId].sort((p, q) => p - q), 'nobody else is touched');
  assert.equal(await count(sql`SELECT count(*) AS n FROM bracket_entries WHERE id = ${m.entryId}`), 1, 'the bracket itself stays');
  assert.equal((await leaveLeague(U.mem.id, L1.leagueId)).code, 'not_member', 'a second leave is a non-member refusal');
  assert.equal((await boardScope(U.mem.id, String(L1.leagueId), { game: 'bracket', sport: 'cfb' })).missing, true, 'and its board is a 404 for them');
});

test('FANTASY: a kind=fantasy league is never deletable from the app, even by its owner with the right name', async () => {
  const L = await mkLeague(U.own, 'keeper');
  await sql`UPDATE player_leagues SET kind = 'fantasy' WHERE id = ${L.leagueId}`;
  const r = await deleteLeague(U.own.id, L.leagueId, L.name);
  assert.deepEqual([r.ok, r.code], [false, 'fantasy']);
  assert.equal(await count(sql`SELECT count(*) AS n FROM player_leagues WHERE id = ${L.leagueId}`), 1);
});
