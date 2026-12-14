// lib/testing/fixtureMarkLeagues.test.mjs - fixtureMark's league side (7 Dec 2026):
//   1. sweepStaleLeagues removes a DEAD run's leagues of the family, with the contests that hang
//      off them, and leaves a live run's rows and other families alone;
//   2. GUARD: every lib/pickem test that inserts a league names it through fixtureMark and sweeps
//      before it seeds - so a cancelled CI run can never again block the next one on
//      leagues_slug_key (the receipt is in fixtureMark.mjs at sweepStaleLeagues).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureMark, sweepStaleLeagues } from './fixtureMark.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..', '..');
(function loadEnv(p) {
  let t; try { t = readFileSync(p, 'utf8'); } catch { return; }
  for (const line of t.split('\n')) {
    const s = line.trim(); if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('='); if (eq < 0) continue;
    const k = s.slice(0, eq).trim(); let v = s.slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
})(path.resolve(REPO, '.env.local'));

const { sql } = await import('../db.js');

const MARK = fixtureMark('fxleaguesweeptest');
const OTHER = fixtureMark('fxleaguesweepother');
const made = [];

const mkLeague = async (slug, ageHours) => {
  const id = (await sql`INSERT INTO leagues (slug, name, sport, external_ids, metadata, created_at)
    VALUES (${slug}, ${slug}, 'cfb', '{}'::jsonb, '{}'::jsonb, now() - make_interval(hours => ${ageHours}))
    RETURNING id`)[0].id;
  made.push(id);
  return id;
};

after(async () => {
  await sql`DELETE FROM contests WHERE sport LIKE ${MARK.staleSlugLike} OR sport LIKE ${OTHER.staleSlugLike}`;
  await sql`DELETE FROM leagues WHERE id = ANY(${made})`;
  const left = await sql`SELECT count(*)::int n FROM leagues WHERE id = ANY(${made})`;
  assert.equal(left[0].n, 0, 'the test removes its own leagues');
});

test('sweepStaleLeagues: a dead run\'s league goes with its matches and contests; live and other families stay', async () => {
  // a DEAD run of this family, two hours old: league, team, match, a board by sport, a contest by match_id
  const deadSlug = `${MARK.family}-deadrun-cfb`;
  const dead = await mkLeague(deadSlug, 2);
  const t = (await sql`INSERT INTO teams (league_id, slug, name, short_name, external_ids, metadata)
    VALUES (${dead}, 'fx-t', 'T', 'T', '{}'::jsonb, '{}'::jsonb) RETURNING id`)[0].id;
  const match = (await sql`INSERT INTO matches (league_id, slug, kickoff_at, status, home_team_id, away_team_id,
      season_year, season_phase, week, external_ids, metadata)
    VALUES (${dead}, ${`${MARK.family}-deadrun-g1`}, '2031-09-06T16:00:00Z', 'final', ${t}, ${t},
      2031, 'REG', 1, '{}'::jsonb, '{}'::jsonb) RETURNING id`)[0].id;
  await sql`INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at)
    VALUES ('pickem', ${deadSlug}, 2031, 1, '[]'::jsonb, '2031-09-02T13:00:00Z', '2031-09-06T16:00:00Z')`;
  await sql`INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, match_id)
    VALUES ('pickem', ${MARK.slug('bymatch')}, 2031, 1, '[]'::jsonb, '2031-09-02T13:00:00Z', '2031-09-06T16:00:00Z', ${match})`;
  // THIS run of the family (fresh) and a different family that is just as old: both must survive
  const live = await mkLeague(MARK.slug('cfb'), 0);
  const other = await mkLeague(OTHER.slug('cfb'), 2);

  assert.equal(await sweepStaleLeagues(sql, MARK), 1, 'exactly the dead league');

  const leagues = (await sql`SELECT id FROM leagues WHERE id = ANY(${[dead, live, other]})`).map((r) => r.id).sort();
  assert.deepEqual(leagues, [live, other].sort(), 'the dead league went; the live run and the other family stayed');
  assert.equal((await sql`SELECT count(*)::int n FROM matches WHERE id = ${match}`)[0].n, 0, 'its match cascaded');
  assert.equal((await sql`SELECT count(*)::int n FROM contests WHERE sport = ${deadSlug} OR match_id = ${match}`)[0].n, 0,
    'the board by sport and the contest on its match went first');
  assert.equal(await sweepStaleLeagues(sql, MARK), 0, 'a second sweep finds nothing');
});

test('GUARD: every lib/pickem DB test names its league through fixtureMark and sweeps before it seeds', () => {
  const dir = path.join(REPO, 'lib', 'pickem');
  const files = readdirSync(dir).filter((f) => f.endsWith('.test.mjs'))
    .filter((f) => /INSERT INTO leagues/.test(readFileSync(path.join(dir, f), 'utf8')));
  assert.ok(files.length >= 5, `the five Pick'em fixture files are found (got ${files.join(', ')})`);
  const bad = [];
  for (const f of files) {
    const s = readFileSync(path.join(dir, f), 'utf8');
    const sweep = s.indexOf('await sweepStaleLeagues(sql, MARK)');
    const firstInsert = s.indexOf('INSERT INTO leagues');
    if (!/fixtureMark\('[a-z0-9]+'\)/.test(s)) bad.push(`${f}: no fixtureMark`);
    if (sweep < 0 || sweep > firstInsert) bad.push(`${f}: no sweepStaleLeagues before the first league insert`);
    if (/['"`]pickemtest[\w-]*['"`]/.test(s.replace(/fixtureMark\('[a-z0-9]+'\)/g, ''))) bad.push(`${f}: a fixed 'pickemtest...' name`);
  }
  assert.deepEqual(bad, []);
});
