// lib/bracketGame/settleRounds.test.mjs - THE SETTLE RUN, round by round, on DEV (7 Dec review item b).
//
// The real 2026 committee field (found on DEV by club name), all 11 CFP games as matches rows,
// four test brackets + a partial + an empty one + the house (Chalk, Fade, Gut). Finals are marked one
// round at a time and settleBracket() runs after each, reading the results from matches exactly as
// services/cfb-advance does. After every round the table (points / max-left / rank) is printed and the
// designed rows are asserted. The title settles two ties: A v B decided by the TOTAL guess, C v D (same
// total miss) decided by the MARGIN. Season 2087 (no real game uses it); after() removes everything
// and asserts that it did.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { sql } = await import('../db.js');
const { ensureBracketContest, bracketContest } = await import('./contest.js');
const { saveBracketEntry } = await import('./save.js');
const { settleBracket } = await import('./settle.js');
const { changePlacements } = await import('./placements.js');

const SEASON = 2087;
const NS = `bksettle-${Date.now()}`;
const LOCK = '2087-12-19T01:00:00.000Z';
const BEFORE = new Date('2087-12-01T12:00:00Z');
const ENV_ON = { BRACKET_CFP: 'on' };

// The committee's 2026 field (docs/reports/2026-12-06-cfp-launch.md), seed -> club. DEV's team ids are
// not PROD's (Georgia is 48122 on PROD, 305 on DEV), so the clubs are found by name in before().
const FIELD = [[1, 'Georgia'], [2, 'Utah'], [3, 'Notre Dame'], [4, 'Wake Forest'], [5, 'Texas'], [6, 'Tennessee'],
  [7, 'Miami'], [8, 'BYU'], [9, 'Indiana'], [10, 'Texas Tech'], [11, 'Iowa'], [12, 'Boise State']];
const T = {};   // seed -> DEV team id

// What happens (made up, one upset per early round): R1 8 BYU, 5 Texas, 10 Texas Tech (over 7 Miami),
// 6 Tennessee; QF 1 Georgia, 2 Utah, 3 Notre Dame, 5 Texas (over 4 Wake Forest); SF Georgia, Notre Dame
// (over 2 Utah); title Georgia 31 - Notre Dame 24 (total 55, margin 7).
const GAMES = [
  { slot: 'R1-8v9', stage: 'first_round', home: 8, away: 9, hs: 27, as: 20 },
  { slot: 'R1-5v12', stage: 'first_round', home: 5, away: 12, hs: 38, as: 17 },
  { slot: 'R1-7v10', stage: 'first_round', home: 7, away: 10, hs: 21, as: 24 },
  { slot: 'R1-6v11', stage: 'first_round', home: 6, away: 11, hs: 30, as: 13 },
  { slot: 'QF-1', stage: 'quarterfinal', home: 1, away: 8, hs: 35, as: 14 },
  { slot: 'QF-2', stage: 'quarterfinal', home: 2, away: 10, hs: 28, as: 21 },
  { slot: 'QF-3', stage: 'quarterfinal', home: 3, away: 6, hs: 24, as: 17 },
  { slot: 'QF-4', stage: 'quarterfinal', home: 4, away: 5, hs: 20, as: 23 },
  { slot: 'SF-14', stage: 'semifinal', home: 1, away: 5, hs: 34, as: 27 },
  { slot: 'SF-23', stage: 'semifinal', home: 2, away: 3, hs: 17, as: 20 },
  { slot: 'F', stage: 'final', home: 1, away: 3, hs: 31, as: 24 },
];
// A, B: every winner right except Miami in R1 (270). C, D: every winner right except Utah in SF-23 (240).
const brackets = () => {
  const ACTUAL = Object.fromEntries(GAMES.map((g) => [g.slot, T[g.hs > g.as ? g.home : g.away]]));
  const AB = { ...ACTUAL, 'R1-7v10': T[7] };
  const CD = { ...ACTUAL, 'SF-23': T[2] };
  return {
  A: { picks: AB, tiebreak: { champ: 30, opp: 24 } },   // total 54 (miss 1), margin 6 (miss 1)
  B: { picks: AB, tiebreak: { champ: 35, opp: 28 } },   // total 63 (miss 8), margin 7 (miss 0)  -> loses on TOTAL
  C: { picks: CD, tiebreak: { champ: 30, opp: 25 } },   // total 55 (miss 0), margin 5 (miss 2)
  D: { picks: CD, tiebreak: { champ: 38, opp: 17 } },   // total 55 (miss 0), margin 21 (miss 14) -> loses on MARGIN
  P: { picks: { 'R1-8v9': T[8], 'R1-5v12': T[5], 'R1-7v10': T[7], 'R1-6v11': T[6] } },   // partial, no tiebreak
  Z: { picks: {} },                                                                        // nothing picked
  };
};

let contest; const users = {}; const matchIds = [];

before(async () => {
  const [league] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  for (const [seed, name] of FIELD) {
    const rows = await sql`SELECT id FROM teams WHERE league_id = ${league.id} AND name = ${name}`;
    assert.equal(rows.length, 1, `DEV has exactly one cfb club named ${name}`);
    T[seed] = rows[0].id;
  }
  for (const g of GAMES) {
    const [m] = await sql`
      INSERT INTO matches (league_id, slug, home_team_id, away_team_id, kickoff_at, status, season_year, season_phase, week, stage)
      VALUES (${league.id}, ${`${NS}-${g.slot}`}, ${T[g.home]}, ${T[g.away]}, ${LOCK}, 'scheduled', ${SEASON}, 'POST', 1, ${g.stage})
      RETURNING id`;
    matchIds.push(m.id); g.id = m.id;
  }
  const seeds = FIELD.map(([seed]) => ({ teamId: T[seed], seed, abbr: null, name: null, colors: null }));
  const r = await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE });
  assert.equal(r.created, true);
  contest = await bracketContest('cfb', SEASON);
  for (const [tag, body] of Object.entries(brackets())) {
    [users[tag]] = await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-${tag}@example.invalid`}, ${`bks_${tag}_${Date.now() % 1e6}`}) RETURNING id, handle`;
    const s = await saveBracketEntry(users[tag].id, body, { env: ENV_ON, now: BEFORE, contest });
    assert.equal(s.ok, true, `bracket ${tag} saved`);
    // JOIN-FIRST: a save enters no contest; these brackets play the Sportsvyn contest because their owners put them there
    assert.equal((await changePlacements(users[tag].id, s.entryId, { add: ['sv'] }, { env: ENV_ON, now: BEFORE, contest })).ok, true);
  }
});

after(async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;   // entries cascade
  if (matchIds.length) await sql`DELETE FROM matches WHERE id = ANY(${matchIds}::int[])`;
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON})
         + (SELECT count(*) FROM matches WHERE slug LIKE ${`${NS}-%`})
         + (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing on DEV');
});

async function finalRound(stage) {
  for (const g of GAMES.filter((x) => x.stage === stage)) {
    await sql`UPDATE matches SET status = 'final', home_score = ${g.hs}, away_score = ${g.as} WHERE id = ${g.id}`;
  }
  const s = await settleBracket(contest);
  const rows = await sql`
    SELECT u.handle, e.user_id, e.score, e.max_score, e.ranks FROM contest_entries e JOIN users u ON u.id = e.user_id
     WHERE e.contest_id = ${contest.id}`;
  const tagOf = new Map(Object.entries(users).map(([t, u]) => [u.id, t]));
  const table = rows.map((r) => ({
    who: tagOf.get(r.user_id) ?? `house:${r.handle}`, points: Number(r.score), maxLeft: Number(r.max_score),
    rank: r.ranks?.rank ?? null, of: r.ranks?.of ?? null,
  })).sort((x, y) => (x.rank ?? 99) - (y.rank ?? 99) || x.who.localeCompare(y.who));
  console.log(`\n[settle] after ${stage}  (settled=${s.settled}, ranked ${s.ranked} of ${s.entries})`);
  for (const r of table) console.log(`[settle]   ${r.who.padEnd(16)} pts ${String(r.points).padStart(3)}  max-left ${String(r.maxLeft).padStart(3)}  rank ${r.rank ?? '-'}${r.of ? `/${r.of}` : ''}`);
  return { s, by: Object.fromEntries(table.map((r) => [r.who, r])) };
}

test('settle round by round: points, max-left and rank after R1, QF, SF and the title', async () => {
  // R1: Miami (picked by A, B, P) loses to Texas Tech.
  let { s, by } = await finalRound('first_round');
  assert.equal(s.settled, false);
  assert.deepEqual([by.A.points, by.A.maxLeft], [30, 270]);
  assert.deepEqual([by.C.points, by.C.maxLeft], [40, 280]);
  assert.deepEqual([by.P.points, by.P.maxLeft], [30, 30], 'unpicked slots add nothing');
  assert.equal(by.Z.rank, null, 'zero picks is scored 0 and never ranked');
  assert.equal(by.Z.points, 0);
  assert.equal(by.A.rank, by.B.rank, 'before the title a tie shares the rank');

  ({ s, by } = await finalRound('quarterfinal'));
  assert.deepEqual([by.A.points, by.A.maxLeft], [110, 270]);
  assert.deepEqual([by.C.points, by.C.maxLeft], [120, 280]);
  assert.ok(by.C.rank < by.A.rank);
  assert.equal(by.C.rank, by.D.rank);

  // SF: Utah (C, D's finalist) loses to Notre Dame.
  ({ s, by } = await finalRound('semifinal'));
  assert.deepEqual([by.A.points, by.A.maxLeft], [190, 270]);
  assert.deepEqual([by.C.points, by.C.maxLeft], [160, 240]);
  assert.equal(by.A.rank, by.B.rank);
  assert.equal(by.C.rank, by.D.rank);

  ({ s, by } = await finalRound('final'));
  assert.equal(s.settled, true);
  assert.deepEqual([by.A.points, by.A.maxLeft], [270, 270]);
  assert.deepEqual([by.C.points, by.C.maxLeft], [240, 240]);
  assert.equal(by.A.rank, 1);
  assert.equal(by.B.rank, 2, 'A v B: the TOTAL guess decides (A misses by 1, B by 8; B\'s exact margin does not save it)');
  assert.ok(by.C.rank < by.D.rank, 'C v D: same total miss (0), the MARGIN decides (2 v 14)');
  assert.equal(by.D.rank, by.C.rank + 1);
  assert.equal(by.Z.rank, null);
  assert.ok(by.P.rank != null, 'a partial bracket is ranked');
  const [{ settled }] = await sql`SELECT settled FROM contests WHERE id = ${contest.id}`;
  assert.equal(settled, true);
});
