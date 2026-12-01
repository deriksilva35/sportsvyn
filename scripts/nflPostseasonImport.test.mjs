// scripts/nflPostseasonImport.test.mjs - the NFL playoff import's guards, its dry run and its --apply (run-nfl-1).
//   - --prod --apply refuses unless lib/db.js is pointed at PROD too (fake URLs, no query made)
//   - a DRY RUN writes nothing
//   - --apply stages by WEEK (Wild Card, the Super Bowl; a Pro Bowl week is left alone) and opens the
//     Wild Card's Run round through ensureRunRounds({ sport: 'nfl' }): the two 1 seeds on a bye
//   - with no usable seeds it STAGES and HOLDS the opening; a hand-entered --seeds field opens it
// DEV fixture: sentinel seasons 2096 and 2097, slugs carry "test" for scripts/dev-orphan-sweep.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sql } from '../lib/db.js';
import { stubPath } from '../lib/testing/stubDir.mjs';

const SCRIPT = fileURLToPath(new URL('./nfl-postseason-import.mjs', import.meta.url));
const run = (env, args) => spawnSync(process.execPath, [SCRIPT, ...args], {
  env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 120000,
});
const dev = () => ({ DATABASE_URL: process.env.DATABASE_URL });

const TAG = `nflimp-test-${process.pid}`;
const SEASONS = [2096, 2097];
let league; let afc = []; let nfc = []; const files = [];

/** 6 Wild Card games: each conference's 2v7, 3v6, 4v5, the better seed hosting. */
async function wildCard(season, tag) {
  const ids = [];
  let day = 16;
  for (const conf of [afc, nfc]) {
    for (const [h, a] of [[2, 7], [3, 6], [4, 5]]) {
      const [m] = await sql`
        INSERT INTO matches (league_id, slug, home_team_id, away_team_id, kickoff_at, status, season_year, season_phase, week)
        VALUES (${league}, ${`${TAG}-${tag}-${conf[h - 1].id}`}, ${conf[h - 1].id}, ${conf[a - 1].id},
                ${`${season}-01-${day}T21:30:00Z`}, 'scheduled', ${season}, 'POST', 1)
        RETURNING id`;
      ids.push(m.id);
      day = day === 18 ? 16 : day + 1;
    }
  }
  return ids;
}
async function seedRecords(season) {
  for (const conf of [afc, nfc]) {
    for (const [i, t] of conf.entries()) {
      await sql`
        INSERT INTO team_records (league_id, team_id, season, season_type, playoff_seed, conference, data_provider)
        VALUES (${league}, ${t.id}, ${season}, 'regular', ${i + 1}, ${t.current_conference}, 'nflimp-test')`;
    }
  }
}
async function sweep() {
  for (const season of SEASONS) {
    for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${season}`) {
      await sql`DELETE FROM contest_entries WHERE contest_id = ${c.id}`;
      await sql`DELETE FROM contests WHERE id = ${c.id}`;
    }
    await sql`DELETE FROM team_records WHERE league_id = ${league} AND season = ${season}`;
    await sql`DELETE FROM matches WHERE league_id = ${league} AND season_year = ${season}`;
  }
}

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'nfl' LIMIT 1`;
  await sweep();
  const all = await sql`SELECT id, slug, current_conference FROM teams WHERE league_id = ${league} AND current_conference IN ('AFC', 'NFC') ORDER BY id`;
  afc = all.filter((t) => t.current_conference === 'AFC').slice(0, 7);
  nfc = all.filter((t) => t.current_conference === 'NFC').slice(0, 7);
  assert.equal(afc.length + nfc.length, 14, 'DEV needs seven AFC and seven NFC clubs');
});
after(async () => {
  await sweep();
  const [{ n, r, c }] = await sql`
    SELECT (SELECT count(*)::int FROM matches WHERE slug LIKE ${`${TAG}-%`}) n,
           (SELECT count(*)::int FROM team_records WHERE league_id = ${league} AND season = ANY(${SEASONS})) r,
           (SELECT count(*)::int FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ANY(${SEASONS})) c`;
  assert.deepEqual({ n, r, c }, { n: 0, r: 0, c: 0 }, 'the fixture tears itself down');
  for (const f of files) rmSync(f, { force: true });
});

const snapshot = async (season) => ({
  stages: await sql`SELECT id, stage, updated_at FROM matches WHERE league_id = ${league} AND season_year = ${season} ORDER BY id`,
  records: (await sql`SELECT count(*)::int n FROM team_records WHERE league_id = ${league} AND season = ${season}`)[0].n,
  contests: (await sql`SELECT count(*)::int n FROM contests WHERE game_type = 'run' AND sport = 'nfl' AND season_year = ${season}`)[0].n,
});

test('--prod --apply with DATABASE_URL not PROD: refused before any query, with the right command', () => {
  const r = run({ PROD_DATABASE_URL: 'postgres://p:p@prod.example.invalid/db', DATABASE_URL: 'postgres://d:d@dev.example.invalid/db' }, ['--prod', '--apply', '2026']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /REFUSE: --prod --apply opens Run rounds through lib\/db\.js/);
  assert.match(r.stderr, /DATABASE_URL="\$PROD_DATABASE_URL" node scripts\/nfl-postseason-import\.mjs --prod --apply <season>/);
  assert.doesNotMatch(r.stdout, /TARGET/, 'refused before it named a target or opened a connection');
});

test('a season is required, and a seeds flag needs a file', () => {
  assert.match(run(dev(), []).stderr, /REFUSE: name a season/);
  assert.match(run(dev(), ['--seeds']).stderr, /REFUSE: name a season|REFUSE: --seeds needs a file/);
});

test('a bad seeds file is a refusal: a short conference, a club in the wrong conference, an unknown club', () => {
  const bad = (name, body) => { const f = stubPath(`${name}-${process.pid}.json`); files.push(f); writeFileSync(f, JSON.stringify(body)); return f; };
  const slugs = (l) => l.map((t) => t.slug);
  assert.match(run(dev(), ['--seeds', bad('short', { AFC: slugs(afc).slice(0, 6), NFC: slugs(nfc) }), '2097']).stderr, /REFUSE: AFC must list seven clubs/);
  assert.match(run(dev(), ['--seeds', bad('wrongconf', { AFC: [...slugs(afc).slice(0, 6), nfc[0].slug], NFC: slugs(nfc) }), '2097']).stderr, /is in the NFC/);
  assert.match(run(dev(), ['--seeds', bad('unknown', { AFC: [...slugs(afc).slice(0, 6), 'no-such-club-xyz'], NFC: slugs(nfc) }), '2097']).stderr, /matched 0 clubs/);
});

test('DRY RUN: reads the schedule, prints the round table and the field, writes nothing', async () => {
  await wildCard(2096, 'a');
  await seedRecords(2096);
  const before0 = await snapshot(2096);
  const r = run(dev(), ['2096']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /DRY RUN/);
  assert.match(r.stdout, /Wild Card\s+6/);
  assert.match(r.stdout, /seeds 14 clubs \(standings\)/);
  assert.match(r.stdout, /AFC: 1 .* 7 /);
  assert.match(r.stdout, /would write 6 stage\(s\)/);
  assert.match(r.stdout, /DRY RUN ONLY/);
  assert.doesNotMatch(r.stdout, /APPLIED|!! FIELD|!! SEEDS vs GAMES/);
  assert.deepEqual(await snapshot(2096), before0, 'stage, seeds and contests are untouched');
});

test('--apply STAGES BY WEEK (a Pro Bowl week left alone) and OPENS THE WILD CARD: the two 1 seeds on a bye', async () => {
  // the Super Bowl (week 5) and a Pro Bowl (week 4) beside the Wild Card
  const sb = await sql`
    INSERT INTO matches (league_id, slug, home_team_id, away_team_id, kickoff_at, status, season_year, season_phase, week)
    VALUES (${league}, ${`${TAG}-sb`}, ${afc[0].id}, ${nfc[0].id}, '2096-02-14T23:30:00Z', 'scheduled', 2096, 'POST', 5),
           (${league}, ${`${TAG}-pro`}, ${afc[1].id}, ${nfc[1].id}, '2096-02-07T23:30:00Z', 'scheduled', 2096, 'POST', 4)
    RETURNING id, slug`;
  const out = run(dev(), ['--apply', '2096']);
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /Super Bowl LXI\s+1/);
  assert.match(out.stdout, /NOT THE BRACKET/);
  assert.match(out.stdout, /APPLIED {2}staged 7 \| seeds 0 \| unplaced 0/);
  assert.match(out.stdout, /wild_card\s+CREATED id=\d+ · 12 clubs alive of 14/);
  assert.match(out.stdout, /divisional\s+no-series-yet/);
  assert.doesNotMatch(out.stdout, /HELD/);

  const stages = Object.fromEntries((await sql`SELECT slug, stage FROM matches WHERE league_id = ${league} AND season_year = 2096`).map((m) => [m.slug.replace(`${TAG}-`, ''), m.stage]));
  assert.equal(Object.values(stages).filter((s) => s === 'wild_card').length, 6);
  assert.equal(stages.sb, 'super_bowl');
  assert.equal(stages.pro, null, 'the Pro Bowl week is not the bracket: never staged');

  const [c] = await sql`
    SELECT id, sport, week, board, meta, locks_at, settles_at FROM contests
     WHERE game_type = 'run' AND sport = 'nfl' AND season_year = 2096 AND week = 1`;
  assert.ok(c, 'the round exists');
  assert.equal(c.meta.round, 'wild_card');
  assert.equal(c.meta.label, 'Wild Card');
  assert.equal(c.meta.matchIds.length, 6);
  const byes = c.board.filter((x) => x.bye);
  assert.deepEqual(byes.map((x) => x.seed), [1, 1], 'one 1 seed in each conference');
  assert.deepEqual(byes.map((x) => x.teamId).sort((a, b) => a - b), [afc[0].id, nfc[0].id].sort((a, b) => a - b));
  assert.deepEqual(c.board.filter((x) => !x.bye).map((x) => x.seed).sort((a, b) => a - b), [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
  assert.equal(c.board.find((x) => !x.bye).bestOf, 1, 'best-of-1');
  assert.equal(new Date(c.settles_at) - new Date(c.locks_at), 14 * 86_400_000, 'settleDays 14');
  assert.equal(new Date(c.locks_at).toISOString(), '2096-01-16T21:30:00.000Z', 'the lock is the first kickoff');

  // a second run is idempotent: nothing to stage, the round exists
  const again = run(dev(), ['--apply', '2096']);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.match(again.stdout, /APPLIED {2}staged 0/);
  assert.match(again.stdout, /wild_card\s+exists id=\d+/);
  assert.equal(sb.length, 2);
});

test('NO USABLE SEEDS: the games are STAGED, the opening is HELD - and a hand-entered field opens it', async () => {
  await wildCard(2097, 'b');
  const out = run(dev(), ['--apply', '2097']);
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /!! FIELD AFC seed 1 missing/);
  assert.match(out.stdout, /APPLIED {2}staged 6 \| seeds 0/);
  assert.match(out.stdout, /HELD {2}run rounds not opened: seeds not usable for the Wild Card/);
  assert.doesNotMatch(out.stdout, /CREATED/);
  assert.equal((await snapshot(2097)).contests, 0, 'no round while the field is not whole');
  assert.equal((await sql`SELECT count(*)::int n FROM matches WHERE league_id = ${league} AND season_year = 2097 AND stage = 'wild_card'`)[0].n, 6);

  // the hand-entered field, in seed order per conference
  const f = stubPath(`seeds-ok-${process.pid}.json`); files.push(f);
  writeFileSync(f, JSON.stringify({ AFC: afc.map((t) => t.slug), NFC: nfc.map((t) => t.slug) }));
  const dry = run(dev(), ['--seeds', f, '2097']);
  assert.match(dry.stdout, /seeds 14 clubs \(hand-entered\)/);
  assert.doesNotMatch(dry.stdout, /!! FIELD|!! SEEDS vs GAMES/);
  const applied = run(dev(), ['--apply', '--seeds', f, '2097']);
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.match(applied.stdout, /APPLIED {2}staged 0 \| seeds 14 \| unplaced 0/);
  assert.match(applied.stdout, /wild_card\s+CREATED id=\d+ · 12 clubs alive of 14/);
  const seeds = await sql`SELECT playoff_seed FROM team_records WHERE league_id = ${league} AND season = 2097 ORDER BY playoff_seed`;
  assert.deepEqual(seeds.map((s) => s.playoff_seed), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
});

test('SEEDS THAT CONTRADICT THE GAMES are reported and hold the opening of a round that is not yet open', async () => {
  // season 2096's Wild Card is open; build the contradiction on a fresh view: swap the AFC 2 and 3 seeds in a hand file
  const swapped = afc.map((t) => t.slug); [swapped[1], swapped[2]] = [swapped[2], swapped[1]];
  const f = stubPath(`seeds-swapped-${process.pid}.json`); files.push(f);
  writeFileSync(f, JSON.stringify({ AFC: swapped, NFC: nfc.map((t) => t.slug) }));
  const dry = run(dev(), ['--seeds', f, '2097']);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /!! SEEDS vs GAMES .*are not a Wild Card pairing/);
  assert.doesNotMatch(dry.stdout, /HELD/, 'a dry run opens nothing, so holds nothing; 2097\'s round is already open anyway');
});
