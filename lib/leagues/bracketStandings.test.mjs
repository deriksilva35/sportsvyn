// lib/leagues/bracketStandings.test.mjs - the league HOME's bracket standings are the league BOARD's (join-first):
// a bracket placed only in the league counts, scored with the league's rules; a Sportsvyn-only bracket does not;
// home and board rank identically. DEV, season 2094 (no real game uses it); sentinels removed in after().
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { sql } = await import('../db.js');
const core = await import('./core.js');
const { loadLeagueResults } = await import('./results.js');
const { ensureBracketContest, bracketContest } = await import('../bracketGame/contest.js');
const { saveBracketEntry } = await import('../bracketGame/save.js');
const { createBracket } = await import('../bracketGame/entries.js');
const { enterContest, changePlacements } = await import('../bracketGame/placements.js');
const { setLeagueRules } = await import('../bracketGame/leagueRules.js');
const { bracketBoard } = await import('../bracketGame/board.js');
const { chalkBracket } = await import('../house/pickBracket.js');

const SEASON = 2094;
const NS = `bstand-${Date.now()}`;
const now = Date.now();
const LOCK = new Date(now + 7 * 86_400_000).toISOString();
const BEFORE = new Date(now);
const AFTER = new Date(now + 8 * 86_400_000);
let contest; let teams; let leagueId; const U = {};
const o = () => ({ env: { BRACKET_CFP: 'on' }, now: BEFORE, contest });
const mkUser = async (tag) => (await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-${tag}@example.invalid`}, ${`bs_${tag}_${now % 1e6}`}) RETURNING id`)[0];

before(async () => {
  teams = await sql`SELECT t.id, t.abbreviation, t.name FROM teams t JOIN leagues l ON l.id = t.league_id AND l.slug = 'cfb' ORDER BY t.id LIMIT 12`;
  const seeds = teams.map((t, i) => ({ teamId: t.id, seed: i + 1, abbr: t.abbreviation, name: t.name, colors: null }));
  await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE, fileHouse: false });
  contest = await bracketContest('cfb', SEASON);
  for (const t of ['ann', 'ben']) U[t] = await mkUser(t);
  const r = await core.createLeague(U.ann.id, `BS ${now % 1e5}`, { games: ['bracket'], span: 'season', scoring: 'total', format: 'table', dropWorst: false, maxMembers: 12, lateJoins: true });
  assert.equal(r.ok, true, r.reason);
  leagueId = r.leagueId;
  await sql`UPDATE player_leagues SET name = ${`BS ${NS}`} WHERE id = ${leagueId}`;
  assert.equal((await core.joinLeague(U.ben.id, r.joinCode)).ok, true);
});

after(async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;
  await sql`DELETE FROM league_events WHERE league_id = ${leagueId}`;
  await sql`DELETE FROM league_members WHERE league_id = ${leagueId}`;
  await sql`DELETE FROM player_league_games WHERE league_id = ${leagueId}`;
  await sql`DELETE FROM player_leagues WHERE id = ${leagueId}`;
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON})
         + (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM player_leagues WHERE name LIKE ${`%${NS}%`}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('league home bracket standings = the league board: league-only counts with league rules, Sportsvyn-only does not', async () => {
  const chalk = chalkBracket(contest.shape, contest.field).picks;
  // ann: a league-only bracket, complete. ben: a Sportsvyn-only bracket.
  const a = await createBracket(U.ann.id, 'Chalk', o());
  assert.equal((await saveBracketEntry(U.ann.id, { picks: chalk, tiebreak: { champ: 31, opp: 24 }, entryId: a.id }, o())).ok, true);
  assert.equal((await changePlacements(U.ann.id, a.id, { add: [leagueId], remove: ['sv'] }, o())).ok, true);
  const b = await createBracket(U.ben.id, 'Chalk', o());
  assert.equal((await saveBracketEntry(U.ben.id, { picks: chalk, tiebreak: { champ: 30, opp: 20 }, entryId: b.id }, o())).ok, true);
  assert.equal((await enterContest(U.ben.id, { leagueId: null, entryId: b.id }, o())).ok, true);
  // the league scores a right pick 1 (flat); Sportsvyn standard would pay 10
  assert.equal((await setLeagueRules(U.ann.id, leagueId, { maxEntries: 1, preset: 'flat', tiebreak: 'title' }, o())).ok, true);

  // one finished first-round game: seed 5 beat seed 12 (the chalk bracket picks 5)
  const res = { 'R1-5v12': { winner: teams[4].id, loser: teams[11].id, final: true, champPts: 30, oppPts: 20 } };
  const lg = { id: leagueId, name: `BS ${NS}`, starts_at: null, span: 'season', games: ['bracket'], gameRows: [{ game_type: 'bracket', sport: 'cfb' }] };
  const home = await loadLeagueResults(lg, [U.ann.id, U.ben.id], { now: AFTER, bracketRes: res });
  const rows = home.results.filter((r) => r.game === 'bracket');
  assert.deepEqual(rows.map((r) => r.userId), [U.ann.id], 'only the bracket placed in this league shows; the Sportsvyn-only one does not');
  assert.equal(rows[0].score, 1, 'scored with the LEAGUE rules (flat 1), not the Sportsvyn 10');

  // the league board says the same: same brackets, same points, same order
  const sc = { leagues: [], picked: { id: leagueId, name: lg.name }, memberIds: [U.ann.id, U.ben.id].sort((x, y) => x - y) };
  const board = await bracketBoard(null, contest, { leagueId, now: AFTER, results: res, scope: sc });
  assert.deepEqual(board.rows.map((r) => [r.userId, r.points]), rows.map((r) => [r.userId, r.score]));
  assert.deepEqual(home.results.sort((x, y) => y.score - x.score).map((r) => r.userId), board.rows.map((r) => r.userId));
});
