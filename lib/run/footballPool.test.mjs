// lib/run/footballPool.test.mjs - the CFP pool, the player card and the house's
// five, against DEV on a SENTINEL season (2092). DEV holds no CFB stats, so
// every row here is a fixture under this run's mark; after() removes them and
// asserts it.
//
// Twelve clubs, seeds 1-12 in team-id order. Seeds 5-12 play the first round
// (four games), 1-4 sit on a bye. Each club gets 3 QB / 4 RB / 5 WR / 2 TE with
// descending production, one of them (seed 5's QB1) the best QB in the pool - and OUT.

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
const { cfbPool, playerCardFor, footballPanel, aliveClubs, POOL_CAPS, FIRST_CUT } = await import('./footballPool.js');
const { poolFor } = await import('./pool.js');
const { runSport } = await import('./sports.js');
const { footballEligible } = await import('./football.js');
const { fantasyPoints } = await import('../fantasy/scoring.js');
const { cfbStatLine } = await import('./football.js');
const { fileRun, fileRunRound } = await import('../house/run.js');
const { ensureHouseAccounts } = await import('../house/accounts.js');
const { runBoard } = await import('./board.js');
const { PERSONAS } = await import('../house/personas.js');

const MARK = fixtureMark('runpool');
const SEASON = 2092;
const SLUG = `runpool-${MARK.run}`;
const SHAPE = { QB: 3, RB: 4, WR: 5, TE: 2 };

let league = null;
let teams = [];                 // seed i+1 = teams[i]
const matchIds = { r1: [], reg: [] };
const playerIds = [];
const byClub = new Map();       // teamId -> { QB: [ids], ... }
const contestIds = [];
let star = null;                // seed 5's WR1: six games, the card's subject
let outQb = null;               // seed 5's QB1, OUT
let qWr = null;                 // seed 6's WR1, Q

async function sweep() {
  for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND season_year = ${SEASON}`) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${c.id}`;
    await sql`DELETE FROM contests WHERE id = ${c.id}`;
  }
  await sql`DELETE FROM matches WHERE league_id = ${league} AND season_year = ${SEASON}`;
  await sql`DELETE FROM players WHERE slug LIKE 'runpool-%' AND created_at < now() - interval '1 hour'`;
}

const kick = Date.now() + 10 * 86_400_000;

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  await sweep();
  teams = (await sql`SELECT id FROM teams WHERE league_id = ${league} ORDER BY id LIMIT 12`).map((r) => r.id);
  assert.equal(teams.length, 12, 'DEV holds twelve cfb clubs');

  // Six played regular-season games (kickoffs descending in the past by index).
  for (let i = 0; i < 6; i++) {
    const [m] = await sql`
      INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase, week, home_team_id, away_team_id, home_score, away_score)
      VALUES (${league}, ${`${SLUG}-reg${i}`}, ${new Date(Date.now() - (30 - i) * 86_400_000).toISOString()}, 'final',
              ${SEASON}, 'REG', ${i + 1}, ${teams[4]}, ${teams[0]}, 30, 20)
      RETURNING id`;
    matchIds.reg.push(m.id);
  }
  // First round: 5v12, 6v11, 7v10, 8v9.
  for (const [i, [h, a]] of [[5, 12], [6, 11], [7, 10], [8, 9]].entries()) {
    const [m] = await sql`
      INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase, home_team_id, away_team_id)
      VALUES (${league}, ${`${SLUG}-r1-${i}`}, ${new Date(kick + i * 3_600_000).toISOString()}, 'scheduled',
              ${SEASON}, 'POST', ${teams[h - 1]}, ${teams[a - 1]})
      RETURNING id`;
    matchIds.r1.push(m.id);
  }

  // Players: production falls with depth, so ppg order is the insert order.
  for (const [ti, teamId] of teams.entries()) {
    const mine = {};
    for (const [pos, n] of Object.entries(SHAPE)) {
      mine[pos] = [];
      for (let d = 0; d < n; d++) {
        const [p] = await sql`
          INSERT INTO players (slug, full_name, position, current_team_id)
          VALUES (${`${SLUG}-${ti}-${pos}${d}`}, ${`Pool ${pos}${d} T${ti + 1}`}, ${pos}, ${teamId}) RETURNING id`;
        playerIds.push(p.id);
        mine[pos].push(p.id);
        const scale = 10 - d * 2 + (pos === 'QB' ? 10 : 0);
        const games = pos === 'WR' && d === 0 && ti === 4 ? 6 : 2;   // the star plays all six
        for (let g = 0; g < games; g++) {
          await sql`
            INSERT INTO cfb_player_game_stats (player_id, match_id, season, week, opponent, result,
                                               pass_cmp, pass_att, pass_yds, pass_td, rush_car, rush_yds, rec, rec_yds, rec_td)
            VALUES (${p.id}, ${matchIds.reg[g]}, ${SEASON}, ${g + 1}, 'Opp', 'W 30-20',
                    ${pos === 'QB' ? 15 : null}, ${pos === 'QB' ? 25 : null}, ${pos === 'QB' ? 150 + scale * 10 + g : null}, ${pos === 'QB' ? 1 : null},
                    ${pos === 'RB' ? 12 : null}, ${pos === 'RB' ? 40 + scale * 5 : null},
                    ${pos === 'WR' || pos === 'TE' ? 3 + (d === 0 ? 3 : 0) : null}, ${pos === 'WR' || pos === 'TE' ? 30 + scale * 6 + g : null}, ${pos === 'WR' && d === 0 ? 1 : null})`;
        }
      }
    }
    byClub.set(teamId, mine);
  }
  // A defender with a tackle-only row must not enter the pool.
  const [d] = await sql`
    INSERT INTO players (slug, full_name, position, current_team_id)
    VALUES (${`${SLUG}-def`}, 'Pool Defender', 'LB', ${teams[4]}) RETURNING id`;
  playerIds.push(d.id);
  await sql`INSERT INTO cfb_player_game_stats (player_id, match_id, season, tackles_tot) VALUES (${d.id}, ${matchIds.reg[0]}, ${SEASON}, 9)`;

  star = byClub.get(teams[4]).WR[0];
  outQb = byClub.get(teams[4]).QB[0];
  qWr = byClub.get(teams[5]).WR[0];
  await sql`INSERT INTO player_status (sport, player_id, status, note, source) VALUES ('cfb', ${outQb}, 'out', 'knee', 'admin'), ('cfb', ${qWr}, 'q', 'ankle', 'admin')`;
});

after(async () => {
  for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND season_year = ${SEASON}`) contestIds.push(c.id);
  for (const id of contestIds) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${id}`;
    await sql`DELETE FROM contests WHERE id = ${id}`;
  }
  await sql`DELETE FROM player_status WHERE sport = 'cfb' AND player_id = ANY(${playerIds})`;
  await sql`DELETE FROM players WHERE id = ANY(${playerIds})`;   // cascades the stat rows
  const all = [...matchIds.r1, ...matchIds.reg];
  await sql`DELETE FROM matches WHERE id = ANY(${all})`;
  const [left] = await sql`
    SELECT (SELECT count(*)::int FROM contests WHERE season_year = ${SEASON} AND game_type = 'run') AS contests,
           (SELECT count(*)::int FROM matches WHERE id = ANY(${all})) AS matches,
           (SELECT count(*)::int FROM players WHERE id = ANY(${playerIds})) AS players,
           (SELECT count(*)::int FROM cfb_player_game_stats WHERE player_id = ANY(${playerIds})) AS stats,
           (SELECT count(*)::int FROM player_status WHERE sport = 'cfb' AND player_id = ANY(${playerIds})) AS statuses`;
  assert.deepEqual(left, { contests: 0, matches: 0, players: 0, stats: 0, statuses: 0 }, 'teardown removed every fixture');
});

const clubOf = (teamId, seed, extra = {}) => ({
  teamId, abbr: `S${seed}`, name: `Seed ${seed}`, bye: false, seed, opponent: null, bestOf: 1, ...extra,
});

async function makeContest(week, round, clubs, matchIdList) {
  const [c] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, meta)
    VALUES ('run', 'cfb', ${SEASON}, ${week}, ${JSON.stringify(clubs)}::jsonb,
            ${new Date(Date.now() - 3_600_000).toISOString()}, ${new Date(kick).toISOString()},
            ${new Date(kick + 14 * 86_400_000).toISOString()},
            ${JSON.stringify({ round, matchIds: matchIdList, firstPitch: new Date(kick).toISOString() })}::jsonb)
    RETURNING id, sport, season_year, week, board, meta, opens_at, locks_at, settled, puzzle_date`;
  contestIds.push(c.id);
  return c;
}

const round1Board = () => [
  ...[5, 6, 7, 8, 9, 10, 11, 12].map((s) => clubOf(teams[s - 1], s, { opponent: `S${17 - s}` })),
  ...[1, 2, 3, 4].map((s) => clubOf(teams[s - 1], s, { bye: true, bestOf: null })),
];
const qfBoard = () => [1, 2, 3, 4, 5, 6, 7, 8].map((s) => clubOf(teams[s - 1], s));

test('POOL SHAPE: positions only, depth per position, ppg by the Weekly PPR table', async () => {
  const c = await makeContest(1, 'first_round', round1Board(), matchIds.r1);
  const pool = await cfbPool(c);
  assert.equal(pool.incomplete, false);
  const rows = pool.byClub[String(teams[4])];
  const count = (pos) => rows.filter((r) => r.position === pos).length;
  assert.deepEqual({ QB: count('QB'), RB: count('RB'), WR: count('WR'), TE: count('TE') }, SHAPE, 'every position, depth included');
  assert.ok(count('WR') > FIRST_CUT.WR && count('WR') <= POOL_CAPS.WR, 'WR5 is in, past the first cut');
  assert.ok(!rows.some((r) => r.name === 'Pool Defender'), 'a tackle-only row is not an offensive game');
  for (const r of rows) {
    assert.equal(r.kind, r.position);
    assert.equal(typeof r.playerId, 'string');
    assert.equal(r.teamId, teams[4]);
    assert.equal(r.seed, 5);
    assert.ok(r.ppg > 0);
  }
  // ppg = PPR points / games, through the shared scorer.
  const wr = rows.find((r) => r.playerId === String(star));
  const [g] = await sql`SELECT * FROM cfb_player_game_stats WHERE player_id = ${star} AND match_id = ${matchIds.reg[0]}`;
  assert.equal(wr.games, 6);
  // every game's line differs only by +g yards (g = 0..5): total = 6 * base + 15 yds
  const base = fantasyPoints(cfbStatLine(g), 'ppr');
  const total = fantasyPoints(cfbStatLine({ ...g, rec: g.rec * 6, rec_yds: g.rec_yds * 6 + 15, rec_td: 6 }), 'ppr');
  assert.ok(Math.abs(wr.ppg - total / 6) < 0.11, `ppg ${wr.ppg} vs ${total / 6} (base ${base})`);
  // ordered best first within a position
  const wrs = rows.filter((r) => r.position === 'WR').map((r) => r.ppg);
  assert.deepEqual(wrs, [...wrs].sort((a, b) => b - a));
  // contract keys the picker and the house read
  for (const k of ['playerId', 'name', 'short', 'position', 'kind', 'teamId', 'team', 'ppg', 'seed', 'nextKickoff', 'status', 'group', 'depth']) {
    assert.ok(k in rows[0], k);
  }
  assert.ok(rows[0].nextKickoff, 'the club has a game this round');
  assert.equal(rows.every((r) => footballEligible(r.position === 'TE' ? 'flex' : r.position.toLowerCase() === 'wr' ? 'wr1' : r.position.toLowerCase(), r)), true);
});

test('ROUND 1 IS SEEDS 5-12 ONLY; the QF adds 1-4', async () => {
  const r1 = await sql`SELECT id, sport, season_year, board, meta FROM contests WHERE game_type='run' AND sport='cfb' AND season_year=${SEASON} AND week=1`;
  const pool1 = await poolFor(r1[0]);     // the engine's dispatch
  assert.deepEqual(Object.keys(pool1.byClub).map(Number).sort((a, b) => a - b),
    [5, 6, 7, 8, 9, 10, 11, 12].map((s) => teams[s - 1]).sort((a, b) => a - b));
  for (const s of [1, 2, 3, 4]) assert.equal(pool1.byClub[String(teams[s - 1])], undefined, `seed ${s} is on a bye`);
  // a bad board that lists a bye seed as playing still does not pool him
  const bad = { meta: { round: 'first_round' }, board: [clubOf(teams[0], 1), clubOf(teams[4], 5)] };
  assert.deepEqual(aliveClubs(bad).map((c) => c.seed), [5]);
  // the QF: seeds 1-4 are playing
  const qf = await makeContest(2, 'quarterfinal', qfBoard(), []);
  const pool2 = await cfbPool(qf);
  for (const s of [1, 2, 3, 4, 5, 6, 7, 8]) assert.ok(pool2.byClub[String(teams[s - 1])]?.length > 0, `seed ${s} in the QF pool`);
  assert.equal(pool2.byClub[String(teams[0])][0].seed, 1);
});

test('STATUS FLOWS THROUGH: OUT is flagged blocked, Q is addable, the rest active', async () => {
  const [c] = await sql`SELECT id, sport, season_year, board, meta FROM contests WHERE game_type='run' AND sport='cfb' AND season_year=${SEASON} AND week=1`;
  const pool = await cfbPool(c);
  const find = (id) => Object.values(pool.byClub).flat().find((r) => r.playerId === String(id));
  assert.equal(find(outQb).status, 'out');
  assert.equal(find(outQb).blocked, true);
  assert.equal(find(outQb).statusNote, 'knee');
  assert.equal(find(qWr).status, 'q');
  assert.equal(find(qWr).blocked, false);
  assert.equal(find(star).status, 'active');
});

test('footballPanel: lead is the top of each position, the rest is depth', async () => {
  const [c] = await sql`SELECT id, sport, season_year, board, meta FROM contests WHERE game_type='run' AND sport='cfb' AND season_year=${SEASON} AND week=1`;
  const { pool } = footballPanel(await cfbPool(c));
  const rows = pool.byClub[String(teams[4])];
  for (const r of rows) assert.equal(r.group === 'lead', r.depth <= FIRST_CUT[r.position]);
  assert.ok(rows.some((r) => r.group === 'depth'));
});

test('playerCardFor: last five (newest first, PPR points, line) and season tiles', async () => {
  const card = await playerCardFor('cfb', star, SEASON);
  assert.equal(card.position, 'WR');
  assert.equal(card.games, 6);
  assert.equal(card.last5.length, 5);
  // the newest game is matchIds.reg[5] (kickoffs ascend with the index)
  assert.equal(card.last5[0].matchId, String(matchIds.reg[5]));
  assert.equal(card.last5[4].matchId, String(matchIds.reg[1]));
  const [g5] = await sql`SELECT * FROM cfb_player_game_stats WHERE player_id = ${star} AND match_id = ${matchIds.reg[5]}`;
  assert.equal(card.last5[0].points, fantasyPoints(cfbStatLine(g5), 'ppr'));
  assert.match(card.last5[0].line, /\d+-\d+ rec/);
  assert.equal(card.last5[0].opponent, (await sql`SELECT abbreviation FROM teams WHERE id = ${teams[0]}`)[0].abbreviation);
  assert.equal(card.last5[0].home, true);
  assert.equal(card.last5[0].dnp, false);
  const tile = (k) => card.tiles.find((t) => t.key === k)?.value;
  assert.equal(tile('gp'), '6');
  assert.equal(card.tiles.find((t) => t.key === 'gp').sub, 'of 6 team games');
  assert.equal(card.season.length, 6, 'the Season tab is every team game');
  assert.deepEqual(card.last5.map((g) => g.matchId), card.season.slice(0, 5).map((g) => g.matchId));
  assert.equal(card.availability.warn, false);
  assert.equal(tile('ppg'), card.ppg.toFixed(1));
  assert.equal(tile('rec'), String(6 * 6));
  assert.equal(tile('rec_td'), '6');
  assert.equal((await playerCardFor('cfb', 99999999, SEASON)), null);
  assert.equal((await playerCardFor('cfb', outQb, SEASON)).status, 'out');
  await assert.rejects(() => playerCardFor('mlb', star, SEASON), /no card for/);
});

test('THE HOUSE FILES A FULL LEGAL SIX for cfb: no OUT, no bye club, FLEX by RB/WR/TE, burn and prizes intact', async () => {
  assert.equal(runSport('cfb').houseFiles, true);
  const [c] = await sql`SELECT id, sport, season_year, week, board, meta, opens_at, locks_at, settled, puzzle_date FROM contests WHERE game_type='run' AND sport='cfb' AND season_year=${SEASON} AND week=1`;
  const { byKey } = await ensureHouseAccounts(sql);
  const r1Alive = new Set([5, 6, 7, 8, 9, 10, 11, 12].map((s) => String(teams[s - 1])));
  const filed = {};
  for (const key of ['chalk', 'gut', 'homer']) {
    const out = await fileRun(sql, { userId: byKey.get(key), personaKey: key, contest: c, now: new Date() });
    assert.equal(out.ok, true, `${key}: ${JSON.stringify(out)}`);
    assert.equal(out.filed, 6, `${key} filed a full six`);
    assert.equal(out.of, 6);
    assert.equal(out.short, false);
    const [e] = await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${c.id} AND user_id = ${byKey.get(key)}`;
    filed[key] = e.lineup;
    assert.deepEqual(Object.keys(e.lineup).sort(), ['flex', 'flex2', 'qb', 'rb', 'wr1', 'wr2']);
    const ids = Object.values(e.lineup).map((p) => p.playerId);
    assert.equal(new Set(ids).size, 6, 'no player twice');
    for (const [slot, p] of Object.entries(e.lineup)) {
      assert.ok(footballEligible(slot, p), `${key} ${slot} ${p.position}`);
      assert.ok(r1Alive.has(String(p.teamId)), `${key}: ${slot} is from a club playing round 1 (no bye club)`);
      assert.notEqual(String(p.playerId), String(outQb), `${key}: never the OUT player`);
    }
    assert.ok(['RB', 'WR', 'TE'].includes(e.lineup.flex.position));
    assert.ok(['RB', 'WR', 'TE'].includes(e.lineup.flex2.position));
  }
  // The chalk takes the best QB that is not OUT: seed 5's QB1 is the best in the pool but OUT.
  const chalkQb = filed.chalk.qb;
  assert.notEqual(String(chalkQb.playerId), String(outQb));
  // The homer has no CFB list: it is the chalk, slot for slot.
  const bare = (l) => Object.fromEntries(Object.entries(l).map(([k, { at: _at, ...p }]) => [k, p]));
  assert.deepEqual(bare(filed.homer), bare(filed.chalk));
  // IDEMPOTENT, ONLY EMPTY SLOTS: a second pass touches nothing - every slot is full, so it files 0
  // and is not short.
  const again = await fileRun(sql, { userId: byKey.get('chalk'), personaKey: 'chalk', contest: c, now: new Date() });
  assert.equal(again.filed, 0);
  assert.equal(again.short, false);
  // AN ENTRY FILED BEFORE flex2 EXISTED (a five): the re-run fills ONLY the empty second FLEX and
  // leaves the other five picks exactly as they were.
  await sql`UPDATE contest_entries SET lineup = lineup - 'flex2' WHERE contest_id = ${c.id} AND user_id = ${byKey.get('chalk')}`;
  const topped = await fileRun(sql, { userId: byKey.get('chalk'), personaKey: 'chalk', contest: c, now: new Date() });
  assert.equal(topped.filed, 1, JSON.stringify(topped));
  assert.equal(topped.short, false);
  const [after] = await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${c.id} AND user_id = ${byKey.get('chalk')}`;
  for (const slot of ['qb', 'rb', 'wr1', 'wr2', 'flex']) assert.deepEqual(after.lineup[slot], filed.chalk[slot], `${slot} untouched`);
  assert.ok(after.lineup.flex2, 'flex2 filled');
  assert.equal(new Set(Object.values(after.lineup).map((p) => p.playerId)).size, 6, 'no player twice');
  // The fade has no row, as everywhere.
  const fade = await fileRun(sql, { userId: byKey.get('fade'), personaKey: 'fade', contest: c, now: new Date() });
  assert.ok(fade.skipped);

  // PERSONAS NEVER COUNT FOR PRIZES: the board marks every one of them house:true,
  // the same users.is_house flag the baseball board reads (lib/run/board.js).
  const board = await runBoard(SEASON, { sport: 'cfb' });
  const houseRows = board.filter((r) => ['chalk', 'gut', 'homer'].some((k) => r.userId === byKey.get(k)));
  assert.equal(houseRows.length, 3);
  assert.ok(houseRows.every((r) => r.house === true));
  assert.ok(PERSONAS.length >= 3);
});

test('fileRunRound on a cfb round files every persona that plays; the QF burn reaches it', async () => {
  const [qf] = await sql`SELECT id, sport, season_year, week, board, meta, opens_at, locks_at, settled, puzzle_date FROM contests WHERE game_type='run' AND sport='cfb' AND season_year=${SEASON} AND week=2`;
  const r = await fileRunRound(qf, { now: new Date() });
  for (const key of ['chalk', 'gut', 'homer']) {
    assert.equal(r.filed[key].ok, true, `${key}: ${JSON.stringify(r.filed[key])}`);
    assert.equal(r.filed[key].filed, 6);
  }
  assert.ok(r.filed.fade.skipped);
  // The QF six is legal and includes the seeds that sat out round 1. (The burn is
  // at KICKOFF for cfb - sports.js burnOnKickoff - and the fixture's round-1 games
  // are still ahead, so nothing is spent yet; burnedFrom is pinned in sports.test.mjs.)
  const { byKey } = await ensureHouseAccounts(sql);
  const [e2] = await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${qf.id} AND user_id = ${byKey.get('chalk')}`;
  assert.deepEqual(Object.keys(e2.lineup).sort(), ['flex', 'flex2', 'qb', 'rb', 'wr1', 'wr2']);
});
