// lib/standings/cfbKeepSeed.test.mjs - the hourly CFBD records sync never clears a stored CFP seed.
// Receipt: 7 Dec 2026 03:20Z, the sync wrote CFBD's NULL over the 12 seeds the postseason import stored.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sql } from '../db.js';
import { upsertRecords } from './cfb.js';

const SEASON = 2091; // far outside any real season
let leagueId; let teamId;

before(async () => {
  [{ id: leagueId }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb' LIMIT 1`;
  [{ id: teamId }] = await sql`SELECT id FROM teams WHERE league_id = ${leagueId} ORDER BY id LIMIT 1`;
  await sql`DELETE FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
});
after(async () => {
  await sql`DELETE FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  const [{ n }] = await sql`SELECT count(*)::int n FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  assert.equal(n, 0);
});

const row = (seed) => ({ league_id: leagueId, team_id: teamId, season: SEASON, season_type: 'regular',
  wins: 11, losses: 1, ties: 0, playoff_seed: seed, data_provider: 'cfbd' });

test('keepStoredSeed: a NULL from the provider keeps the stored seed; a value still writes', async () => {
  await upsertRecords([row(null)], { emitWire: false, keepStoredSeed: true });
  await sql`UPDATE team_records SET playoff_seed = 3 WHERE league_id = ${leagueId} AND season = ${SEASON}`; // the import's write
  await upsertRecords([row(null)], { emitWire: false, keepStoredSeed: true });
  let [r] = await sql`SELECT playoff_seed, wins FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  assert.equal(r.playoff_seed, 3, 'the hourly sync must not erase the seed');
  await upsertRecords([row(5)], { emitWire: false, keepStoredSeed: true });
  [r] = await sql`SELECT playoff_seed FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  assert.equal(r.playoff_seed, 5);
});

test('without the option (the NFL caller) the provider value still replaces it, as before', async () => {
  await upsertRecords([row(null)], { emitWire: false });
  const [r] = await sql`SELECT playoff_seed FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  assert.equal(r.playoff_seed, null);
});

test('the CFB sync is the caller that keeps it', () => {
  const src = fs.readFileSync(new URL('./cfb.js', import.meta.url), 'utf8');
  assert.match(src, /upsertRecords\(batch, \{ keepStoredSeed: true \}\)/);
  assert.doesNotMatch(fs.readFileSync(new URL('./nfl.js', import.meta.url), 'utf8'), /keepStoredSeed/);
});
