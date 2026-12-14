// scripts/leagueEntriesToSportsvyn.test.mjs - the backfill that puts existing league-only entries in the Sportsvyn
// contest (14 Dec): the pure plans, then DEV fixtures - a DRY RUN writes nothing, --apply places / links / creates
// as planned (undo file first), a second --apply writes nothing, the house and probe users are never touched, a locked
// contest and a full Sportsvyn contest are skipped. Bracket season 2088, Run season 2086 (fake NOW, so no real reader
// ever sees the rounds); sentinel users / leagues / contests removed in after(), which asserts its own teardown.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planBrackets, planSixes, report } from './league-entries-to-sportsvyn.mjs';

test('planBrackets: oldest first up to the cap; full and locked are skipped, never an error', () => {
  assert.deepEqual(planBrackets({ entryIds: [1, 2], svUsed: 0 }).map((s) => s.action), ['placed', 'placed']);
  assert.deepEqual(planBrackets({ entryIds: [1, 2, 3], svUsed: 3 }).map((s) => s.action), ['placed', 'placed', 'skipped-full']);
  assert.deepEqual(planBrackets({ entryIds: [1], svUsed: 5 }).map((s) => s.action), ['skipped-full']);
  assert.deepEqual(planBrackets({ entryIds: [1, 2], svUsed: 0, locked: true }).map((s) => s.action), ['skipped-locked', 'skipped-locked']);
});

test('planSixes: empty -> linked; no Sportsvyn six -> made from the league six; a deliberate different six is kept; locked and started clubs skip', () => {
  const pick = { qb: { playerId: '1', teamId: 5 } };
  assert.deepEqual(planSixes({ rows: [{ id: 1, lineup: {} }], sv: { lineup: pick } }).map((s) => s.action), ['linked']);
  const made = planSixes({ rows: [{ id: 1, lineup: {} }], sv: null });
  assert.deepEqual([made[0].action, made[0].svWrite], ['created', 'insert']);
  const copy = planSixes({ rows: [{ id: 1, lineup: pick, submittedAt: 'x' }, { id: 2, lineup: pick }], sv: null });
  assert.deepEqual(copy.map((s) => [s.action, s.svWrite ?? null, s.why ?? null]), [['created', 'insert', null], ['skipped', null, 'own six kept']], 'the first league six becomes the Sportsvyn six; the second is kept');
  const fill = planSixes({ rows: [{ id: 1, lineup: pick }], sv: { lineup: {} } });
  assert.deepEqual([fill[0].action, fill[0].svWrite], ['created', 'fill'], 'an empty Sportsvyn six is filled');
  assert.equal(planSixes({ rows: [{ id: 1, lineup: pick }], sv: { lineup: { rb: { playerId: '9' } } } })[0].why, 'own six kept');
  assert.equal(planSixes({ rows: [{ id: 1, lineup: {} }], sv: { lineup: pick }, blocked: () => true })[0].why, 'game_started');
  assert.equal(planSixes({ rows: [{ id: 1, lineup: {} }], sv: null, locked: true })[0].why, 'locked');
  assert.match(report({ brackets: { placed: 1, skippedFull: 0, skippedLocked: 0 }, sixes: { linked: 1, createdAsSportsvyn: 0, skipped: { locked: 0, gameStarted: 0, ownSixKept: 0 } }, users: [] }), /DRY RUN/);
});

const BSEASON = 2088; const RSEASON = 2086;
const TAG = `leb-${process.pid}-${Date.now() % 100000}`;
const NOW = new Date('2086-12-20T12:00:00Z');
const BNOW = new Date('2088-12-10T12:00:00Z');
const made = { users: [], leagues: [], matches: [], contests: [] };
const U = {};
let sql; let backfill; let bracketContestRow; let bc; let L; let R; let undoDir; let T = [];
const undo = () => path.join(undoDir, `undo-${Math.random().toString(36).slice(2)}.jsonl`);
const where = async (entryId) => (await sql`SELECT COALESCE(league_id, 0) AS k FROM bracket_placements WHERE entry_id = ${entryId} ORDER BY 1`).map((r) => Number(r.k));
const lrow = async (uid) => (await sql`SELECT linked, lineup FROM run_league_sixes WHERE contest_id = ${R.id} AND user_id = ${uid} AND league_id = ${L}`)[0] ?? null;
const svSix = async (uid) => (await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${R.id} AND user_id = ${uid}`)[0] ?? null;
const pick = (pid, teamId) => ({ playerId: String(pid), teamId, kind: 'QB', position: 'QB', name: `P${pid}`, team: 'T' });
const E = {};   // bracket entry ids

before(async () => {
  ({ sql } = await import('../lib/db.js'));
  ({ backfill } = await import('./league-entries-to-sportsvyn.mjs'));
  const { ensureBracketContest, bracketContest } = await import('../lib/bracketGame/contest.js');
  const [{ id: lgCfb }] = await sql`SELECT id FROM leagues WHERE slug = 'cfb'`;
  const teams = await sql`SELECT t.id, t.abbreviation, t.name FROM teams t WHERE t.league_id = ${lgCfb} ORDER BY t.id LIMIT 12`;
  T = teams.map((t) => t.id);
  const seeds = teams.map((t, i) => ({ teamId: t.id, seed: i + 1, abbr: t.abbreviation, name: t.name, colors: null }));
  await ensureBracketContest('cfb', BSEASON, { seeds, firstKickoff: '2088-12-19T01:00:00Z', now: BNOW, fileHouse: false });
  bracketContestRow = await bracketContest('cfb', BSEASON); bc = bracketContestRow;
  for (const k of ['room', 'full', 'house', 'probe', 'six1', 'six2', 'six3', 'six4']) {
    const [u] = await sql`INSERT INTO users (handle, name, first_seen_context, is_house, is_probe) VALUES (${`${TAG}-${k}`}, ${`LEB ${k}`}, 'test', ${k === 'house'}, ${k === 'probe'}) RETURNING id`;
    U[k] = u.id; made.users.push(u.id);
  }
  const [lg] = await sql`INSERT INTO player_leagues (name, owner_id, join_code) VALUES (${`LEB ${TAG}`}, ${U.room}, ${`LEB${process.pid}${Date.now() % 1000}`}) RETURNING id`;
  L = lg.id; made.leagues.push(L);
  for (const k of Object.keys(U)) await sql`INSERT INTO league_members (league_id, user_id) VALUES (${L}, ${U[k]}) ON CONFLICT DO NOTHING`;
  // brackets: room (2 league-only), full (3 in the Sportsvyn contest + 2 league-only: only the cap is 5, so 5 + 1 more is impossible;
  // use cap 5 with 5 Sportsvyn + a bracket outside them is impossible too - so "full" is a user whose Sportsvyn contest holds 5 and one extra
  // league-only bracket is faked past the 5-bracket cap by the fixture's own INSERT), house + probe (league-only, must be left alone)
  const mkB = async (uid, name) => (await sql`INSERT INTO bracket_entries (contest_id, user_id, name, is_primary) VALUES (${bc.id}, ${uid}, ${name}, false) RETURNING id`)[0].id;
  const place = (e, uid, lg2) => sql`INSERT INTO bracket_placements (entry_id, contest_id, user_id, league_id) VALUES (${e}, ${bc.id}, ${uid}, ${lg2})`;
  E.r1 = await mkB(U.room, 'R1'); E.r2 = await mkB(U.room, 'R2');
  await place(E.r1, U.room, L); await place(E.r2, U.room, L);
  E.f = []; for (let i = 0; i < 5; i++) { const e = await mkB(U.full, `F${i}`); E.f.push(e); await place(e, U.full, null); }
  E.f6 = await mkB(U.full, 'F6'); await place(E.f6, U.full, L);       // a sixth bracket, league-only (past the 5-bracket cap: fixture only)
  E.h = await mkB(U.house, 'H'); await place(E.h, U.house, L);
  E.p = await mkB(U.probe, 'P'); await place(E.p, U.probe, L);
  // the Run: an OPEN round (one match tomorrow) in season 2086
  const [m] = await sql`INSERT INTO matches (league_id, slug, kickoff_at, status, season_year, season_phase, home_team_id, away_team_id, metadata)
    VALUES (${lgCfb}, ${`${TAG}-m`}, '2086-12-22T20:00:00Z', 'scheduled', ${RSEASON}, 'POST', ${T[0]}, ${T[1]}, '{}'::jsonb) RETURNING id`;
  made.matches.push(m.id);
  const board = JSON.stringify([T[0], T[1]].map((id, i) => ({ teamId: id, abbr: `T${i}`, seed: 5 + i, bestOf: 1 })));
  [R] = await sql`INSERT INTO contests (game_type, sport, season_year, week, puzzle_date, board, opens_at, locks_at, settles_at, settled, meta)
    VALUES ('run', 'cfb', ${RSEASON}, 1, '2086-12-20', ${board}::jsonb, '2086-12-16T00:00:00Z', '2086-12-22T20:00:00Z', '2087-01-30T00:00:00Z', false,
            ${JSON.stringify({ round: 'first_round', roundIndex: 1, matchIds: [m.id] })}::jsonb)
    RETURNING id, sport, season_year, week, board, meta, opens_at, settled`;
  made.contests.push(R.id);
  const ins = (uid, lineup) => sql`INSERT INTO run_league_sixes (contest_id, user_id, league_id, linked, lineup) VALUES (${R.id}, ${uid}, ${L}, false, ${JSON.stringify(lineup)}::jsonb)`;
  await ins(U.six1, {});                                              // empty own six, no Sportsvyn six -> created + linked
  await ins(U.six2, { qb: pick(9_420_001, T[0]) });                   // own six with picks, no Sportsvyn six -> becomes the Sportsvyn six
  await ins(U.six3, {});                                              // empty, Sportsvyn six exists -> linked
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup) VALUES (${R.id}, ${U.six3}, ${JSON.stringify({ qb: pick(9_420_002, T[1]) })}::jsonb)`;
  await ins(U.six4, { qb: pick(9_420_003, T[0]) });                   // own six + a different Sportsvyn six -> kept
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup) VALUES (${R.id}, ${U.six4}, ${JSON.stringify({ qb: pick(9_420_004, T[1]) })}::jsonb)`;
  await ins(U.house, {}); await ins(U.probe, {});                     // never touched
  undoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leb-'));
});

after(async () => {
  await sql`DELETE FROM contest_entries WHERE contest_id = ANY(${made.contests})`;
  await sql`DELETE FROM contests WHERE id = ANY(${made.contests}) OR (game_type = 'bracket' AND season_year = ${BSEASON})`;
  await sql`DELETE FROM matches WHERE id = ANY(${made.matches})`;
  await sql`DELETE FROM player_leagues WHERE id = ANY(${made.leagues})`;
  await sql`DELETE FROM users WHERE id = ANY(${made.users})`;
  if (undoDir) fs.rmSync(undoDir, { recursive: true, force: true });
  const [left] = await sql`
    SELECT (SELECT count(*)::int FROM contests WHERE id = ANY(${made.contests}) OR (game_type = 'bracket' AND season_year = ${BSEASON})) c,
           (SELECT count(*)::int FROM player_leagues WHERE id = ANY(${made.leagues})) l,
           (SELECT count(*)::int FROM run_league_sixes WHERE league_id = ANY(${made.leagues})) s,
           (SELECT count(*)::int FROM bracket_placements WHERE user_id = ANY(${made.users})) p,
           (SELECT count(*)::int FROM users WHERE id = ANY(${made.users})) u`;
  assert.deepEqual(left, { c: 0, l: 0, s: 0, p: 0, u: 0 }, 'teardown removed every fixture');
});

const opts = (extra = {}) => ({ now: NOW, season: BSEASON, only: made.users, ...extra });

test('DRY RUN: counts and the per-user list, and NOTHING is written', async () => {
  // the bracket contest is open at BNOW, so use BNOW for the bracket half and NOW for the Run half in two calls
  const b = await backfill({ ...opts({ now: BNOW }) });
  assert.deepEqual(b.brackets, { placed: 2, skippedFull: 1, skippedLocked: 0 }, 'room: 2 placed; full: the sixth is skipped; house and probe are not listed');
  assert.ok(!b.users.some((u) => [U.house, U.probe].includes(u.id)));
  const r = await backfill({ ...opts() });
  assert.deepEqual([r.sixes.linked, r.sixes.createdAsSportsvyn, r.sixes.skipped.ownSixKept], [1, 2, 1]);
  assert.equal(r.applied, false); assert.equal(r.undoPath, null);
  assert.deepEqual(await where(E.r1), [L], 'a dry run wrote no placement');
  assert.equal(await svSix(U.six1), null, 'nor a Sportsvyn six');
  assert.equal((await lrow(U.six1)).linked, false, 'nor a link');
  assert.match(report(r), /DRY RUN \(nothing written\)/);
});

test('LOCKED: a locked bracket contest places nothing; skipped-locked is counted', async () => {
  const b = await backfill({ ...opts({ now: new Date('2088-12-20T00:00:00Z') }) });
  assert.deepEqual(b.brackets, { placed: 0, skippedFull: 0, skippedLocked: 3 });
  assert.deepEqual(await where(E.r1), [L]);
});

test('APPLY: places, links and creates; the undo file is written first; house and probe are untouched; a second apply writes nothing', async () => {
  const file = undo();
  const b = await backfill({ ...opts({ now: BNOW, apply: true, undoPath: file }) });
  assert.equal(b.applied, true);
  assert.deepEqual(await where(E.r1), [0, L]); assert.deepEqual(await where(E.r2), [0, L]);
  assert.deepEqual(await where(E.f6), [L], 'the full player stays league-only');
  assert.deepEqual(await where(E.h), [L]); assert.deepEqual(await where(E.p), [L]);
  const prim = await sql`SELECT id FROM bracket_entries WHERE contest_id = ${bc.id} AND user_id = ${U.room} AND is_primary`;
  assert.deepEqual(prim.map((r) => Number(r.id)), [E.r1], 'the oldest Sportsvyn bracket is the primary');
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines[0].kind, 'header');
  assert.equal(lines.filter((l) => l.kind === 'bracket_placement').length, 2);

  const file2 = undo();
  const r = await backfill({ ...opts({ apply: true, undoPath: file2 }) });
  assert.deepEqual([r.sixes.linked, r.sixes.createdAsSportsvyn], [1, 2]);
  const l1 = await lrow(U.six1); assert.equal(l1.linked, true); assert.deepEqual((await svSix(U.six1)).lineup, {}, 'an empty Sportsvyn six was made');
  const l2 = await lrow(U.six2); assert.equal(l2.linked, true); assert.deepEqual(l2.lineup, {});
  assert.equal((await svSix(U.six2)).lineup.qb.playerId, String(9_420_001), 'the league six became the Sportsvyn six');
  assert.equal((await lrow(U.six3)).linked, true); assert.equal((await svSix(U.six3)).lineup.qb.playerId, String(9_420_002), 'the Sportsvyn six is unchanged');
  const l4 = await lrow(U.six4); assert.equal(l4.linked, false); assert.equal(l4.lineup.qb.playerId, String(9_420_003), 'a deliberate different six is kept');
  assert.equal((await lrow(U.house)).linked, false); assert.equal((await lrow(U.probe)).linked, false);
  assert.equal(await svSix(U.house), null); assert.equal(await svSix(U.probe), null);
  const lines2 = fs.readFileSync(file2, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines2.filter((l) => l.kind === 'run_six').length, 3);

  // IDEMPOTENT: a second apply plans nothing new (the full player's skip is still just a count)
  const b2 = await backfill({ ...opts({ now: BNOW, apply: true, undoPath: undo() }) });
  assert.deepEqual(b2.brackets, { placed: 0, skippedFull: 1, skippedLocked: 0 });
  const r2 = await backfill({ ...opts({ apply: true, undoPath: undo() }) });
  assert.deepEqual([r2.sixes.linked, r2.sixes.createdAsSportsvyn], [0, 0]);
  assert.deepEqual(await where(E.r1), [0, L]);
  assert.equal((await sql`SELECT count(*)::int AS n FROM bracket_placements WHERE entry_id = ${E.r1}`)[0].n, 2, 'no duplicate placement');
});
