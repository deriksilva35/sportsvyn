// lib/run/sportsDb.test.mjs - The Run with BOTH sports open, against DEV.
//
// Risk 7 (docs/design/football-run-seam.md): the CFP and baseball (and in
// January the NFL) are live at once, and any reader still missing `sport`
// silently mixes them. Every reader here is asked per sport with both sports'
// rounds on the table.
//
// AND THE CFP IMPORT'S --apply PATH, end to end: scripts/cfb-postseason-import.mjs
// run as a child process against DEV on a sentinel season stages the first
// round, writes the twelve seeds and opens the Run round through
// ensureRunRounds(season, { sport: 'cfb' }) - byes 1-4 on the board. Then the
// round settles through the CFBD stats gate, and the live reader maps a BDL
// line through players.external_ids->>'bdl_ncaaf' and drops one it cannot.
//
// Sentinel seasons 2093 (import) and 2094 (both sports), sentinel users,
// matches and players under this run's mark; after() removes them and asserts it.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
const { ensureRunRounds, currentRunRound, settledRounds } = await import('./create.js');
const { settleRunRound, settleDueRun } = await import('./settle.js');
const { usedPlayers } = await import('./pool.js');
const { runBoard } = await import('./board.js');
const { readRoundLinesDetailed } = await import('./lines.js');
const { fantasyPoints } = await import('../fantasy/scoring.js');

const MARK = fixtureMark('runcfp');
const SLUG = `runcfp-${MARK.run}`;
const IMPORT_SEASON = 2093;
const BOTH_SEASON = 2094;
const TMP = path.join(REPO, 'test-tmp');
const SEEDS_FILE = path.join(TMP, `runcfp-seeds-${MARK.run}.json`);

let league = null;
let teams = [];              // 12 cfb team ids, seed order 1..12
const matchIds = [];         // the four first-round games, pairs 5v12 6v11 7v10 8v9
const playerIds = [];
const users = [];
const contestIds = new Set();

async function sweep() {
  for (const season of [IMPORT_SEASON, BOTH_SEASON]) {
    for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND season_year = ${season}`) {
      await sql`DELETE FROM contest_entries WHERE contest_id = ${c.id}`;
      await sql`DELETE FROM contests WHERE id = ${c.id}`;
    }
  }
  if (league) {
    await sql`DELETE FROM team_records WHERE league_id = ${league} AND season = ${IMPORT_SEASON}`;
    await sql`DELETE FROM matches WHERE league_id = ${league} AND season_year = ${IMPORT_SEASON}`;
  }
  await sql`DELETE FROM players WHERE slug LIKE 'runcfp-%' AND created_at < now() - interval '1 hour'`;
  await sql`DELETE FROM users WHERE email LIKE ${MARK.staleLike} AND created_at < now() - interval '1 hour'`;
}

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  await sweep();
  teams = (await sql`
    SELECT t.id FROM teams t WHERE t.league_id = ${league} ORDER BY t.id LIMIT 12`).map((r) => r.id);
  assert.equal(teams.length, 12, 'DEV holds twelve cfb clubs to seed');
  const kick = Date.now() + 10 * 86_400_000;
  // 5v12, 6v11, 7v10, 8v9: the higher seed hosts. CFBD's playoff object names the round and both seeds.
  for (const [i, [hs, as]] of [[5, 12], [6, 11], [7, 10], [8, 9]].entries()) {
    const [m] = await sql`
      INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase,
                           home_team_id, away_team_id, metadata)
      VALUES (${league}, ${`${SLUG}-g${i + 1}`}, ${new Date(kick + i * 3_600_000).toISOString()}, 'scheduled',
              ${IMPORT_SEASON}, 'POST', ${teams[hs - 1]}, ${teams[as - 1]},
              ${JSON.stringify({ cfbd_notes: 'College Football Playoff First Round',
    cfbd_playoff: { round: 'first_round', homeSeed: hs, awaySeed: as } })}::jsonb)
      RETURNING id`;
    matchIds.push(m.id);
  }
  for (const tag of ['a', 'b']) {
    const [p] = await sql`
      INSERT INTO players (slug, full_name, external_ids)
      VALUES (${`${SLUG}-p${tag}`}, ${`Sentinel ${tag}`}, ${JSON.stringify({ bdl_ncaaf: `9${MARK.run.replace(/\D/g, '').slice(0, 7)}${tag === 'a' ? 1 : 2}` })}::jsonb)
      RETURNING id`;
    playerIds.push(p.id);
  }
  for (const tag of ['a', 'b']) {
    const [u] = await sql`
      INSERT INTO users (email, handle) VALUES (${MARK.email(tag)}, ${MARK.handle(tag)}) RETURNING id`;
    users.push(u.id);
  }
  mkdirSync(TMP, { recursive: true });
  writeFileSync(SEEDS_FILE, JSON.stringify(teams.map(String)));
});

after(async () => {
  rmSync(SEEDS_FILE, { force: true });
  for (const season of [IMPORT_SEASON, BOTH_SEASON]) {
    for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND season_year = ${season}`) contestIds.add(c.id);
  }
  for (const id of contestIds) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${id}`;
    await sql`DELETE FROM contests WHERE id = ${id}`;
  }
  await sql`DELETE FROM cfb_player_game_stats WHERE match_id = ANY(${matchIds})`;
  await sql`DELETE FROM cfb_live_player_lines WHERE match_id = ANY(${matchIds})`;
  await sql`DELETE FROM team_records WHERE league_id = ${league} AND season = ${IMPORT_SEASON}`;
  await sql`DELETE FROM matches WHERE id = ANY(${matchIds})`;
  await sql`DELETE FROM players WHERE id = ANY(${playerIds})`;
  await sql`DELETE FROM users WHERE id = ANY(${users})`;
  const [left] = await sql`
    SELECT (SELECT count(*)::int FROM contests WHERE id = ANY(${[...contestIds]})) AS contests,
           (SELECT count(*)::int FROM matches WHERE id = ANY(${matchIds})) AS matches,
           (SELECT count(*)::int FROM players WHERE id = ANY(${playerIds})) AS players,
           (SELECT count(*)::int FROM users WHERE id = ANY(${users})) AS users,
           (SELECT count(*)::int FROM team_records WHERE league_id = ${league} AND season = ${IMPORT_SEASON}) AS seeds`;
  assert.deepEqual(left, { contests: 0, matches: 0, players: 0, users: 0, seeds: 0 }, 'teardown removed every fixture');
});

test('THE CFP IMPORT --apply OPENS THE FIRST ROUND through ensureRunRounds({ sport: cfb })', () => {
  const out = execFileSync(process.execPath,
    [path.join(REPO, 'scripts/cfb-postseason-import.mjs'), '--apply', '--seeds', SEEDS_FILE, String(IMPORT_SEASON)],
    { cwd: REPO, env: { ...process.env }, encoding: 'utf8', timeout: 120_000 });
  assert.match(out, /APPLIED {2}staged 4 \| seeds 12/);
  assert.match(out, /first_round\s+CREATED id=\d+ · 8 clubs alive of 12/);
  assert.match(out, /quarterfinal\s+no-series-yet/);
});

test('THE ROUND IT OPENED: cfb week 1, four games, seeds 5-12 playing and 1-4 on a bye', async () => {
  const [c] = await sql`
    SELECT id, sport, week, board, meta, locks_at, settles_at FROM contests
     WHERE game_type = 'run' AND sport = 'cfb' AND season_year = ${IMPORT_SEASON} AND week = 1`;
  assert.ok(c, 'the round exists');
  contestIds.add(c.id);
  assert.equal(c.meta.round, 'first_round');
  assert.deepEqual([...c.meta.matchIds].sort(), [...matchIds].sort());
  const byes = c.board.filter((x) => x.bye).map((x) => x.seed).sort((a, b) => a - b);
  const playing = c.board.filter((x) => !x.bye).map((x) => x.seed).sort((a, b) => a - b);
  assert.deepEqual(byes, [1, 2, 3, 4]);
  assert.deepEqual(playing, [5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(c.board.find((x) => x.seed === 5).bestOf, 1, 'best-of-1');
  // settles_at = first kickoff + 14 days, the void cutoff
  assert.equal(new Date(c.settles_at) - new Date(c.locks_at), 14 * 86_400_000);
  // idempotent: a second pass finds it
  const again = await ensureRunRounds(IMPORT_SEASON, { sport: 'cfb' });
  assert.equal(again[0].reason, 'exists');
  assert.equal(again[0].id, c.id);
});

test('LIVE: a BDL line maps through external_ids->>bdl_ncaaf; an unmapped one is dropped and counted', async () => {
  // NOT FINAL is enough to read the live table; the row stays 'scheduled' so a
  // league-wide live reader in a parallel test file never sees a sentinel game.
  const [{ external_ids: ext }] = await sql`SELECT external_ids FROM players WHERE id = ${playerIds[0]}`;
  await sql`
    INSERT INTO cfb_live_player_lines (match_id, bdl_player_id, position, team_id, pass_yds, pass_td)
    VALUES (${matchIds[0]}, ${Number(ext.bdl_ncaaf)}, 'QB', ${teams[4]}, 150, 1),
           (${matchIds[0]}, 1999999999, 'WR', ${teams[4]}, NULL, NULL)`;
  const { rows, unmapped, sourceBy } = await readRoundLinesDetailed('cfb', [matchIds[0]]);
  assert.equal(unmapped, 1);
  assert.equal(sourceBy[matchIds[0]], 'bdl');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].player_id, String(playerIds[0]));
  assert.equal(rows[0].source, 'bdl');
});

test('THE CFB SETTLE: refused until every game is final AND has CFBD rows, then scores PPR', async () => {
  const [c] = await sql`
    SELECT id, sport, board, meta, week, puzzle_date, season_year, settles_at FROM contests
     WHERE game_type = 'run' AND sport = 'cfb' AND season_year = ${IMPORT_SEASON} AND week = 1`;
  const qbTeam = teams[4];   // seed 5, home in game 1
  await sql`
    INSERT INTO contest_entries (contest_id, user_id, lineup)
    VALUES (${c.id}, ${users[0]}, ${JSON.stringify({ qb: { playerId: String(playerIds[0]), teamId: qbTeam, kind: 'QB', position: 'QB' } })}::jsonb),
           (${c.id}, ${users[1]}, '{}'::jsonb)`;
  // JOIN-FIRST (migration 162): a league's OWN six scores in the same settle; an own six never picked does not.
  const [{ jf }] = await sql`SELECT to_regclass('public.run_league_sixes') IS NOT NULL AS jf`;
  let lgId = null;
  if (jf) {
    const { createRunLeague } = await import('../leagues/core.js');
    const lg = await createRunLeague(users[0], `Settle six ${process.pid}`, { sport: 'cfb', season: IMPORT_SEASON });
    assert.equal(lg.ok, true, JSON.stringify(lg));
    lgId = lg.leagueId ?? lg.id ?? lg.league?.id;
    await sql`INSERT INTO league_members (league_id, user_id) VALUES (${lgId}, ${users[1]}) ON CONFLICT DO NOTHING`;
    await sql`
      INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked, lineup)
      VALUES (${c.id}, ${users[0]}, ${lgId}, false, ${JSON.stringify({ qb: { playerId: String(playerIds[0]), teamId: qbTeam, kind: 'QB', position: 'QB' } })}::jsonb),
             (${c.id}, ${users[1]}, ${lgId}, false, '{}'::jsonb)`;
  }
  let r = await settleRunRound(c);
  assert.equal(r.settled, false);
  assert.equal(r.reason, 'series-pending', 'nothing final yet');

  for (const [i, id] of matchIds.entries()) {
    await sql`UPDATE matches SET status = 'final', home_score = ${30 + i}, away_score = 10 WHERE id = ${id}`;
  }
  // CFBD rows for three of the four games: game 4 is inside CFBD's lag.
  await sql`
    INSERT INTO cfb_player_game_stats (player_id, match_id, season, pass_yds, pass_td, pass_int, rush_yds, fum_lost)
    VALUES (${playerIds[0]}, ${matchIds[0]}, ${IMPORT_SEASON}, 250, 2, 1, 30, 1),
           (${playerIds[1]}, ${matchIds[1]}, ${IMPORT_SEASON}, 10, 0, 0, 0, 0),
           (${playerIds[1]}, ${matchIds[2]}, ${IMPORT_SEASON}, 10, 0, 0, 0, 0)`;
  r = await settleRunRound(c);
  assert.equal(r.settled, false);
  assert.equal(r.reason, 'stats-pending');
  assert.deepEqual(r.waitingOn, [matchIds[3]]);

  await sql`
    INSERT INTO cfb_player_game_stats (player_id, match_id, season, pass_yds)
    VALUES (${playerIds[1]}, ${matchIds[3]}, ${IMPORT_SEASON}, 5)`;
  r = await settleRunRound(c);
  assert.equal(r.settled, true);
  assert.equal(r.dnf, 0, 'football has no DNF round');
  const entries = await sql`SELECT user_id, score, meta FROM contest_entries WHERE contest_id = ${c.id}`;
  const a = entries.find((e) => e.user_id === users[0]);
  const b = entries.find((e) => e.user_id === users[1]);
  // CFBD, not the live line: the fumble is in it.
  assert.equal(Number(a.score), fantasyPoints({ passYds: 250, passTd: 2, int: 1, rushYds: 30, fumblesLost: 1 }, 'ppr'));
  assert.equal(Number(a.score), 17);
  assert.equal(a.meta.run.state, 'short');
  assert.equal(a.meta.run.dnfSlots, 5);
  // AN EMPTY SIX IS NO ENTRY (join-first, 8 Dec): the Sportsvyn "Yes" with no picks is never settled - not a 0.
  assert.equal(b.score, null, 'an empty six is not settled as 0');
  assert.equal(b.meta?.run, undefined, 'and carries no run state');
  if (jf) {
    const six = await sql`SELECT user_id, score, meta FROM run_league_sixes WHERE contest_id = ${c.id} AND league_id = ${lgId}`;
    assert.equal(Number(six.find((x) => x.user_id === users[0]).score), 17, 'the league six scored with the same scorer');
    assert.equal(six.find((x) => x.user_id === users[0]).meta.run.state, 'short');
    assert.equal(six.find((x) => x.user_id === users[1]).score, null, 'an own six never picked is not a 0');
    await sql`DELETE FROM player_leagues WHERE id = ${lgId}`;
    assert.equal((await sql`SELECT count(*)::int AS n FROM run_league_sixes WHERE league_id = ${lgId}`)[0].n, 0, 'deleting the league cascades its sixes');
  }
  assert.deepEqual(await settledRounds(IMPORT_SEASON, { sport: 'cfb' }), ['first_round']);
  assert.deepEqual(await settledRounds(IMPORT_SEASON), [], 'baseball sees none of it');
});

test('BOTH SPORTS OPEN: every reader answers for its own sport only (Risk 7)', async () => {
  const mk = async (sport, week, { settled = true, meta = {}, puzzleDate = null } = {}) => {
    const [r] = await sql`
      INSERT INTO contests (game_type, sport, season_year, week, puzzle_date, board, opens_at, locks_at, settles_at,
                            settled, settled_at, meta)
      VALUES ('run', ${sport}, ${BOTH_SEASON}, ${week}, ${puzzleDate}, '[]'::jsonb,
              now() - interval '2 days', now() - interval '1 day', now() + interval '13 days',
              ${settled}, ${settled ? new Date().toISOString() : null}, ${JSON.stringify(meta)}::jsonb)
      RETURNING id`;
    contestIds.add(r.id);
    return r.id;
  };
  const mlb1 = await mk('mlb', 1, { meta: { round: 'wild_card' } });
  const cfb1 = await mk('cfb', 1, { meta: { round: 'first_round' } });
  const cfbPrev = await mk('cfb', null, { meta: { round: 'first_round', roundIndex: 1, preview: true }, puzzleDate: '2094-12-05' });
  const cfb2 = await mk('cfb', 2, { settled: false, meta: { round: 'quarterfinal', matchIds: [] } });
  const entry = async (cid, lineup, score) => sql`
    INSERT INTO contest_entries (contest_id, user_id, lineup, score, base_score, meta)
    VALUES (${cid}, ${users[0]}, ${JSON.stringify(lineup)}::jsonb, ${score}, ${score},
            ${JSON.stringify({ run: { state: 'set' } })}::jsonb)`;
  await entry(mlb1, { bat1: { playerId: '501', teamId: 1, kind: 'bat' } }, 40);
  await entry(cfb1, { qb: { playerId: '601', teamId: 2, kind: 'QB' } }, 21);
  await entry(cfbPrev, { qb: { playerId: '701', teamId: 3, kind: 'QB' } }, 99);

  // THE BURN never crosses sports (or the preview line).
  const usedCfb = await usedPlayers(users[0], BOTH_SEASON, { sport: 'cfb', excludeContestId: cfb2 });
  const usedMlb = await usedPlayers(users[0], BOTH_SEASON, { excludeContestId: cfb2 });
  assert.deepEqual([...usedCfb.keys()], ['601']);
  assert.deepEqual([...usedMlb.keys()], ['501']);
  assert.deepEqual([...(await usedPlayers(users[0], BOTH_SEASON, { sport: 'cfb', preview: true })).keys()], ['701']);

  // THE BOARD per sport; the preview is never in the real total.
  const me = (rows) => rows.find((r) => r.userId === users[0]);
  assert.equal(me(await runBoard(BOTH_SEASON, { sport: 'cfb' })).total, 21);
  assert.equal(me(await runBoard(BOTH_SEASON)).total, 40);
  const prev = me(await runBoard(BOTH_SEASON, { sport: 'cfb', preview: true }));
  assert.equal(prev.total, 99, 'the preview ranks on its own');
  assert.deepEqual(prev.rounds.first_round, { kind: 'points', points: 99 });

  // A SECOND TEST RUN (meta.preview_set) has its own burn and its own board; the unnamed set ('') keeps
  // everything filed before the key existed (NFL TEST 263/264), and neither sees the other.
  const cfbSet = await mk('cfb', null, { meta: { round: 'first_round', roundIndex: 1, preview: true, preview_set: 'wk' }, puzzleDate: '2094-12-20' });
  const cfbSet2 = await mk('cfb', null, { settled: false, meta: { round: 'quarterfinal', roundIndex: 2, preview: true, preview_set: 'wk' }, puzzleDate: '2094-12-27' });
  await entry(cfbSet, { qb: { playerId: '801', teamId: 4, kind: 'QB' } }, 12);
  assert.deepEqual([...(await usedPlayers(users[0], BOTH_SEASON, { sport: 'cfb', preview: true, previewSet: 'wk', excludeContestId: cfbSet2 })).keys()],
    ['801'], 'the named run burns only its own rounds, never the unnamed run\'s 701');
  assert.ok(![...(await usedPlayers(users[0], BOTH_SEASON, { sport: 'cfb', preview: true })).keys()].includes('801'),
    'the unnamed run never sees the named run\'s picks');
  assert.equal(me(await runBoard(BOTH_SEASON, { sport: 'cfb', preview: true })).total, 99, 'the unnamed board is unchanged');
  const named = me(await runBoard(BOTH_SEASON, { sport: 'cfb', preview: true, previewSet: 'wk' }));
  assert.equal(named.total, 12, 'the named run ranks on its own');
  assert.equal(named.rounds.first_round?.points, 12);
  assert.deepEqual(Object.keys(me(await runBoard(BOTH_SEASON, { sport: 'cfb' })).rounds),
    ['first_round', 'quarterfinal', 'semifinal', 'final']);

  // SETTLED ROUNDS and THE CURRENT ROUND per sport.
  assert.deepEqual(await settledRounds(BOTH_SEASON, { sport: 'cfb' }), ['first_round']);
  assert.deepEqual(await settledRounds(BOTH_SEASON), ['wild_card']);
  const cur = await currentRunRound({ sport: 'cfb' });
  assert.equal(cur.sport, 'cfb');
  const curMlb = await currentRunRound();
  assert.ok(curMlb == null || curMlb.sport === 'mlb', 'baseball never hands back a CFP round');

  // THE SETTLE per sport: a cfb pass reads only cfb rounds.
  const due = await settleDueRun({ sport: 'cfb' });
  const ids = due.results.map((x) => x.contestId);
  assert.ok(ids.includes(cfb2));
  const sports = ids.length ? await sql`SELECT DISTINCT sport FROM contests WHERE id = ANY(${ids})` : [];
  assert.deepEqual(sports.map((s) => s.sport), ['cfb']);
  assert.equal(due.results.find((x) => x.contestId === cfb2).settled, false, 'no series: refused, never settled');
});
