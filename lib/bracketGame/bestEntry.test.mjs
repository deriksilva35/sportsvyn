// lib/bracketGame/bestEntry.test.mjs - the "have you finished" read is the player's MOST COMPLETE bracket, wherever it
// plays (join-first: a league-only bracket has no contest_entries mirror). Drives the Play card and row's inputs.
// DEV, season 2092 (no real game uses it); sentinel users removed in after(), which asserts its own teardown.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { sql } = await import('../db.js');
const core = await import('../leagues/core.js');
const { ensureBracketContest, bracketContest, bestEntry } = await import('./contest.js');
const { saveBracketEntry } = await import('./save.js');
const { createBracket } = await import('./entries.js');
const { enterContest } = await import('./placements.js');
const { chalkBracket } = await import('../house/pickBracket.js');
const { bracketItem } = await import('../games/playRegistry.js');
const { bracketCard } = await import('../featured.js');

const SEASON = 2092;
const NS = `bestentry-${Date.now()}`;
const now = Date.now();
const LOCK = new Date(now + 7 * 86_400_000).toISOString();
const BEFORE = new Date(now);
const SETTINGS = { games: ['bracket'], span: 'season', scoring: 'total', format: 'table', dropWorst: false, maxMembers: 12, lateJoins: true };
let contest; let league; const U = {};
const o = () => ({ env: { BRACKET_CFP: 'on' }, now: BEFORE, contest });
const mkUser = async (tag) => (await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-${tag}@example.invalid`}, ${`be_${tag}_${now % 1e6}`}) RETURNING id`)[0];
const full = () => chalkBracket(contest.shape, contest.field).picks;
const partial = () => Object.fromEntries(Object.entries(full()).slice(0, 4));
const TB = { champ: 31, opp: 24 };

before(async () => {
  const teams = await sql`SELECT t.id, t.abbreviation, t.name FROM teams t JOIN leagues l ON l.id = t.league_id AND l.slug = 'cfb' ORDER BY t.id LIMIT 12`;
  assert.equal(teams.length, 12);
  const seeds = teams.map((t, i) => ({ teamId: t.id, seed: i + 1, abbr: t.abbreviation, name: t.name, colors: null }));
  await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE, fileHouse: false });
  contest = await bracketContest('cfb', SEASON);
  for (const t of ['none', 'lcomplete', 'lpartial', 'mixed', 'sv']) U[t] = await mkUser(t);
  const r = await core.createLeague(U.lcomplete.id, `BE ${now % 1e5}`, SETTINGS);
  assert.equal(r.ok, true);
  league = r.leagueId;
  await sql`UPDATE player_leagues SET name = ${`BE ${NS}`} WHERE id = ${league}`;
  for (const t of ['lpartial', 'mixed']) assert.equal((await core.joinLeague(U[t].id, r.joinCode)).ok, true);
});

after(async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;
  await sql`DELETE FROM league_events WHERE league_id = ${league}`;
  await sql`DELETE FROM league_members WHERE league_id = ${league}`;
  await sql`DELETE FROM player_league_games WHERE league_id = ${league}`;
  await sql`DELETE FROM player_leagues WHERE id = ${league}`;
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON})
         + (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM player_leagues WHERE name LIKE ${`%${NS}%`}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

const state = async (u) => {
  const e = await bestEntry(u.id, contest);
  return { made: e?.made ?? 0, total: contest.shape.slots.length, complete: e?.complete === true, contest: { locksAt: LOCK } };
};

test('no brackets: the fill state', async () => {
  assert.equal(await bestEntry(U.none.id, contest), null);
  const s = await state(U.none);
  assert.equal(bracketItem({ cta: 'FILL YOUR BRACKET' }, s, { signedIn: true, now: BEFORE }).cta, 'FILL YOUR BRACKET');
  assert.equal(bracketCard({ locksAt: LOCK, total: s.total, made: 0, complete: false, signedIn: true }, { now: BEFORE }).button.label, 'PICK');
});

test('league-only COMPLETE bracket: no finish nudge, the complete state', async () => {
  const b = await createBracket(U.lcomplete.id, 'Mine', o());
  assert.equal((await saveBracketEntry(U.lcomplete.id, { picks: full(), tiebreak: TB, entryId: b.id }, o())).ok, true);
  assert.equal((await enterContest(U.lcomplete.id, { leagueId: league, entryId: b.id, alsoSportsvyn: false }, o())).ok, true);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${U.lcomplete.id}`;
  assert.equal(n, 0, 'league-only: no Sportsvyn mirror');
  const s = await state(U.lcomplete);
  assert.equal(s.complete, true);
  const item = bracketItem({ cta: 'FILL YOUR BRACKET' }, s, { signedIn: true, now: BEFORE });
  assert.equal(item.complete, true);
  assert.equal(bracketCard({ locksAt: LOCK, total: s.total, made: s.made, complete: s.complete, signedIn: true }, { now: BEFORE }).sentence, 'Your bracket is in ✓');
});

test('league-only PARTIAL bracket: the finish nudge, with its count', async () => {
  const b = await createBracket(U.lpartial.id, 'Half', o());
  assert.equal((await saveBracketEntry(U.lpartial.id, { picks: partial(), entryId: b.id }, o())).ok, true);
  assert.equal((await enterContest(U.lpartial.id, { leagueId: league, entryId: b.id, alsoSportsvyn: false }, o())).ok, true);
  const s = await state(U.lpartial);
  assert.equal(s.complete, false);
  assert.equal(s.made, 4);
  const item = bracketItem({ cta: 'FILL YOUR BRACKET' }, s, { signedIn: true, now: BEFORE });
  assert.equal(item.status, `4 of ${s.total} picked`);
  assert.equal(item.cta, 'FINISH BRACKET');
});

test('a complete bracket anywhere beats a partial primary', async () => {
  const half = await createBracket(U.mixed.id, 'Half', o());
  assert.equal((await saveBracketEntry(U.mixed.id, { picks: partial(), entryId: half.id }, o())).ok, true);
  const done = await createBracket(U.mixed.id, 'Done', o());
  assert.equal((await saveBracketEntry(U.mixed.id, { picks: full(), tiebreak: TB, entryId: done.id }, o())).ok, true);
  assert.equal((await enterContest(U.mixed.id, { leagueId: league, entryId: done.id, alsoSportsvyn: false }, o())).ok, true);
  const s = await state(U.mixed);
  assert.equal(s.complete, true);
  assert.equal((await bestEntry(U.mixed.id, contest)).entryId, Number(done.id));
});

test('Sportsvyn-placed: unchanged (its bracket, mirrored)', async () => {
  const b = await createBracket(U.sv.id, 'In', o());
  assert.equal((await saveBracketEntry(U.sv.id, { picks: partial(), entryId: b.id }, o())).ok, true);
  assert.equal((await enterContest(U.sv.id, { entryId: b.id }, o())).ok, true);
  const s = await state(U.sv);
  assert.deepEqual([s.made, s.complete], [4, false]);
  const [m] = await sql`SELECT 1 AS x FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${U.sv.id}`;
  assert.ok(m, 'mirrored');
});
