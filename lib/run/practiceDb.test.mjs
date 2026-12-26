// lib/run/practiceDb.test.mjs - NFL PRACTICE END TO END against DEV (Derik, 26 Dec): a NON-ADMIN signed-in reader,
// with RUN_NFL on (production's setting), goes door -> Sportsvyn join -> pick -> six saved in a NAMED-set preview round,
// through the same lib functions the actions call (app/actions/runCfp.js door / sportsvynRefusal / enterRunContestAction
// / saveCfpPickAction). Also: a Run league's open games offer the practice round, and the round mints nothing.
//
// Sentinel season 2097, sentinel users / players / matches / league under this run's mark; after() removes them and
// asserts it. NOTHING is created on PROD.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureMark } from '../testing/fixtureMark.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
(function loadEnv(p) {
  let t; try { t = readFileSync(p, 'utf8'); } catch { return; }
  for (const line of t.split('\n')) {
    const s = line.trim(); if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('='); if (eq < 0) continue;
    const k = s.slice(0, eq).trim();
    let v = s.slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
})(path.join(REPO, '.env.local'));

const { sql } = await import('../db.js');
const { ensureRunPreviewDay } = await import('./preview.js');
const { saveRunPick } = await import('./entry.js');
const { cfpEntryAllowed } = await import('./cfp.js');
const { cfpAccess } = await import('./cfpView.js');
const { inSportsvyn, enterSportsvyn, joinFirstOn } = await import('./leagueSixes.js');
const { isPracticeRound } = await import('./practice.js');
const { openGames } = await import('../leagues/openGames.js');
const { isEligibleContest } = await import('../coins/rules.js');
const { isAdminUser } = await import('../admin/gate.js');

const MARK = fixtureMark('nflpractice');
const SLUG = `nflprac-${MARK.run}`;
const SEASON = 2097;
const PROD_ENV = { RUN_NFL: 'on' };   // production: RUN_NFL on, RUN_NFL_LOBBY off, no admin

let league; let teams = []; const matchIds = []; const nflPlayers = []; const players = []; const users = [];
let contestId; let contest;
const bdlId = (k) => 910_000_000 + (process.pid % 90_000) * 10 + k;

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'nfl'`;
  teams = (await sql`SELECT id FROM teams WHERE league_id = ${league} ORDER BY id LIMIT 2`).map((r) => r.id);
  const [m] = await sql`
    INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase, week, home_team_id, away_team_id)
    VALUES (${league}, ${`${SLUG}-g`}, '2097-12-13T18:00:00Z', 'scheduled', ${SEASON}, 'REG', 17, ${teams[0]}, ${teams[1]}) RETURNING id`;
  matchIds.push(m.id);
  const [np] = await sql`
    INSERT INTO nfl_players (bdl_player_id, full_name, normalized_name, position, team_id)
    VALUES (${bdlId(0)}, 'nflprac qb', 'nflprac qb', 'QB', ${teams[0]}) RETURNING id`;
  nflPlayers.push(np.id);
  const [p] = await sql`
    INSERT INTO players (slug, full_name, position, external_ids)
    VALUES (${`${SLUG}-qb`}, 'Nflprac QB', 'QB', ${JSON.stringify({ bdl_player_id: String(bdlId(0)) })}::jsonb) RETURNING id`;
  players.push(p.id);
  const [u] = await sql`INSERT INTO users (email, handle) VALUES (${MARK.email('a')}, ${MARK.handle('a')}) RETURNING id`;
  users.push(u.id);
  const r = await ensureRunPreviewDay({ sport: 'nfl', season: SEASON, day: '2097-12-13', matchIds, label: 'TEST WK 17', previewSet: 'nfl-wk', fileHouse: false });
  assert.equal(r.created, true, JSON.stringify(r));
  contestId = r.id;
  [contest] = await sql`SELECT id, sport, season_year, week, puzzle_date, board, meta, opens_at, locks_at, settled FROM contests WHERE id = ${contestId}`;
});

after(async () => {
  await sql`DELETE FROM contest_entries WHERE contest_id = ${contestId ?? 0}`;
  await sql`DELETE FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${SEASON}`;
  await sql`DELETE FROM matches WHERE id = ANY(${matchIds})`;
  await sql`DELETE FROM nfl_players WHERE id = ANY(${nflPlayers})`;
  await sql`DELETE FROM players WHERE id = ANY(${players})`;
  await sql`DELETE FROM users WHERE id = ANY(${users})`;
  const [left] = await sql`
    SELECT (SELECT count(*)::int FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${SEASON}) AS contests,
           (SELECT count(*)::int FROM contest_entries WHERE user_id = ANY(${users})) AS entries,
           (SELECT count(*)::int FROM matches WHERE id = ANY(${matchIds})) AS matches,
           (SELECT count(*)::int FROM nfl_players WHERE id = ANY(${nflPlayers})) AS nfl_players,
           (SELECT count(*)::int FROM players WHERE id = ANY(${players})) AS players,
           (SELECT count(*)::int FROM users WHERE id = ANY(${users})) AS users`;
  assert.deepEqual(left, { contests: 0, entries: 0, matches: 0, nfl_players: 0, players: 0, users: 0 }, 'teardown removed every fixture');
});

test('THE FIXTURE IS A NAMED PREVIEW ROUND and mints nothing', () => {
  assert.equal(contest.meta.preview, true);
  assert.equal(contest.meta.preview_set, 'nfl-wk');
  assert.equal(isPracticeRound(contest), true);
  assert.equal(isEligibleContest({ ...contest, game_type: 'run' }), false);
});

test('A NON-ADMIN signed-in reader: door open -> join the Sportsvyn contest -> pick -> six saved', async () => {
  const uid = users[0];
  assert.equal(isAdminUser(uid), false, 'the sentinel is not an admin');
  assert.equal(await joinFirstOn('nfl'), true, 'join-first is on for the NFL');
  // the door (cfpEntryAllowed): RUN_NFL on, no admin, no house -> let in
  assert.deepEqual(await cfpEntryAllowed(uid, contestId, { env: PROD_ENV }), { ok: true, sport: 'nfl' });
  assert.equal(cfpAccess({ env: PROD_ENV, userId: uid, isHouse: false, contest }).enter, true);
  assert.equal(cfpAccess({ env: PROD_ENV, userId: null, isHouse: false, contest }).view, true, 'anyone may look');
  // before the join: the action's own sportsvynRefusal says not_in_sportsvyn
  assert.equal(await inSportsvyn(uid, contest), false);
  // the join step (enterRunContestAction -> enterSportsvyn)
  assert.deepEqual(await enterSportsvyn(uid, contestId), { ok: true });
  assert.equal(await inSportsvyn(uid, contest), true);
  // the pick (saveCfpPickAction -> saveRunPick)
  const r = await saveRunPick(uid, contestId, 'qb', { playerId: String(players[0]), teamId: teams[0], kind: 'QB', position: 'QB', name: 'Nflprac QB', team: 'T' }, { leagueId: null });
  assert.equal(r.ok, true, JSON.stringify(r));
  const [e] = await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${contestId} AND user_id = ${uid}`;
  assert.equal(e.lineup.qb.playerId, String(players[0]), 'the six holds the pick');
});

test('A RUN LEAGUE\'S HOME offers the open practice round (openGames reads it)', async () => {
  const { sql: _s } = await import('../db.js');
  // the fixture is in 2097 and opens now: it is the soonest NFL lock only if DEV holds no nearer open round, so ask for ours
  const rows = await _s`SELECT id FROM contests WHERE id = ${contestId} AND NOT settled AND locks_at > now()
    AND (NOT COALESCE((meta->>'preview')::boolean, false) OR COALESCE(meta->>'preview_set', '') <> '')`;
  assert.equal(rows.length, 1, 'the SQL filter admits a named preview round');
  const games = await openGames({ now: new Date(), flagOn: () => true });
  assert.ok(games.every((g) => g.sport === 'cfb' || g.sport === 'nfl'));
  const nfl = games.find((g) => g.sport === 'nfl');
  assert.ok(nfl, 'an NFL open game is offered');
});
