// scripts/cfbPostseasonImport.test.mjs - the CFP import's guards and its dry run (run-cfp-1).
//   - --prod --apply refuses unless lib/db.js is pointed at PROD too (fake URLs, no query made)
//   - a DRY RUN writes nothing: stage, seeds and metadata are byte-identical after it
//   - hand-entered seeds fill the field on selection day, and a bad file is a refusal
// DEV fixture: season 2097, slugs carry "test" for scripts/dev-orphan-sweep.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sql } from '../lib/db.js';
import { stubPath } from '../lib/testing/stubDir.mjs';

const SCRIPT = fileURLToPath(new URL('./cfb-postseason-import.mjs', import.meta.url));
const run = (env, args) => spawnSync(process.execPath, [SCRIPT, ...args], {
  env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 60000,
});
const dev = () => ({ DATABASE_URL: process.env.DATABASE_URL });

const TAG = `cfbimp-test-${process.pid}`;
const SEASON = 2097;
let league; let teams = []; const made = []; const files = [];

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb' LIMIT 1`;
  teams = await sql`SELECT id, slug FROM teams WHERE league_id = ${league} ORDER BY id LIMIT 12`;
  assert.equal(teams.length, 12, 'DEV needs twelve cfb teams for the field fixture');
  // two CFP games, named by CFBD's notes only: the round-1 pair 5v12 and 8v9 would be (teams 4,11) and (7,8)
  for (const [i, [h, a, notes]] of [
    [teams[4].id, teams[11].id, 'College Football Playoff First Round Game'],
    [teams[7].id, teams[8].id, 'College Football Playoff First Round Game'],
    [teams[0].id, teams[8].id, 'College Football Playoff Quarterfinal at the Rose Bowl'],
  ].entries()) {
    const [m] = await sql`
      INSERT INTO matches (league_id, slug, home_team_id, away_team_id, kickoff_at, status, season_year, season_phase, metadata)
      VALUES (${league}, ${`${TAG}-g${i}`}, ${h}, ${a}, ${`2097-12-${18 + i}T22:00:00Z`}, 'scheduled', ${SEASON}, 'POST',
              ${JSON.stringify({ cfbd_notes: notes })}::jsonb)
      RETURNING id`;
    made.push(m.id);
  }
});
after(async () => {
  await sql`DELETE FROM matches WHERE id = ANY(${made}::int[])`;
  const [{ n }] = await sql`SELECT count(*)::int n FROM matches WHERE slug LIKE ${`${TAG}-%`}`;
  assert.equal(n, 0, 'the fixture tears itself down');
  for (const f of files) rmSync(f, { force: true });
});

const snapshot = async () => ({
  matches: await sql`SELECT id, stage, metadata, updated_at FROM matches WHERE id = ANY(${made}::int[]) ORDER BY id`,
  seeds: (await sql`SELECT count(*)::int n FROM team_records WHERE league_id = ${league} AND season = ${SEASON} AND playoff_seed IS NOT NULL`)[0].n,
  records: (await sql`SELECT count(*)::int n FROM team_records WHERE league_id = ${league} AND season = ${SEASON}`)[0].n,
});

test('--prod --apply with DATABASE_URL not PROD: refused before any query, with the right command', () => {
  const r = run({ PROD_DATABASE_URL: 'postgres://p:p@prod.example.invalid/db', DATABASE_URL: 'postgres://d:d@dev.example.invalid/db' }, ['--prod', '--apply', '2026']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /REFUSE: --prod --apply opens Run rounds through lib\/db\.js/);
  assert.match(r.stderr, /DATABASE_URL="\$PROD_DATABASE_URL" node scripts\/cfb-postseason-import\.mjs --prod --apply <season>/);
  assert.doesNotMatch(r.stdout, /TARGET/, 'refused before it named a target or opened a connection');
});

test('a season is required, and a seeds flag needs a file', () => {
  assert.match(run(dev(), []).stderr, /REFUSE: name a season/);
  assert.match(run(dev(), ['--seeds']).stderr, /REFUSE: name a season|REFUSE: --seeds needs a file/);
});

test('DRY RUN: reads the schedule, prints the round table, writes nothing', async () => {
  const before0 = await snapshot();
  const r = run(dev(), [String(SEASON)]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /DRY RUN/);
  assert.match(r.stdout, /First Round\s+2/);
  assert.match(r.stdout, /Quarterfinal\s+1/);
  assert.match(r.stdout, /placed by: notes 3/);
  assert.match(r.stdout, /DRY RUN ONLY/);
  assert.doesNotMatch(r.stdout, /APPLIED/);
  assert.deepEqual(await snapshot(), before0, 'stage, metadata, updated_at and seeds are all untouched');
});

test('DRY RUN with a hand-entered field: seeds place games with no notes, and the round-1 pairs print', async () => {
  const names = teams.map((t) => t.slug);                     // seed i+1 = teams[i]
  const f = stubPath(`seeds-${process.pid}.json`); files.push(f);
  writeFileSync(f, JSON.stringify(names));
  const before0 = await snapshot();
  const r = run(dev(), ['--seeds', f, String(SEASON)]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /seeds 12 clubs \(hand-entered/);
  assert.match(r.stdout, /first round\n\s+5 .* v 12 .*\n\s+6 .* v 11 .*\n\s+7 .* v 10 .*\n\s+8 .* v 9 /);
  // game g1 is teams[7] v teams[8] = seeds 8 v 9, named first_round by its notes: the seeds agree
  assert.match(r.stdout, /would write 3 stage\(s\), 12 seed\(s\)/);
  assert.deepEqual(await snapshot(), before0);
});

test('a hand-entered field that contradicts the notes is refused in the table, not written', async () => {
  // swap seeds 8 and 12: game g1 (named first round) is now seed 12 v 9, which cannot be a first-round pair
  const names = teams.map((t) => t.slug); [names[7], names[11]] = [names[11], names[7]];
  const f = stubPath(`seeds-swapped-${process.pid}.json`); files.push(f);
  writeFileSync(f, JSON.stringify(names));
  const r = run(dev(), ['--seeds', f, String(SEASON)]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /COULD NOT PLACE/);
  assert.match(r.stdout, /first_round by notes, .* by seeds/);
});

test('a bad seeds file is a refusal: unknown club, repeated seed, short field', () => {
  const bad = (name, body) => { const f = stubPath(`${name}-${process.pid}.json`); files.push(f); writeFileSync(f, JSON.stringify(body)); return f; };
  assert.match(run(dev(), ['--seeds', bad('unknown', [...teams.slice(0, 11).map((t) => t.slug), 'no-such-club-xyz']), String(SEASON)]).stderr, /REFUSE: seed 12 "no-such-club-xyz" matched 0 clubs/);
  assert.match(run(dev(), ['--seeds', bad('short', teams.slice(0, 11).map((t) => t.slug)), String(SEASON)]).stderr, /REFUSE: the hand-entered field is not seeds 1-12 once each: seed 12 missing/);
  assert.match(run(dev(), ['--seeds', bad('dupe', [...teams.slice(0, 11).map((t) => t.slug), teams[0].slug]), String(SEASON)]).stderr, /REFUSE: the hand-entered field is not seeds 1-12/);
});
