// lib/standings/cfbSyncKeepSeed.test.mjs - END TO END: the CFB standings sync itself cannot null a stored
// CFP seed. cfbKeepSeed.test.mjs pins upsertRecords' option and reads cfb.js's source for the caller; this
// runs syncCfbRecords() - the function the hourly /api/cron/standings-cfb calls - against a fake CFBD
// /records payload (which, like the real one, carries no seed) and reads the row back.
// Receipt: 7 Dec 2026, every hourly run from the evening of 6 Dec to 03:20Z nulled the 12 committee seeds.
// DEV, season 2085 (no real season); after() removes the row and asserts it did.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from '../db.js';
import { syncCfbRecords } from './cfb.js';

const SEASON = 2085;
let leagueId; let team;

// The fake payload's record equals the stored one, so the sync's wire emit sees no W-L flip and writes nothing.
const payload = () => [{
  year: SEASON, teamId: Number(team.pid), team: team.name, classification: 'fbs', conference: 'SEC', division: null,
  total: { games: 13, wins: 12, losses: 1, ties: 0 },
  conferenceGames: { games: 9, wins: 8, losses: 1, ties: 0 },
}];

before(async () => {
  [{ id: leagueId }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb' LIMIT 1`;
  [team] = await sql`
    SELECT id, name, external_ids->>'cfbd_team_id' AS pid FROM teams
     WHERE league_id = ${leagueId} AND external_ids ? 'cfbd_team_id' ORDER BY id LIMIT 1`;
  assert.ok(team, 'DEV has a cfb team mapped to a CFBD id');
  await sql`DELETE FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  // What the postseason import stores on selection day: the record plus the committee seed.
  await sql`
    INSERT INTO team_records (league_id, team_id, season, season_type, wins, losses, ties, playoff_seed, data_provider)
    VALUES (${leagueId}, ${team.id}, ${SEASON}, 'regular', 12, 1, 0, 4, 'cfbd')`;
});

after(async () => {
  await sql`DELETE FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  const [{ n }] = await sql`SELECT count(*)::int n FROM team_records WHERE league_id = ${leagueId} AND season = ${SEASON}`;
  assert.equal(n, 0);
});

test('syncCfbRecords with a seedless CFBD payload keeps the stored playoff_seed and still writes the record', async () => {
  const s = await syncCfbRecords(leagueId, SEASON, { fetchRecords: async () => payload() });
  assert.equal(s.matched, 1);
  assert.equal(s.written, 1);
  const [r] = await sql`
    SELECT playoff_seed, wins, losses, conf_wins, conference, data_provider_synced_at FROM team_records
     WHERE league_id = ${leagueId} AND team_id = ${team.id} AND season = ${SEASON}`;
  assert.equal(r.playoff_seed, 4, 'the hourly sync must not null the committee seed');
  assert.equal(r.conf_wins, 8, 'the sync did write: the conference split came from the payload');
  assert.equal(r.conference, 'SEC');
  assert.ok(r.data_provider_synced_at, 'stamped by the sync');
  // a second hourly run changes nothing about the seed
  await syncCfbRecords(leagueId, SEASON, { fetchRecords: async () => payload() });
  const [again] = await sql`SELECT playoff_seed FROM team_records WHERE league_id = ${leagueId} AND team_id = ${team.id} AND season = ${SEASON}`;
  assert.equal(again.playoff_seed, 4);
});
