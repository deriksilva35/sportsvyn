// lib/run/cfpBracket.db.test.mjs - the Bracket tab's DB read, on a FAKE "AFTER RD 1" state. DEV, sentinel season 2096
// (no real game uses it): the CFP's twelve stand in as DEV's first twelve cfb clubs, and four Rd 1 games are filed
// FINAL plus one QF scheduled - exactly what the page reads once Rd 1 has been played. Every row it files is a
// matches row with a slug of this run's own, removed in after() with a 0-count assert (and swept by
// scripts/dev-orphan-sweep.mjs, whose matches rule matches "test" in the slug).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { sql } = await import('../db.js');
const { cfpBracketMatches, bracketModel, roundStripText } = await import('./cfpBracket.js');

const SEASON = 2096;
const NS = `cfpbracket-test-${Date.now()}`;
let teams; let league; let seeds;

before(async () => {
  [league] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  teams = await sql`SELECT id, abbreviation, name FROM teams WHERE league_id = ${league.id} ORDER BY id LIMIT 12`;
  assert.equal(teams.length, 12, 'DEV has twelve cfb clubs to stand in as the field');
  seeds = teams.map((t, i) => ({ teamId: t.id, seed: i + 1, abbr: t.abbreviation, name: t.name, colors: null }));
  const T = (seed) => teams[seed - 1].id;
  const file = async (tag, h, a, hs, as, status, at, stage, bowl = null) => sql`
    INSERT INTO matches (league_id, slug, home_team_id, away_team_id, home_score, away_score, kickoff_at, status, season_year, season_phase, week, stage, metadata)
    VALUES (${league.id}, ${`${NS}-${tag}`}, ${T(h)}, ${T(a)}, ${hs}, ${as}, ${at}, ${status}, ${SEASON}, 'POST', 1, ${stage},
            ${JSON.stringify(bowl ? { bowl } : {})}::jsonb)`;
  await file('r1a', 8, 9, 20, 24, 'final', '2096-12-19T01:00:00Z', 'first_round');
  await file('r1b', 5, 12, 31, 10, 'final', '2096-12-19T20:30:00Z', 'first_round');
  await file('r1c', 6, 11, 17, 21, 'final', '2096-12-19T17:00:00Z', 'first_round');
  await file('r1d', 7, 10, 28, 14, 'final', '2096-12-20T00:30:00Z', 'first_round');
  await file('qf1', 1, 9, null, null, 'scheduled', '2097-01-01T21:00:00Z', 'quarterfinal', 'Peach Bowl');
});

after(async () => {
  await sql`DELETE FROM matches WHERE slug LIKE ${`${NS}-%`}`;
  const [{ n }] = await sql`SELECT count(*) AS n FROM matches WHERE slug LIKE ${`${NS}-%`} OR (season_year = ${SEASON} AND league_id = ${league.id})`;
  assert.equal(Number(n), 0, 'teardown left no sentinel matches behind');
});

test('AFTER RD 1, read from the matches table: four are out, the QF names the Rd 1 winner, the strip says who is alive', async () => {
  const matches = await cfpBracketMatches(SEASON);
  assert.equal(matches.length, 5);
  const m = bracketModel({ season: SEASON, seeds, matches, tz: 'America/Los_Angeles' });
  const id = (seed) => teams[seed - 1].id;
  assert.deepEqual([...m.out].sort((a, b) => a - b), [id(6), id(8), id(10), id(12)].sort((a, b) => a - b));
  assert.deepEqual(m.rounds.map((r) => r.state), ['done', 'on', 'ahead', 'ahead']);
  assert.equal(roundStripText(m, 'first_round').text, 'Rd 1 played · Alive: 8 teams');
  assert.equal(roundStripText(m, 'quarterfinal').text, 'Playing QF: 8 teams');
  const qf1 = m.rounds[1].games.find((g) => g.id === 'QF-1');
  assert.deepEqual(qf1.sides.map((s) => s.team.teamId), [id(1), id(9)]);
  assert.equal(qf1.bowl, 'Peach Bowl');
  assert.match(qf1.when, /Jan 1 · 1:00 PM PT$/);
  const finalGame = m.rounds[0].games.find((g) => g.id === 'R1-8v9');
  assert.deepEqual(finalGame.sides.map((s) => [s.seed, s.score, s.state]).sort((a, b) => a[0] - b[0]), [[8, 20, 'out'], [9, 24, 'won']]);
  assert.match(finalGame.when, /Dec 18 · 5:00 PM PT$/, '01:00Z is 5:00 PM PT the day before');
});

test('another season reads nothing: the read is the season\'s own', async () => {
  assert.equal((await cfpBracketMatches(SEASON + 1)).filter((m) => m.bowl === 'Peach Bowl').length, 0);
});
