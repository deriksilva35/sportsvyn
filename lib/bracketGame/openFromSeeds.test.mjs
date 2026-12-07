// lib/bracketGame/openFromSeeds.test.mjs - SEEDS SET, NO GAMES -> THE BRACKET IS OPEN (7 Dec 2026).
//
// THE RECEIPT. On 7 Dec all 12 CFP seeds were stored on PROD, CFBD had listed no CFP game, and
// /bracket/cfp said "Opens when the playoff field is set": no contests row existed, because its only
// creator (services/cfb-advance -> ensureBracketContest) ran a deployed release from before #163. The
// row was created by hand (contest 288). This pins the rule that row stands on: the 12 STORED seeds
// (team_records.playoff_seed, read by storedSeeds - nothing injected) are the whole field; with no
// first-round match the lock is the fallback; a later kickoff moves it (bracketDb.test.mjs). And the
// advance job calls the bracket step on every run, not only when CFBD lists games.
//
// DEV, season 2096 (no real game, no matches), its own team_records rows, removed in after().
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { sql } = await import('../db.js');
const { ensureBracketContest, bracketContest } = await import('./contest.js');

const SEASON = 2096;
const LOCK = '2096-12-19T01:00:00.000Z';   // the stand-in for BRACKET_LOCK[2026]: Fri 5:00 PM PT
const NOW = new Date('2096-12-07T18:00:00Z');
let leagueId; let teams;

before(async () => {
  [{ id: leagueId }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  teams = await sql`SELECT id FROM teams WHERE league_id = ${leagueId} ORDER BY id LIMIT 12`;
  assert.equal(teams.length, 12, 'DEV has twelve cfb teams to stand in as the field');
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;
  await sql`DELETE FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  for (const [i, t] of teams.entries()) {
    await sql`INSERT INTO team_records (league_id, team_id, season, season_type, data_provider, playoff_seed)
      VALUES (${leagueId}, ${t.id}, ${SEASON}, 'regular', 'test', ${i + 1})`;
  }
});

after(async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;   // entries cascade
  await sql`DELETE FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  const [{ n }] = await sql`SELECT (SELECT count(*) FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON})
    + (SELECT count(*) FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('seeds set, no games -> the bracket is open: created from the stored seeds, locked at the fallback', async () => {
  const [{ n }] = await sql`SELECT count(*)::int n FROM matches m WHERE m.league_id = ${leagueId} AND m.season_year = ${SEASON} AND m.season_phase = 'POST'`;
  assert.equal(n, 0, 'no CFP game exists for this season');
  assert.equal(await bracketContest('cfb', SEASON), null, 'before: no contest, the page would say "Opens when the playoff field is set"');

  // no seeds and no firstKickoff passed: the real reads (storedSeeds, firstKickoffFor) decide
  const r = await ensureBracketContest('cfb', SEASON, { now: NOW, fallbackLock: LOCK, fileHouse: false });
  assert.equal(r.created, true, JSON.stringify(r));

  const c = await bracketContest('cfb', SEASON);
  assert.ok(c, 'the page now has its contest');
  assert.equal(c.clubs.length, 12);
  assert.deepEqual(c.clubs.map((x) => x.seed), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(c.clubs.map((x) => x.teamId), teams.map((t) => t.id), 'seed n is the team stored with playoff_seed n');
  assert.equal(c.locksAt, LOCK, 'no game -> the fallback lock');
  assert.ok(NOW < new Date(c.locksAt), 'open now');
  assert.equal(c.shape.slots.length, 11);
});

test('eleven stored seeds is NOT a field: no contest', async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;
  await sql`UPDATE team_records SET playoff_seed = NULL WHERE league_id = ${leagueId} AND season = ${SEASON} AND playoff_seed = 12`;
  const r = await ensureBracketContest('cfb', SEASON, { now: NOW, fallbackLock: LOCK, fileHouse: false });
  assert.deepEqual([r.created, r.reason, r.have], [false, 'seeds-incomplete', 11]);
  assert.equal(await bracketContest('cfb', SEASON), null);
});

test('the advance job runs the bracket step on EVERY run, not only when CFBD lists games', () => {
  const src = readFileSync(new URL('../../services/cfb-advance/index.mjs', import.meta.url), 'utf8');
  const call = src.split('\n').filter((l) => /^\s*await bracketSteps\(season\);/.test(l));
  assert.equal(call.length, 1, 'one call');
  assert.match(call[0], /^ {2}await/, 'at the top of the run\'s try block - inside no if');
  assert.match(src, /ensureBracketContest\('cfb', yr\)/, 'with no firstKickoff or seeds injected: the stored seeds decide');
});
