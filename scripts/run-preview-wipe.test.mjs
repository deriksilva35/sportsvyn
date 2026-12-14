// scripts/run-preview-wipe.test.mjs - the wipe on DEV only: a real preview round (ensureRunPreviewDay, CFB,
// sentinel season 2095) with an entry, a snapshot and a push ledger row, settled, then wiped. The undo file
// goes to a temp HOME, never ~/undo. The refusals are asserted on rounds that must survive.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadEnvFile } from './player-status-apply.mjs';
import { refusal, parseArgs, undoPath, childTables, KEEP } from './run-preview-wipe.mjs';

loadEnvFile();
const { neon } = await import('@neondatabase/serverless');
const sql = neon(process.env.DATABASE_URL);
const { ensureRunPreviewDay } = await import('../lib/run/preview.js');
const { wipe } = await import('./run-preview-wipe.mjs');

const SEASON = 2095;
const TAG = `runwipe-${process.pid}-${Date.now()}`;
const dayAt = (n) => new Date(Date.UTC(2095, 0, 1) + ((Date.now() % 3000) + n) * 86_400_000).toISOString().slice(0, 10);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'runwipe-'));
const made = { matches: [], contests: [], users: [], leagues: [] };
const quiet = () => {};
let league; let teams; let userId;

const countFor = async (id) => (await sql`
  SELECT (SELECT count(*)::int FROM contests WHERE id = ${id}) c,
         (SELECT count(*)::int FROM contest_entries WHERE contest_id = ${id}) e,
         (SELECT count(*)::int FROM live_board_snapshots WHERE contest_id = ${id}) s,
         (SELECT count(*)::int FROM sync_runs WHERE source = 'push' AND summary->>'eventId' = ${`run-settled:${id}`}) r`)[0];

async function previewRound(tag, day) {
  const [m] = await sql`
    INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase, home_team_id, away_team_id, metadata)
    VALUES (${league}, ${`${TAG}-${tag}`}, ${`${day}T20:00:00Z`}, 'final', ${SEASON}, 'POST', ${teams[0]}, ${teams[1]}, '{}'::jsonb)
    RETURNING id`;
  made.matches.push(m.id);
  const r = await ensureRunPreviewDay({ season: SEASON, day, sport: 'cfb', matchIds: [m.id], label: `Wipe test ${tag}`, fileHouse: false });
  assert.ok(r.id, `round created (${JSON.stringify(r)})`);
  made.contests.push(r.id);
  return r.id;
}

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  teams = (await sql`SELECT id FROM teams WHERE league_id = ${league} ORDER BY id LIMIT 4`).map((r) => r.id);
  [{ id: userId }] = await sql`INSERT INTO users (handle, name, first_seen_context) VALUES (${TAG}, 'Run wipe sentinel', 'test') RETURNING id`;
  made.users.push(userId);
});

after(async () => {
  await sql`DELETE FROM sync_runs WHERE source = 'push' AND summary->>'eventId' = ANY(${made.contests.map((i) => `run-settled:${i}`)})`;
  await sql`DELETE FROM contests WHERE id = ANY(${made.contests})`;
  await sql`DELETE FROM matches WHERE id = ANY(${made.matches})`;
  await sql`DELETE FROM player_leagues WHERE id = ANY(${made.leagues})`;
  await sql`DELETE FROM users WHERE id = ANY(${made.users})`;
  const [left] = await sql`SELECT (SELECT count(*)::int FROM contests WHERE id = ANY(${made.contests})) c, (SELECT count(*)::int FROM matches WHERE id = ANY(${made.matches})) m, (SELECT count(*)::int FROM users WHERE id = ANY(${made.users})) u`;
  assert.deepEqual(left, { c: 0, m: 0, u: 0 }, 'teardown removed every fixture');
  fs.rmSync(home, { recursive: true, force: true });
});

test('pure: the gates and the flags', () => {
  const ok = { game_type: 'run', meta: { preview: true }, settled: true };
  assert.equal(refusal(ok), null);
  assert.match(refusal(null), /no such contest/);
  assert.match(refusal({ ...ok, game_type: 'pickem' }), /not a Run round/);
  assert.match(refusal({ ...ok, meta: {} }), /not a preview/);
  assert.match(refusal({ ...ok, settled: false }), /not settled/);
  assert.deepEqual(parseArgs(['--contest', '7', '--apply']), { prod: false, apply: true, contest: 7 });
  assert.throws(() => parseArgs(['--apply']), /--contest/);
  assert.throws(() => parseArgs(['--contest', '7', '--force-unsettled']), /unexpected/);
  assert.equal(undoPath(7, 'dev', new Date('2026-12-01T23:59:59Z'), '/h'), '/h/undo/2026-12-01-run-preview-wipe-7-dev.jsonl');
});

test('DEV: dry run writes nothing; --apply writes the undo file, then removes every row', async () => {
  const id = await previewRound('a', dayAt(0));
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup, score) VALUES (${id}, ${userId}, '{"qb":{"playerId":"1","teamId":1,"name":"X"}}'::jsonb, 12)`;
  await sql`INSERT INTO live_board_snapshots (contest_id, user_id, points, rank) VALUES (${id}, ${userId}, 12, 1)`;
  await sql`INSERT INTO sync_runs (source, kind, started_at, ok, summary) VALUES ('push', 'event', now(), true, ${JSON.stringify({ eventId: `run-settled:${id}`, outcome: 'sent' })}::jsonb)`;
  await sql`UPDATE contests SET settled = true WHERE id = ${id}`;
  assert.deepEqual(await countFor(id), { c: 1, e: 1, s: 1, r: 1 });

  const dry = await wipe({ sql, contestId: id, home, log: quiet });
  assert.equal(dry.applied, false);
  assert.equal(dry.counts.contest_entries, 1);
  assert.equal(dry.counts.live_board_snapshots, 1);
  assert.equal(dry.counts.sync_runs, 1);
  assert.equal(dry.counts.contests, 1);
  assert.deepEqual(await countFor(id), { c: 1, e: 1, s: 1, r: 1 }, 'a dry run deletes nothing');
  assert.equal(fs.existsSync(path.join(home, 'undo')), false, 'and writes no undo file');

  const done = await wipe({ sql, contestId: id, home, target: 'dev', apply: true, now: new Date('2026-12-01T10:00:00Z'), log: quiet });
  assert.equal(done.ok, true);
  assert.deepEqual(await countFor(id), { c: 0, e: 0, s: 0, r: 0 }, 'the DB has none');
  const file = path.join(home, 'undo', `2026-12-01-run-preview-wipe-${id}-dev.jsonl`);
  assert.equal(done.undoFile, file);
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const by = (t) => rows.filter((x) => x.table === t);
  assert.equal(by('contests').length, 1);
  assert.equal(by('contests')[0].row.id, id);
  assert.equal(by('contest_entries')[0].row.lineup.qb.name, 'X', 'full row JSON');
  assert.equal(by('live_board_snapshots').length, 1);
  assert.equal(by('sync_runs').length, 1);
  assert.equal(rows.length, 4);
  assert.equal(rows.findIndex((x) => x.table === 'contests'), rows.length - 1, 'the contest is last');
});

test('DEV: refuses an unsettled preview, a non-preview run round and a non-run contest - and deletes nothing', async () => {
  const id = await previewRound('b', dayAt(1));
  const unsettled = await wipe({ sql, contestId: id, home, apply: true, log: quiet });
  assert.equal(unsettled.ok, false);
  assert.match(unsettled.reason, /not settled/);

  const wk = 900 + (process.pid % 90);
  const [real] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, settled, meta)
    VALUES ('run', 'cfb', ${SEASON}, ${wk}, '[]'::jsonb, now(), now(), now(), true, '{}'::jsonb) RETURNING id`;
  made.contests.push(real.id);
  assert.match((await wipe({ sql, contestId: real.id, home, apply: true, log: quiet })).reason, /not a preview/);

  const [other] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, settled, meta)
    VALUES ('weekly', 'cfb', ${SEASON}, ${wk}, '[]'::jsonb, now(), now(), now(), true, '{"preview":true}'::jsonb) RETURNING id`;
  made.contests.push(other.id);
  assert.match((await wipe({ sql, contestId: other.id, home, apply: true, log: quiet })).reason, /not a Run round/);

  assert.equal((await wipe({ sql, contestId: 2147483000, home, apply: true, log: quiet })).reason, 'no such contest');
  assert.equal((await sql`SELECT count(*)::int n FROM contests WHERE id = ANY(${[id, real.id, other.id]})`)[0].n, 3, 'all three survive');
  const files = fs.existsSync(path.join(home, 'undo')) ? fs.readdirSync(path.join(home, 'undo')) : [];
  assert.equal(files.filter((f) => [id, real.id, other.id].some((n) => f.includes(`-wipe-${n}-`))).length, 0, 'no undo file for any refusal');
});

test('pure: a league table that ever gains an FK to contests is REFUSED, never wiped (3 Dec)', async () => {
  for (const t of ['player_leagues', 'public.league_members', 'player_league_games', 'league_events']) assert.match(t, KEEP, t);
  for (const t of ['contest_entries', 'live_board_snapshots', 'draft_contest_boards']) assert.doesNotMatch(t, KEEP, t);
  const fake = { query: async () => [{ tbl: 'public.contest_entries', col: 'contest_id', width: 1 }, { tbl: 'public.league_members', col: 'contest_id', width: 1 }] };
  await assert.rejects(() => childTables(fake), /a league table now references contests/);
});

test('DEV: LEAGUES SURVIVE THE WIPE - the league, its members, its join code and invite token (3 Dec)', async () => {
  const { createRunLeague } = await import('../lib/leagues/core.js');
  const [{ id: friend }] = await sql`INSERT INTO users (handle, name, first_seen_context) VALUES (${`${TAG}-f`}, 'Run wipe friend', 'test') RETURNING id`;
  made.users.push(friend);
  const lg = await createRunLeague(userId, `Wipe keep ${process.pid}`, { sport: 'cfb', season: SEASON });
  assert.equal(lg.ok, true, JSON.stringify(lg));
  const leagueId = lg.leagueId ?? lg.id ?? lg.league?.id;
  made.leagues.push(leagueId);
  await sql`INSERT INTO league_members (league_id, user_id) VALUES (${leagueId}, ${friend}) ON CONFLICT DO NOTHING`;
  const before = (await sql`SELECT join_code, invite_token, (SELECT count(*)::int FROM league_members WHERE league_id = ${leagueId}) AS members FROM player_leagues WHERE id = ${leagueId}`)[0];
  assert.equal(before.members, 2);

  const id = await previewRound('keep', dayAt(9));
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup, score) VALUES (${id}, ${friend}, '{"qb":{"playerId":"1","teamId":1,"name":"X"}}'::jsonb, 7)`;
  // JOIN-FIRST (migration 162): the friend's LEAGUE six for the round is a contests child, so it goes with the round.
  const [{ jf }] = await sql`SELECT to_regclass('public.run_league_sixes') IS NOT NULL AS jf`;
  if (jf) await sql`INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked, lineup) VALUES (${id}, ${friend}, ${leagueId}, false, '{"qb":{"playerId":"2","teamId":1,"name":"Y"}}'::jsonb)`;
  await sql`UPDATE contests SET settled = true WHERE id = ${id}`;
  const done = await wipe({ sql, contestId: id, home, target: 'dev', apply: true, log: quiet });
  assert.equal(done.ok, true);
  assert.equal((await countFor(id)).e, 0, 'the test round\'s picks are gone');
  if (jf) {
    assert.equal(done.counts.run_league_sixes ?? done.counts['public.run_league_sixes'], 1, 'the league six was in the plan');
    assert.equal((await sql`SELECT count(*)::int AS n FROM run_league_sixes WHERE contest_id = ${id}`)[0].n, 0, 'and is gone');
  }
  const after = (await sql`SELECT join_code, invite_token, (SELECT count(*)::int FROM league_members WHERE league_id = ${leagueId}) AS members FROM player_leagues WHERE id = ${leagueId}`)[0];
  assert.deepEqual(after, before, 'league, members, join code and invite token unchanged');
  assert.ok(!Object.keys(done.counts).some((t) => KEEP.test(t)), 'no league table in the plan');
});
