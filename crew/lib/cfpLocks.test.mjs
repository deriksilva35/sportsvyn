// crew/lib/cfpLocks.test.mjs - cfp-locks: the lock rule is the game's (lib/run/rules.js), moved kickoffs,
// TBD and postponed games included; output shape; read-only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { locksFrom, gameLockMs, clubLockMs, isPlaceholderKickoff, ROUNDS_SQL, MATCHES_SQL } from './cfpRound.mjs';
import { summarize } from './cfpLocks.mjs';
import { clubLockAt } from '../../lib/run/rules.js';
import { isPlaceholderKickoff as appPlaceholder } from '../../lib/mlb/kickoffTbd.js';

const row = (id, home, away, kickoff_at, extra = {}) => ({ contest_id: 9, match_id: id, status: 'scheduled', kickoff_at, kickoff_tbd: false, home_team_id: home, away_team_id: away, home: `H${home}`, away: `A${away}`, ...extra });
const appGames = (rows) => rows.map((m) => ({ matchId: String(m.match_id), kickoffAt: m.kickoff_at, status: m.status, kickoffTbd: m.kickoff_tbd === true, homeTeamId: m.home_team_id, awayTeamId: m.away_team_id }));

const ROUND = [
  row(1, 10, 11, '2026-12-19T01:00:00Z'),                                  // Fri 5 PM PT
  row(2, 12, 13, '2026-12-19T17:00:00Z'),
  row(3, 14, 15, '2026-12-20T05:00:00Z', { kickoff_tbd: true }),            // TBD flag
  row(4, 16, 17, '2026-12-19T05:00:00Z'),                                  // midnight ET placeholder
  row(5, 18, 19, '2026-12-19T20:30:00Z', { status: 'postponed' }),
];

test('every club locks where the GAME says it does (lib/run/rules.js clubLockAt), TBD/postponed included', () => {
  const games = appGames(ROUND);
  for (const team of [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]) {
    const app = clubLockAt(team, { games });
    const crew = clubLockMs(team, ROUND);
    assert.ok(Number.isNaN(app) ? Number.isNaN(crew) : app === crew, `team ${team}: app ${app} crew ${crew}`);
  }
});

test('the midnight-Eastern placeholder reads the same as the app (both DST sides)', () => {
  for (const iso of ['2026-12-19T05:00:00Z', '2026-09-05T04:00:00Z', '2026-12-19T04:59:59Z', '2026-12-19T01:00:00Z', null]) {
    assert.equal(isPlaceholderKickoff(iso), appPlaceholder(iso), String(iso));
  }
});

test('a MOVED kickoff moves the lock: the row as it is now is the lock, nothing cached', () => {
  const before = locksFrom([row(1, 10, 11, '2026-12-19T01:00:00Z')]);
  const after = locksFrom([row(1, 10, 11, '2026-12-19T20:00:00Z')]);
  assert.equal(before[0].lock_at_utc, '2026-12-19T01:00:00.000Z');
  assert.equal(after[0].lock_at_utc, '2026-12-19T20:00:00.000Z');
  assert.match(MATCHES_SQL, /m\.kickoff_at/);
  assert.ok(!/locks_at AS lock/.test(MATCHES_SQL), 'the contest locks_at is not the per-club lock');
});

test('output: [{match_id, teams, lock_at_utc}], soonest first, TBD and postponed null and last', () => {
  const out = locksFrom(ROUND);
  assert.deepEqual(out.map((o) => Object.keys(o)), out.map(() => ['match_id', 'teams', 'lock_at_utc']));
  assert.deepEqual(out.map((o) => [o.match_id, o.lock_at_utc]), [
    [1, '2026-12-19T01:00:00.000Z'], [2, '2026-12-19T17:00:00.000Z'], [3, null], [4, null], [5, null]]);
  assert.equal(out[0].teams, 'A11 @ H10');
  assert.ok(Number.isNaN(gameLockMs({ status: 'postponed', kickoff_at: '2026-12-19T01:00:00Z' })));
});

test('summary: next_lock is the first lock still ahead', () => {
  const s = summarize(locksFrom(ROUND), 1, new Date('2026-12-19T02:00:00Z'));
  assert.deepEqual(s, { status: 'ok', rounds: 1, matches: 5, next_lock: '2026-12-19T17:00:00.000Z' });
  assert.equal(summarize([], 0).next_lock, null);
});

test('the rounds: real CFP rounds only (cfb Run, not settled, never the preview), SELECT only', () => {
  assert.match(ROUNDS_SQL, /game_type = 'run' AND sport = 'cfb' AND NOT settled/);
  assert.match(ROUNDS_SQL, /meta->>'preview'\)::boolean, false\) = false/);
  for (const q of [ROUNDS_SQL, MATCHES_SQL]) assert.ok(!/\b(insert|update|delete|alter|create|drop|grant)\b/i.test(q));
  const src = readFileSync(new URL('./cfpLocks.mjs', import.meta.url), 'utf8');
  assert.ok(!/fetch\(/.test(src), 'cfp-locks fetches nothing');
});
