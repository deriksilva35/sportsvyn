// lib/coins/special.test.mjs - Derik's two coin rulings (14 Dec):
//   1) SPECIAL GAMES: the CFP Bracket Challenge and The Run (CFP) earn coins with NO 10-entrant floor.
//   2) COINS COME ONLY FROM THE SPORTSVYN CONTEST: a league board never mints (points from it = 0).
//
// Fixture: sentinel users, contests settled in a 1998 week of this file's own (Tue 2 Jun 1998), the mint run
// at a 1998 instant so its 8-day look-back sees only this fixture. The sentinel filter is off for the run (the
// fixture users ARE the players). after() removes every row and asserts it did.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const rules = await import('./rules.js');
const mint = await import('./mint.js');
const { sql } = await import('../db.js');

const NS = `cspec-${process.pid}-${Date.now()}`;
const NOW = new Date('1998-06-04T20:00:00Z');
const SETTLED = '1998-06-03T06:00:00Z';
const WEEK_OPENS = ['1998-06-02T16:00:00Z', '1998-06-09T16:00:00Z'];
const NOMATCH = '%@never-a-sentinel.invalid';
const U = []; const contestIds = []; let leagueId;
const run = () => mint.runMint({ now: NOW, force: true, sentinelLike: NOMATCH });

const mkUser = async (tag) => (await sql`INSERT INTO users (email) VALUES (${`${NS}-${tag}@example.invalid`}) RETURNING id`)[0].id;
let seq = 0;
async function mkContest({ gameType, sport = 'cfb', meta = {} }) {
  const [c] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, opens_at, locks_at, settled, settled_at, meta)
    VALUES (${gameType}, ${sport}, 1998, ${(process.pid % 90000) * 10 + (seq += 1) + 3000}, '1998-05-21T00:00:00Z', '1998-05-22T00:00:00Z', true, ${SETTLED}, ${JSON.stringify(meta)}::jsonb)
    RETURNING id`;
  contestIds.push(c.id);
  return c.id;
}
/** A run six / a bracket mirror on contest_entries (what the Sportsvyn standing is). */
const entry = (cid, uid, score, ranks = null) => sql`
  INSERT INTO contest_entries (contest_id, user_id, score, ranks, submitted_at, created_at)
  VALUES (${cid}, ${uid}, ${score}, ${ranks == null ? null : JSON.stringify(ranks)}::jsonb, '1998-06-02T20:00:00Z', '1998-06-02T20:00:00Z')`;
/** A bracket_entries primary with one placement: league null = the Sportsvyn contest. */
async function bracket(cid, uid, league = null) {
  const [b] = await sql`INSERT INTO bracket_entries (contest_id, user_id, name, is_primary, submitted_at) VALUES (${cid}, ${uid}, 'B', true, '1998-06-02T20:00:00Z') RETURNING id`;
  await sql`INSERT INTO bracket_placements (entry_id, contest_id, user_id, league_id) VALUES (${b.id}, ${cid}, ${uid}, ${league})`;
}
const pointsOf = async (cid) => (await sql`SELECT user_id, event, points FROM arcade_points WHERE contest_key = ${`contest:${cid}`} ORDER BY user_id, event`);

before(async () => {
  for (let i = 0; i < 6; i += 1) U.push(await mkUser(`p${i}`));
  const [l] = await sql`INSERT INTO player_leagues (name, owner_id, join_code) VALUES (${`${NS} league`}, ${U[0]}, ${`S${Date.now().toString(36).slice(-5).toUpperCase()}`}) RETURNING id`;
  leagueId = l.id;
});

after(async () => {
  const weeks = (await sql`SELECT id FROM coin_weeks WHERE opens_at = ANY(${WEEK_OPENS})`).map((w) => w.id);
  await sql`DELETE FROM arcade_points WHERE week_id = ANY(${weeks})`;
  await sql`DELETE FROM coin_mint WHERE week_id = ANY(${weeks})`;
  await sql`DELETE FROM drum_prizes WHERE week_id = ANY(${weeks})`;
  await sql`DELETE FROM coin_weeks WHERE id = ANY(${weeks})`;
  await sql`DELETE FROM contests WHERE id = ANY(${contestIds})`;
  await sql`DELETE FROM player_leagues WHERE id = ${leagueId}`;
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM coin_weeks WHERE id = ANY(${weeks}))
         + (SELECT count(*) FROM player_leagues WHERE id = ${leagueId})
         + (SELECT count(*) FROM contests WHERE id = ANY(${contestIds})) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('THE LIST, PURE: the two CFP games are special, matched on columns; nothing else is', () => {
  assert.deepEqual(rules.SPECIAL_GAMES.map((s) => s.key), ['cfp-bracket', 'cfp-run']);
  const is = rules.isSpecialGame;
  assert.equal(is({ game_type: 'bracket', sport: 'cfb', meta: { shapeKey: 'cfp12' } }), true);
  assert.equal(is({ game_type: 'bracket', sport: 'cfb', meta: {} }), true, 'no shape key IS the CFP shape');
  assert.equal(is({ game_type: 'bracket', sport: 'cfb', meta: { shapeKey: 'ncaa64' } }), false, 'a March bracket is not on the list');
  assert.equal(is({ game_type: 'run', sport: 'cfb', meta: { round: 'quarterfinal' } }), true);
  assert.equal(is({ game_type: 'run', sport: 'cfb', meta: { preview: true } }), false, 'a preview round is no real game');
  assert.equal(is({ game_type: 'run', sport: 'mlb' }), false);
  assert.equal(is({ game_type: 'run', sport: 'nfl' }), false);
  assert.equal(is({ game_type: 'weekly', sport: 'cfb' }), false);
  assert.equal(is({ game_type: 'pickem', sport: 'nba' }), false);
  assert.equal(rules.isEligibleContest({ game_type: 'bracket', sport: 'cfb', meta: {} }), true);
  assert.equal(rules.isEligibleContest({ game_type: 'bracket', sport: 'nba', meta: {} }), false);
  assert.equal(rules.isEligibleContest({ game_type: 'pickem', sport: 'nba' }), false, 'NBA is still not announced');
  assert.equal(rules.entrantFloor({ game_type: 'run', sport: 'cfb', meta: {} }), rules.SPECIAL_PARTICIPATION_MIN);
  assert.equal(rules.entrantFloor({ game_type: 'weekly', sport: 'nfl' }), rules.MIN_ENTRANTS);
  assert.deepEqual(mint.awardsFor([{ user_id: 1, score: 5 }, { user_id: 2, score: 4 }, { user_id: 3, score: 3 }]), [], 'the default floor still holds');
  const three = mint.awardsFor([{ user_id: 1, score: 5 }, { user_id: 2, score: 4 }, { user_id: 3, score: 3 }], { floor: 1 });
  assert.deepEqual(three.map((a) => a.event), ['settled', 'settled', 'settled'], '3 entrants, special: participation only, no tier');
  const ten = mint.awardsFor(Array.from({ length: 10 }, (_, i) => ({ user_id: i + 1, score: 100 - i })), { floor: 1 });
  assert.equal(ten.some((a) => a.event === 'win'), true, '10 entrants: the tiers are back');
  assert.equal(rules.finishTier({ rank: 1, n: 9 }), null, 'a tier needs 10 for every game');
});

test('CFP BRACKET, 3 ENTRANTS, MINTS; a league-only bracket and a rankless one do not', async () => {
  const cid = await mkContest({ gameType: 'bracket', meta: { shapeKey: 'cfp12' } });
  // U0..U2: placed in the Sportsvyn contest, ranked 1..3. U3: only in a league (a stale mirror row must not count).
  for (let i = 0; i < 3; i += 1) { await entry(cid, U[i], 100 - 10 * i, { rank: i + 1, of: 3 }); await bracket(cid, U[i]); }
  await entry(cid, U[3], 95, { rank: 1, of: 4 }); await bracket(cid, U[3], leagueId);
  await entry(cid, U[4], 0, null); await bracket(cid, U[4]);   // placed, scored 0, never ranked
  const r = await run();
  assert.equal(r.decision, 'ran');
  const pts = await pointsOf(cid);
  const by = (u) => pts.filter((p) => p.user_id === u).reduce((s, p) => s + p.points, 0);
  assert.equal(by(U[0]), 25, '3 entrants: participation only, no win tier');
  assert.equal(by(U[1]), 25);
  assert.equal(by(U[2]), 25);
  assert.equal(pts.some((p) => p.event !== 'settled'), false, 'no placement tier under 10 entrants');
  assert.equal(by(U[3]), 0, 'LEAGUE ONLY: a league placement never mints');
  assert.equal(by(U[4]), 0, 'no picks, no rank: nothing');
  const coins = await sql`SELECT user_id, sum(qty)::int AS q FROM coin_mint WHERE user_id = ANY(${U}) GROUP BY 1 ORDER BY 1`;
  assert.equal(coins.find((c) => c.user_id === U[0])?.q, 1, 'the first-play coin only; no win-tier coins');
  assert.equal(coins.find((c) => c.user_id === U[3]), undefined, 'the league-only player has none');
});

test('RUN CFP, 3 ENTRANTS, MINTS; the MLB Run with 3 does not; a league six never counts', async () => {
  const cfp = await mkContest({ gameType: 'run', meta: { round: 'first_round' } });
  for (let i = 0; i < 3; i += 1) await entry(cfp, U[i], 60 - 10 * i);
  // A league six (own lineup, scored) for a player with NO Sportsvyn six: run_league_sixes is never read.
  await sql`INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked, score) VALUES (${cfp}, ${U[5]}, ${leagueId}, false, 999)`;
  const mlb = await mkContest({ gameType: 'run', sport: 'mlb', meta: { round: 'wild_card' } });
  for (let i = 0; i < 3; i += 1) await entry(mlb, U[i], 60 - 10 * i);
  await run();
  const p = await pointsOf(cfp);
  assert.equal(p.filter((x) => x.user_id === U[0]).reduce((s, x) => s + x.points, 0), 25, 'Run CFP with 3: participation only');
  assert.equal(p.filter((x) => x.user_id === U[5]).length, 0, 'a league six earns nothing, whatever it scored');
  assert.equal((await pointsOf(mlb)).length, 0, 'MLB Run under the floor: nothing');
});

test('SPECIAL GAME TIERS NEED 10 NON-HOUSE ENTRANTS: 9 + a house account is participation only; 10 + a house account has tiers', async () => {
  const more = [];
  for (let i = 0; i < 5; i += 1) more.push(await mkUser(`t${i}`));
  const h = (await sql`INSERT INTO users (email, is_house) VALUES (${`${NS}-house@example.invalid`}, true) RETURNING id`)[0].id;
  const nine = await mkContest({ gameType: 'run', meta: { round: 'quarterfinal' } });
  const all = [...U, ...more];                       // 11 players
  for (let i = 0; i < 9; i += 1) await entry(nine, all[i], 100 - i);
  await entry(nine, h, 999);                         // the house is not a player: 9 count, not 10
  const ten = await mkContest({ gameType: 'run', meta: { round: 'semifinal' } });
  for (let i = 0; i < 10; i += 1) await entry(ten, all[i], 100 - i);
  await entry(ten, h, 999);
  await run();
  const p9 = await pointsOf(nine); const p10 = await pointsOf(ten);
  assert.equal(p9.every((x) => x.event === 'settled') && p9.length === 9, true, '9 non-house: 25 each, no tier (the house is not the tenth)');
  assert.equal(p9.some((x) => x.user_id === h), false);
  assert.equal(p10.filter((x) => x.event === 'settled').length, 10);
  assert.equal(p10.some((x) => x.event === 'win' && x.user_id === all[0]), true, '10 non-house: the winner is paid the tier');
  assert.equal(p10.some((x) => x.user_id === h), false, 'house earns nothing');
});

test('A NON-SPECIAL GAME WITH 9 STILL MINTS NOTHING; NBA stays out; void-all stays out', async () => {
  const nine = await mkContest({ gameType: 'weekly', sport: 'nfl' });
  for (let i = 0; i < 6; i += 1) await entry(nine, U[i], 10 + i);
  const extra = [];
  for (let i = 0; i < 3; i += 1) extra.push(await mkUser(`x${i}`));
  for (const u of extra) await entry(nine, u, 1);
  const nba = await mkContest({ gameType: 'pickem', sport: 'nba' });
  for (let i = 0; i < 6; i += 1) await entry(nba, U[i], i);
  const voided = await mkContest({ gameType: 'run', sport: 'cfb', meta: { void_all: true } });
  for (let i = 0; i < 3; i += 1) await entry(voided, U[i], 5);
  await run();
  assert.equal((await pointsOf(nine)).length, 0, '9 entrants, not a special game: nothing');
  assert.equal((await pointsOf(nba)).length, 0);
  assert.equal((await pointsOf(voided)).length, 0);
});
