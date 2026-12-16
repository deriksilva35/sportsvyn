// lib/run/nflRunDb.test.mjs - The Run · NFL against DEV: the TEST round Derik runs in December.
//
// A MULTI-DAY SET OF REGULAR-SEASON GAMES AS A PREVIEW ROUND (the "NFL TEST round": Thu to Mon, label
// "TEST"), through ensureRunPreviewDay({ sport: 'nfl', matchIds, label }), then:
//   - the board, the lock (the earliest kickoff) and the void cutoff (the LAST kickoff + 18 h)
//   - the pool (nflPool): players reached through the shared BDL id, ppg from our NFL box rows
//   - the live reader: a box row maps nfl_players -> players; one with no players row is dropped, counted
//   - a pick through the engine's own door (saveRunPick), the burn
//   - the SETTLE: refused until every game is final AND has box rows, then PPR from the box rows -
//     and the number equals what the Weekly's scorer gives the same rows
//   - the sports never mix: the NFL round is not the CFP's, and baseball sees none of it
//
// Sentinel season 2095, sentinel users / players / matches under this run's mark; after() removes them
// and asserts it. NOTHING is created on PROD (this file never reads PROD_DATABASE_URL).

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
const { currentRunRound, settledRounds } = await import('./create.js');
const { settleRunRound } = await import('./settle.js');
const { saveRunPick, runView } = await import('./entry.js');
const { poolFor, usedPlayers } = await import('./pool.js');
const { readRoundLinesDetailed, statsReady } = await import('./lines.js');
const { fantasyPoints } = await import('../fantasy/scoring.js');
const { toStatLine } = await import('../fantasy/playerStats.js');
const { poolWithScores } = await import('../weekly/settle.js');
const { runBoard } = await import('./board.js');

const MARK = fixtureMark('runnfl');
const SLUG = `runnfl-test-${MARK.run}`;
const SEASON = 2095;
const DAY = '2095-12-10';
const LABEL = 'TEST';

let league = null;
let teams = [];                 // six NFL team ids
const matchIds = [];            // history (1) + the round's three games
let history = null;
const nflPlayers = [];          // nfl_players ids
const players = [];             // players ids
const users = [];
let contestId = null;

const bdlId = (k) => 900_000_000 + (process.pid % 90_000) * 10 + k;
const ET = (iso) => new Date(iso).toISOString();

async function wipe() {
  if (!league) return;
  for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${SEASON}`) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${c.id}`;
    await sql`DELETE FROM contests WHERE id = ${c.id}`;
  }
  await sql`DELETE FROM nfl_player_game_stats WHERE match_id IN (SELECT id FROM matches WHERE league_id = ${league} AND season_year = ${SEASON})`;
  await sql`DELETE FROM matches WHERE league_id = ${league} AND season_year = ${SEASON}`;
  await sql`DELETE FROM nfl_players WHERE full_name LIKE 'runnfl-test %' AND created_at < now() - interval '1 hour'`;
  await sql`DELETE FROM players WHERE slug LIKE 'runnfl-test-%' AND created_at < now() - interval '1 hour'`;
  await sql`DELETE FROM users WHERE email LIKE ${MARK.staleLike} AND created_at < now() - interval '1 hour'`;
}

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'nfl'`;
  await wipe();
  teams = (await sql`SELECT id FROM teams WHERE league_id = ${league} ORDER BY id LIMIT 6`).map((r) => r.id);
  assert.equal(teams.length, 6, 'DEV holds six nfl clubs');
  const mk = async (tag, kick, home, away, status = 'scheduled', phase = 'REG') => {
    const [m] = await sql`
      INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase, week, home_team_id, away_team_id)
      VALUES (${league}, ${`${SLUG}-${tag}`}, ${ET(kick)}, ${status}, ${SEASON}, ${phase}, 14, ${home}, ${away})
      RETURNING id`;
    matchIds.push(m.id);
    return m.id;
  };
  // HISTORY: a final earlier in the season, so the pool has a ppg to read
  history = await mk('hist', '2095-11-20T18:00:00Z', teams[0], teams[2], 'final');
  // THE TEST ROUND: Thu, Sun, Mon - three kickoffs on three ET days
  await mk('thu', '2095-12-11T01:15:00Z', teams[0], teams[1]);   // Thu 8:15 PM ET, Dec 10
  await mk('sun', '2095-12-13T18:00:00Z', teams[2], teams[3]);   // Sun Dec 13
  await mk('mon', '2095-12-15T01:15:00Z', teams[4], teams[5]);   // Mon 8:15 PM ET, Dec 14
  // identities: players.id <- external_ids.bdl_player_id = nfl_players.bdl_player_id
  const ident = [
    ['qb', 'QB', teams[0]],   // 0: QB on T0 (Thu)
    ['wr', 'WR', teams[2]],   // 1: WR on T2 (Sun)
    ['wr2', 'WR', teams[4]],  // 2: WR on T4 (Mon)
    ['rb', 'RB', teams[1]],   // 3: RB on T1 (Thu, never picked)
  ];
  for (const [i, [tag, pos, team]] of ident.entries()) {
    const [np] = await sql`
      INSERT INTO nfl_players (bdl_player_id, full_name, normalized_name, position, team_id)
      VALUES (${bdlId(i)}, ${`runnfl-test ${tag}`}, ${`runnfl-test ${tag}`}, ${pos}, ${team}) RETURNING id`;
    nflPlayers.push(np.id);
    const [p] = await sql`
      INSERT INTO players (slug, full_name, position, external_ids)
      VALUES (${`${SLUG}-${tag}`}, ${`Runnfl Test ${tag}`}, ${pos}, ${JSON.stringify({ bdl_player_id: String(bdlId(i)) })}::jsonb)
      RETURNING id`;
    players.push(p.id);
  }
  // an NFL identity with NO players row: his box row must be dropped and counted
  const [orphan] = await sql`
    INSERT INTO nfl_players (bdl_player_id, full_name, normalized_name, position, team_id)
    VALUES (${bdlId(9)}, 'runnfl-test orphan', 'runnfl-test orphan', 'WR', ${teams[0]}) RETURNING id`;
  nflPlayers.push(orphan.id);
  for (const tag of ['a', 'b']) {
    const [u] = await sql`INSERT INTO users (email, handle) VALUES (${MARK.email(tag)}, ${MARK.handle(tag)}) RETURNING id`;
    users.push(u.id);
  }
  // history stats: the QB 300 yds 2 TD, the WR 8 rec 100 yds, the RB 100 rush yds
  await sql`
    INSERT INTO nfl_player_game_stats (match_id, nfl_player_id, team_id, pass_cmp, pass_att, pass_yds, pass_td, rush_att, rush_yds, rec, rec_yds, rec_td)
    VALUES (${history}, ${nflPlayers[0]}, ${teams[0]}, 25, 35, 300, 2, 3, 10, NULL, NULL, NULL),
           (${history}, ${nflPlayers[1]}, ${teams[2]}, NULL, NULL, NULL, NULL, NULL, NULL, 8, 100, 0),
           (${history}, ${nflPlayers[3]}, ${teams[0]}, NULL, NULL, NULL, NULL, 20, 100, 2, 11, 0)`;
});

after(async () => {
  for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${SEASON}`) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${c.id}`;
    await sql`DELETE FROM contests WHERE id = ${c.id}`;
  }
  await sql`DELETE FROM nfl_player_game_stats WHERE match_id = ANY(${matchIds})`;
  await sql`DELETE FROM matches WHERE id = ANY(${matchIds})`;
  await sql`DELETE FROM nfl_players WHERE id = ANY(${nflPlayers})`;
  await sql`DELETE FROM players WHERE id = ANY(${players})`;
  await sql`DELETE FROM users WHERE id = ANY(${users})`;
  const [left] = await sql`
    SELECT (SELECT count(*)::int FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${SEASON}) AS contests,
           (SELECT count(*)::int FROM matches WHERE id = ANY(${matchIds})) AS matches,
           (SELECT count(*)::int FROM nfl_players WHERE id = ANY(${nflPlayers})) AS nfl_players,
           (SELECT count(*)::int FROM players WHERE id = ANY(${players})) AS players,
           (SELECT count(*)::int FROM users WHERE id = ANY(${users})) AS users`;
  assert.deepEqual(left, { contests: 0, matches: 0, nfl_players: 0, players: 0, users: 0 }, 'teardown removed every fixture');
});

test('THE TEST ROUND: a multi-day set of regular-season games becomes one NFL preview round, labelled TEST', async () => {
  const r = await ensureRunPreviewDay({ sport: 'nfl', season: SEASON, day: DAY, matchIds: matchIds.slice(1), label: LABEL, fileHouse: false });
  assert.equal(r.created, true, JSON.stringify(r));
  contestId = r.id;
  const [c] = await sql`SELECT id, sport, game_type, season_year, week, puzzle_date, board, meta, locks_at, settles_at FROM contests WHERE id = ${contestId}`;
  assert.equal(c.sport, 'nfl');
  assert.equal(c.meta.preview, true);
  assert.equal(c.meta.label, LABEL);
  assert.equal(c.meta.round, 'wild_card');
  assert.deepEqual([...c.meta.matchIds].sort((a, b) => a - b), matchIds.slice(1).sort((a, b) => a - b));
  assert.equal(c.week, null, 'a preview is date-keyed, so it never takes a real round\'s key');
  assert.equal(c.board.length, 6, 'six clubs, one tile each');
  assert.ok(c.board.every((x) => x.bye === false && x.seed === null), 'no byes, no seeds in a preview');
  // the lock is the EARLIEST kickoff; the void cutoff counts from the LAST (football), +18 h
  assert.equal(new Date(c.locks_at).toISOString(), '2095-12-11T01:15:00.000Z');
  assert.equal(new Date(c.settles_at).toISOString(), new Date(Date.parse('2095-12-15T01:15:00Z') + 18 * 3_600_000).toISOString());
  // idempotent on (game_type, sport, puzzle_date)
  const again = await ensureRunPreviewDay({ sport: 'nfl', season: SEASON, day: DAY, matchIds: matchIds.slice(1), label: LABEL, fileHouse: false });
  assert.deepEqual([again.created, again.id], [false, contestId]);
});

test('THE SPORTS NEVER MIX: the round is NFL\'s alone', async () => {
  const [{ n }] = await sql`SELECT count(*)::int n FROM contests WHERE id = ${contestId} AND sport = 'nfl'`;
  assert.equal(n, 1);
  const cur = await currentRunRound({ sport: 'nfl' });
  assert.ok(cur == null || cur.sport === 'nfl');
  assert.ok((await currentRunRound({ sport: 'cfb' }))?.id !== contestId);
  assert.ok((await currentRunRound())?.id !== contestId, 'baseball never hands back an NFL round');
  assert.deepEqual(await settledRounds(SEASON, { sport: 'nfl' }), []);
});

test('THE POOL: players of the round\'s clubs, reached through the BDL id, with the Weekly\'s ppg', async () => {
  const [c] = await sql`SELECT id, sport, season_year, board, meta FROM contests WHERE id = ${contestId}`;
  const pool = await poolFor(c);
  const all = Object.values(pool.byClub).flat();
  const by = Object.fromEntries(all.map((p) => [p.playerId, p]));
  for (const i of [0, 1, 3]) assert.ok(by[String(players[i])], `player ${i} is in the pool as players.id`);
  assert.equal(by[String(nflPlayers[0])] ?? null, null, 'nfl_players.id is not the id space');
  assert.equal(all.some((p) => String(p.name).includes('orphan')), false, 'no players row, no pool row');
  // ppg = the Weekly's PPR over his one offensive game
  const hist = { pass_yds: 300, pass_td: 2, rush_att: 3, rush_yds: 10, pass_cmp: 25, pass_att: 35 };
  assert.equal(by[String(players[0])].ppg, Math.round(fantasyPoints(toStatLine(hist), 'ppr') * 10) / 10);
  assert.equal(by[String(players[0])].position, 'QB');
  assert.equal(by[String(players[0])].teamId, teams[0]);
  assert.ok(by[String(players[0])].nextKickoff, 'the club\'s game in this round');
});

test('A PICK THROUGH THE DOOR, the burn at kickoff, and the card', async () => {
  const [c] = await sql`SELECT id, sport, season_year, board, meta, opens_at, locks_at, settled, week, puzzle_date FROM contests WHERE id = ${contestId}`;
  const pick = (i, teamId, kind) => ({ playerId: String(players[i]), teamId, kind, position: kind, name: `P${i}`, team: 'T' });
  assert.deepEqual((await saveRunPick(users[0], contestId, 'qb', pick(0, teams[0], 'QB'))).ok, true);
  assert.equal((await saveRunPick(users[0], contestId, 'wr1', pick(1, teams[2], 'WR'))).ok, true);
  // a RB in the QB slot is the wrong kind; the RB in FLEX is fine
  assert.equal((await saveRunPick(users[0], contestId, 'qb', pick(3, teams[1], 'RB'))).reason, 'wrong_kind');
  assert.equal((await saveRunPick(users[0], contestId, 'flex', pick(3, teams[1], 'RB'))).ok, true);
  // the lineup is stamped with the position (football's lineups carry it)
  const [e] = await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${contestId} AND user_id = ${users[0]}`;
  assert.equal(e.lineup.qb.position, 'QB');
  assert.equal(e.lineup.flex.playerId, String(players[3]));
  // nothing has kicked off (2095): nothing is burned yet
  assert.equal((await usedPlayers(users[0], SEASON, { sport: 'nfl', preview: true })).size, 0);
  const view = await runView(users[0], c, { withPool: false });
  assert.deepEqual(view.slots.filter((s) => s.playerId).map((s) => s.slot).sort(), ['flex', 'qb', 'wr1']);
  // user b sets nothing: an empty five
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup) VALUES (${contestId}, ${users[1]}, '{}'::jsonb)`;
});

test('A TWO-ROUND TEST RUN (nfl-test-2wk): round 1 stays current through its Monday; its burn is named by label', async () => {
  // round 2, a week on: the same games are fine for the rule under test (keyed by puzzle_date)
  const DAY2 = '2095-12-17';
  const r2 = await ensureRunPreviewDay({ sport: 'nfl', season: SEASON, day: DAY2, roundIndex: 2, matchIds: matchIds.slice(1), label: 'TEST RD 2', fileHouse: false });
  assert.equal(r2.created, true, JSON.stringify(r2));
  try {
    // Sat Dec 12 2095: round 1 (keyed Thu Dec 10) is mid-play - it, not the later round, is current
    assert.equal((await currentRunRound({ sport: 'nfl', now: new Date('2095-12-12T18:00:00Z') }))?.id, contestId);
    // past round 1's settles_at cutoff: the screens move on to round 2
    assert.equal((await currentRunRound({ sport: 'nfl', now: new Date('2095-12-16T12:00:00Z') }))?.id, r2.id);
    // the burn, from round 2's side, once round 1's clubs kicked off: named by round 1's label
    const used = await usedPlayers(users[0], SEASON, { sport: 'nfl', preview: true, excludeContestId: r2.id, now: new Date('2095-12-16T12:00:00Z') });
    assert.equal(used.get(String(players[0])), LABEL, 'Used in <label>, not a borrowed wild_card');
    assert.equal(used.size, 3);
  } finally {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${r2.id}`;
    await sql`DELETE FROM contests WHERE id = ${r2.id}`;
  }
});

test('THE LIVE READER: a box row maps through the BDL id; the orphan is dropped and counted', async () => {
  const [thu] = await sql`SELECT id FROM matches WHERE slug = ${`${SLUG}-thu`}`;
  await sql`
    INSERT INTO nfl_player_game_stats (match_id, nfl_player_id, team_id, pass_cmp, pass_att, pass_yds, pass_td, pass_int, rush_att, rush_yds, fumbles_lost)
    VALUES (${thu.id}, ${nflPlayers[0]}, ${teams[0]}, 20, 30, 250, 2, 1, 5, 30, 1)`;
  await sql`
    INSERT INTO nfl_player_game_stats (match_id, nfl_player_id, team_id, rec, rec_yds, rec_td)
    VALUES (${thu.id}, ${nflPlayers[4]}, ${teams[0]}, 3, 30, 0)`;       // the orphan identity
  const { rows, unmapped } = await readRoundLinesDetailed('nfl', [thu.id]);
  assert.equal(unmapped, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].player_id, String(players[0]));
  assert.equal(rows[0].source, 'nfl');
  assert.ok(rows[0].kickoff_at, 'the kickoff rides with every row (the no-backfill rule reads it)');
  assert.deepEqual(await readRoundLinesDetailed('nfl', []), { rows: [], unmapped: 0, sourceBy: {} });
  await assert.rejects(() => readRoundLinesDetailed('nope', [thu.id]), /unknown sport/);
});

test('THE SETTLE: refused until every game is final AND has box rows; then PPR from the box rows, the Weekly\'s number', async () => {
  const [c] = await sql`SELECT id, sport, board, meta, week, puzzle_date, season_year, settles_at FROM contests WHERE id = ${contestId}`;
  let r = await settleRunRound(c);
  assert.equal(r.settled, false);
  assert.equal(r.reason, 'games-pending', 'nothing final yet');

  const roundMatches = await sql`SELECT id, slug FROM matches WHERE id = ANY(${matchIds.slice(1)}) ORDER BY kickoff_at`;
  for (const [i, m] of roundMatches.entries()) {
    await sql`UPDATE matches SET status = 'final', home_score = ${27 + i}, away_score = 20 WHERE id = ${m.id}`;
  }
  // box rows exist for the Thursday game only (above): Sunday and Monday are final with none
  r = await settleRunRound(c);
  assert.equal(r.settled, false);
  assert.equal(r.reason, 'stats-pending');
  assert.equal(r.waitingOn.length, 2);
  assert.deepEqual((await statsReady('nfl', matchIds.slice(1))).missing.length, 2);

  const [sun, mon] = [roundMatches[1], roundMatches[2]];
  await sql`
    INSERT INTO nfl_player_game_stats (match_id, nfl_player_id, team_id, rec, rec_yds, rec_td, tgt, fumbles_lost)
    VALUES (${sun.id}, ${nflPlayers[1]}, ${teams[2]}, 7, 96, 1, 10, 0)`;
  await sql`
    INSERT INTO nfl_player_game_stats (match_id, nfl_player_id, team_id, rec, rec_yds)
    VALUES (${mon.id}, ${nflPlayers[2]}, ${teams[4]}, 1, 5)`;
  assert.equal((await statsReady('nfl', matchIds.slice(1))).ok, true);

  r = await settleRunRound(c);
  assert.equal(r.settled, true, JSON.stringify(r));
  assert.equal(r.sport, 'nfl');
  assert.equal(r.dnf, 0, 'football has no DNF round');
  const entries = await sql`SELECT user_id, score, meta FROM contest_entries WHERE contest_id = ${contestId}`;
  const a = entries.find((e) => e.user_id === users[0]);
  const b = entries.find((e) => e.user_id === users[1]);
  // the QB: the Thursday line (250/2 TD/1 INT, 5-30 rush, 1 fumble lost); the WR: the Sunday line; the RB (flex) scored nothing
  const qbLine = { pass_cmp: 20, pass_att: 30, pass_yds: 250, pass_td: 2, pass_int: 1, rush_att: 5, rush_yds: 30, fumbles_lost: 1 };
  const wrLine = { rec: 7, rec_yds: 96, rec_td: 1, tgt: 10, fumbles_lost: 0 };
  const weekly = poolWithScores([{ id: 1 }, { id: 2 }], [{ id: 1, ...qbLine }, { id: 2, ...wrLine }]);
  const expected = Math.round((weekly[0].points + weekly[1].points) * 10) / 10;
  assert.equal(Number(a.score), expected, 'The Run\'s total is the Weekly\'s points for the same box rows');
  assert.equal(Number(a.score), Math.round((fantasyPoints(toStatLine(qbLine), 'ppr') + fantasyPoints(toStatLine(wrLine), 'ppr')) * 10) / 10);
  assert.equal(a.meta.run.state, 'short');
  // JOIN-FIRST (Part B): an EMPTY six is no entry - never ranked or settled as 0 (it is the Sportsvyn opt-in row)
  assert.equal(b.score, null, 'an empty six is not scored');
  assert.equal(b.meta?.run, undefined, 'and carries no settle state');
  assert.deepEqual(await settledRounds(SEASON, { sport: 'nfl' }), [], 'a preview round is not one of the four');
  // the preview board is its own: the NFL board in the real total is empty
  const prev = (await runBoard(SEASON, { sport: 'nfl', preview: true })).find((x) => x.userId === users[0]);
  assert.equal(prev.total, expected);
  assert.equal((await runBoard(SEASON, { sport: 'nfl' })).find((x) => x.userId === users[0]), undefined);
  // a second pass finds it settled and does nothing
  const [[again]] = [(await sql`SELECT settled FROM contests WHERE id = ${contestId}`)];
  assert.equal(again.settled, true);
});
