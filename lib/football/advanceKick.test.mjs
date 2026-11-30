// lib/football/advanceKick.test.mjs - the stage-over detector on a DEV fixture (run-cfp-1).
//
// Real rows, real query: CFB postseason games in season 2099 (no real game will
// ever be there), slugs carrying "test" so scripts/dev-orphan-sweep.mjs lists any
// a killed run leaves behind. The launcher is a stub that records its calls - no
// systemd unit is ever created by this file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from '../db.js';
import { kickIfStageDone, systemdKick } from './advanceKick.js';
import { KICK_DELAY_SEC } from './advance.js';

const TAG = `cfbadv-test-${process.pid}`;
const SEASON = 2099;
let league; let home; let away; const made = [];

const NOTE = { first_round: 'College Football Playoff First Round Game', quarterfinal: 'College Football Playoff Quarterfinal at the Rose Bowl', semifinal: 'College Football Playoff Semifinal at the Peach Bowl' };

/** A CFB postseason row. `how` is how its round is known: 'stage' (written), 'playoff' or 'notes' (CFBD's, not yet staged). */
async function game(slug, status, stage, how = 'stage', kickoff = '2099-12-18T22:00:00Z') {
  const meta = how === 'playoff' ? { cfbd_playoff: { round: stage } } : how === 'notes' ? { cfbd_notes: NOTE[stage] } : {};
  const [m] = await sql`
    INSERT INTO matches (league_id, slug, home_team_id, away_team_id, kickoff_at, status, season_year, season_phase, stage, metadata)
    VALUES (${league}, ${`${TAG}-${slug}`}, ${home}, ${away}, ${kickoff}, ${status}, ${SEASON}, 'POST',
            ${how === 'stage' ? stage : null}, ${JSON.stringify(meta)}::jsonb)
    RETURNING id`;
  made.push(m.id); return m.id;
}
const setStatus = (id, status) => sql`UPDATE matches SET status = ${status} WHERE id = ${id}`;
const launcher = () => { const calls = []; return { calls, launch: async (season, stage) => { calls.push([season, stage]); return { ok: true }; } }; };

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb' LIMIT 1`;
  const teams = await sql`SELECT id FROM teams WHERE league_id = ${league} ORDER BY id LIMIT 2`;
  [home, away] = teams.map((t) => t.id);
});
after(async () => {
  await sql`DELETE FROM matches WHERE id = ANY(${made}::int[])`;
  const [{ n }] = await sql`SELECT count(*)::int n FROM matches WHERE slug LIKE ${`${TAG}-%`}`;
  assert.equal(n, 0, 'the fixture tears itself down');
});

test('the first round: three of four final -> no fire; the last final -> fire exactly once, keyed by stage', async () => {
  const ids = [];
  for (let i = 1; i <= 4; i++) ids.push(await game(`fr${i}`, i < 4 ? 'final' : 'live', 'first_round'));
  const { calls, launch } = launcher(); const fired = new Set();
  let r = await kickIfStageDone(sql, [ids[0]], { launch, fired });
  assert.deepEqual(r, [{ season: SEASON, stage: 'first_round', fired: false, reason: 'stage-not-done' }]);
  assert.equal(calls.length, 0);
  await setStatus(ids[3], 'final');
  r = await kickIfStageDone(sql, [ids[3]], { launch, fired });
  assert.deepEqual(r, [{ season: SEASON, stage: 'first_round', fired: true, reason: 'kicked' }]);
  assert.deepEqual(calls, [[SEASON, 'first_round']]);
  r = await kickIfStageDone(sql, ids, { launch, fired });
  assert.deepEqual(r, [{ season: SEASON, stage: 'first_round', fired: false, reason: 'already-kicked' }]);
  assert.equal(calls.length, 1, 'once');
});

test('a quarterfinal split over two days: Dec 30 final, Jan 1 still to play -> no fire; all final -> fire', async () => {
  const a = await game('qf1', 'final', 'quarterfinal', 'stage', '2099-12-30T22:00:00Z');
  const b = await game('qf2', 'final', 'quarterfinal', 'stage', '2099-12-31T02:00:00Z');
  const c = await game('qf3', 'scheduled', 'quarterfinal', 'stage', '2100-01-01T18:00:00Z');
  const d = await game('qf4', 'scheduled', 'quarterfinal', 'stage', '2100-01-01T22:00:00Z');
  const { calls, launch } = launcher(); const fired = new Set();
  assert.equal((await kickIfStageDone(sql, [a, b], { launch, fired }))[0].reason, 'stage-not-done');
  await setStatus(c, 'final'); await setStatus(d, 'final');
  assert.equal((await kickIfStageDone(sql, [d], { launch, fired }))[0].reason, 'kicked');
  assert.deepEqual(calls, [[SEASON, 'quarterfinal']]);
});

test('a round not yet staged is read from what CFBD named (playoff.round, then notes): the first kick does not wait for the import it starts', async () => {
  // the final: one game, its stage not written, the round in the playoff object
  const f = await game('final', 'final', 'final', 'playoff');
  const { calls, launch } = launcher();
  assert.equal((await kickIfStageDone(sql, [f], { launch, fired: new Set() }))[0].reason, 'kicked');
  assert.deepEqual(calls, [[SEASON, 'final']]);
  // and by notes
  const ids = [];
  for (let i = 1; i <= 2; i++) ids.push(await game(`sfn${i}`, 'final', 'semifinal', 'notes')); // CFBD's notes only, 2 of 2
  const other = launcher();
  assert.equal((await kickIfStageDone(sql, ids, { launch: other.launch, fired: new Set() }))[0].reason, 'kicked');
});

test('a bowl, a non-CFB id and an empty list start nothing', async () => {
  const [{ id: bowl }] = await sql`
    INSERT INTO matches (league_id, slug, home_team_id, away_team_id, kickoff_at, status, season_year, season_phase, metadata)
    VALUES (${league}, ${`${TAG}-bowl`}, ${home}, ${away}, '2099-12-27T22:00:00Z', 'final', ${SEASON}, 'POST', '{"cfbd_notes":"Cricket Celebration Bowl"}'::jsonb)
    RETURNING id`;
  made.push(bowl);
  const { calls, launch } = launcher();
  assert.deepEqual(await kickIfStageDone(sql, [bowl], { launch, fired: new Set() }), []);
  assert.deepEqual(await kickIfStageDone(sql, [], { launch, fired: new Set() }), []);
  assert.equal(calls.length, 0);
});

test('a failed kick is reported, not thrown, and is not retried by this process', async () => {
  const id = await game('fail-sf1', 'final', 'semifinal'); const id2 = await game('fail-sf2', 'final', 'semifinal');
  // a different season so the key is fresh
  await sql`UPDATE matches SET season_year = 2096 WHERE id = ANY(${[id, id2]}::int[])`;
  const logs = []; const fired = new Set();
  const launch = async () => { throw new Error('systemd-run missing'); };
  const r = await kickIfStageDone(sql, [id], { launch, fired, log: (m) => logs.push(m) });
  assert.deepEqual(r, [{ season: 2096, stage: 'semifinal', fired: false, reason: 'kick-failed' }]);
  assert.match(logs[0], /advance kick FAILED \(systemd-run missing\) - the daily timer will run it/);
});

test('systemdKick names the unit for season and stage and starts the cfb-advance event unit', async () => {
  const calls = [];
  const spawn = { spawnSync: (cmd, argv) => { calls.push({ cmd, argv }); return { status: 0, stdout: '', stderr: '' }; } };
  const r = await systemdKick(2026, 'quarterfinal', { spawn });
  assert.equal(r.ok, true);
  const { cmd, argv } = calls[0];
  assert.equal(cmd, 'systemd-run');
  assert.ok(argv.includes('--unit=sportsvyn-cfb-advance-kick-2026-quarterfinal'));
  assert.ok(argv.includes(`--on-active=${KICK_DELAY_SEC}`));
  assert.deepEqual(argv.slice(-4), ['systemctl', '--user', 'start', 'sportsvyn-cfb-advance@event.service']);
});
