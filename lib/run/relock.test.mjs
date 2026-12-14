// lib/run/relock.test.mjs - a Run round's locks_at follows its kickoffs (watcher v1.5.11: CrewOS reads it
// to schedule cfp-status 3 h before each CFP lock). Pure rule + a DEV round-trip on sentinel season 2095.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { roundLockFrom, relockDecision } from './relock.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const H = 3_600_000;
const NOW = new Date('2026-12-10T12:00:00Z');
const g = (kickoff_at, extra = {}) => ({ status: 'scheduled', kickoff_at, kickoff_tbd: false, ...extra });

test('the lock is the earliest real kickoff still to be played', () => {
  assert.deepEqual(roundLockFrom([g('2026-12-20T01:00:00Z'), g('2026-12-19T01:00:00Z'), g('2026-12-19T17:00:00Z')]),
    { lock: '2026-12-19T01:00:00.000Z', reason: 'ok' });
  assert.equal(roundLockFrom([g('2026-12-19T01:00:00Z', { status: 'postponed' }), g('2026-12-19T20:00:00Z')]).lock, '2026-12-19T20:00:00.000Z');
});

test('a TBD on the round\'s first day means no lock yet (locking on a later day would lock late)', () => {
  assert.deepEqual(roundLockFrom([g('2026-12-19T05:00:00Z'), g('2026-12-20T20:00:00Z')]), { lock: null, reason: 'tbd-first-day' }); // midnight ET
  assert.deepEqual(roundLockFrom([g('2026-12-19T18:00:00Z', { kickoff_tbd: true }), g('2026-12-20T20:00:00Z')]), { lock: null, reason: 'tbd-first-day' });
  // a TBD on a LATER day does not hold the first day's real kickoff back
  assert.equal(roundLockFrom([g('2026-12-19T01:00:00Z'), g('2026-12-21T05:00:00Z')]).lock, '2026-12-19T01:00:00.000Z');
});

test('decision: moves an unlocked round, never a locked, started or settled one, and is idempotent', () => {
  const games = [g('2026-12-19T01:00:00Z')];
  assert.deepEqual(relockDecision({ locksAt: '2026-12-18T22:00:00Z', games }, NOW), { action: 'update', from: '2026-12-18T22:00:00.000Z', to: '2026-12-19T01:00:00.000Z' });
  assert.deepEqual(relockDecision({ locksAt: '2026-12-19T01:00:00Z', games }, NOW), { action: 'keep', reason: 'current' });
  assert.equal(relockDecision({ locksAt: '2026-12-09T01:00:00Z', games }, NOW).reason, 'locked');
  assert.equal(relockDecision({ locksAt: '2026-12-18T22:00:00Z', games: [...games, g('2026-12-18T22:00:00Z', { status: 'live' })] }, NOW).reason, 'started');
  assert.equal(relockDecision({ locksAt: '2026-12-18T22:00:00Z', settled: true, games }, NOW).reason, 'settled');
});

test('the CFB and NFL syncs call it right after they write kickoffs, each for its own sport', () => {
  for (const f of ['app/api/cron/gridiron-games/route.js', 'app/api/cron/gridiron-season/route.js']) {
    const src = readFileSync(path.join(REPO, f), 'utf8');
    assert.match(src, /import \{ relockRunRounds \} from '@\/lib\/run\/relock'/, f);
    assert.match(src, /\[\['cfb', 'cfb-games'\], \['nfl', 'nfl-games'\]\]/, f);
    assert.match(src, /relockRunRounds\(\{ sport, now: new Date\(\) \}\)/, f);
    assert.match(src, /d\.source === source && d\.ok/, f);
  }
});

// ---- DEV round-trip ---------------------------------------------------------------------------
(function loadEnv(p) {
  let t; try { t = readFileSync(p, 'utf8'); } catch { return; }
  for (const line of t.split('\n')) {
    const s = line.trim(); if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('='); if (eq < 0) continue;
    const k = s.slice(0, eq).trim(); let v = s.slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
})(path.join(REPO, '.env.local'));
const { sql } = await import('../db.js');
const { relockRunRounds } = await import('./relock.js');
const SEASON = 2095;
const SLUG = `runrelock-${process.pid}-${Date.now()}`;
const made = { matches: [], contests: [] };
let league; let teams;

async function sweep() {
  for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND sport = 'cfb' AND season_year = ${SEASON} AND created_at < now() - interval '1 hour'`) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${c.id}`;
    await sql`DELETE FROM contests WHERE id = ${c.id}`;
  }
  await sql`DELETE FROM matches WHERE slug LIKE 'runrelock-%' AND created_at < now() - interval '1 hour'`;
}

before(async () => {
  [{ id: league }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  await sweep();
  teams = (await sql`SELECT id FROM teams WHERE league_id = ${league} ORDER BY id LIMIT 4`).map((r) => r.id);
});

after(async () => {
  await sql`DELETE FROM contests WHERE id = ANY(${made.contests})`;
  await sql`DELETE FROM matches WHERE id = ANY(${made.matches})`;
  const [left] = await sql`SELECT (SELECT count(*)::int FROM contests WHERE id = ANY(${made.contests})) c, (SELECT count(*)::int FROM matches WHERE id = ANY(${made.matches})) m`;
  assert.deepEqual(left, { c: 0, m: 0 }, 'teardown removed every fixture');
});

async function round(week, kickoffs, locksAt, { settled = false } = {}) {
  const ids = [];
  for (const [i, k] of kickoffs.entries()) {
    const [m] = await sql`
      INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase, home_team_id, away_team_id, metadata)
      VALUES (${league}, ${`${SLUG}-w${week}-g${i}`}, ${k}, 'scheduled', ${SEASON}, 'POST', ${teams[(2 * i) % 4]}, ${teams[(2 * i + 1) % 4]}, '{}'::jsonb)
      RETURNING id`;
    ids.push(m.id); made.matches.push(m.id);
  }
  const [c] = await sql`
    INSERT INTO contests (game_type, sport, season_year, week, board, opens_at, locks_at, settles_at, settled, meta)
    VALUES ('run', 'cfb', ${SEASON}, ${week}, '[]'::jsonb, now() - interval '1 day', ${locksAt}, ${locksAt}, ${settled}, ${JSON.stringify({ matchIds: ids })}::jsonb)
    RETURNING id`;
  made.contests.push(c.id);
  return { id: c.id, ids };
}
const lockOf = async (id) => new Date((await sql`SELECT locks_at FROM contests WHERE id = ${id}`)[0].locks_at).toISOString();

test('DEV: a moved kickoff moves locks_at; a second run changes nothing; settled rounds are untouched', async () => {
  const base = Date.now() + 10 * 86_400_000;
  const iso = (ms) => new Date(ms).toISOString();
  const a = await round(1, [iso(base + 2 * H), iso(base + 30 * H)], iso(base));
  const s = await round(2, [iso(base + 5 * H)], iso(base), { settled: true });
  const first = await relockRunRounds({ sport: 'cfb' });
  assert.deepEqual(first.filter((r) => made.contests.includes(r.id)), [{ id: a.id, from: iso(base), to: iso(base + 2 * H) }]);
  assert.equal(await lockOf(a.id), iso(base + 2 * H));
  assert.equal(await lockOf(s.id), iso(base), 'a settled round keeps its lock');
  // the first game moves later: the lock follows it
  await sql`UPDATE matches SET kickoff_at = ${iso(base + 6 * H)} WHERE id = ${a.ids[0]}`;
  await relockRunRounds({ sport: 'cfb' });
  assert.equal(await lockOf(a.id), iso(base + 6 * H));
  const again = await relockRunRounds({ sport: 'cfb' });
  assert.deepEqual(again.filter((r) => made.contests.includes(r.id)), [], 'idempotent');
});
