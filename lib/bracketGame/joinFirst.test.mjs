// lib/bracketGame/joinFirst.test.mjs - JOIN-FIRST (Derik, 9 Dec; migration 161): a bracket counts ONLY in the contests
// its owner put it in, and the Sportsvyn contest is one you join like any league.
//   no auto-add on a new bracket or a save; a LEAGUE join places the bracket in the Sportsvyn contest too (14 Dec); the caps (Sportsvyn 5, a league's maxEntries, a race at the cap, the lock, not a member);
//   the primary only among Sportsvyn brackets and the contest_entries mirror following it; boards and the strict
//   tree view by placement; settle ranks the Sportsvyn contest only; runtime adoption; and THE BACKFILL - migration
//   161 run inside a rolled-back transaction keeps every board a bracket was on.
// DEV (or the ci branch), season 2093 (no real game uses it); sentinel users and leagues removed in after(),
// which asserts its own teardown.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pkg from 'pg';

const { sql } = await import('../db.js');
const core = await import('../leagues/core.js');
const { ensureBracketContest, bracketContest, entriesFor } = await import('./contest.js');
const { saveBracketEntry } = await import('./save.js');
const { createBracket, deleteBracket, setPrimaryBracket, listBrackets } = await import('./entries.js');
const { changePlacements, enterContest, contestsFor, setLeagueEntries, SPORTSVYN_CAP } = await import('./placements.js');
const { setLeagueRules } = await import('./leagueRules.js');
const { bracketBoard, entryView } = await import('./board.js');
const { settleBracket } = await import('./settle.js');
const { adoptOrphans } = await import('./tables.js');
const { chalkBracket } = await import('../house/pickBracket.js');
const { joinedHref } = await import('../leagues/gameHeadline.js');
const { svFullLine, COUNTS_LINE } = await import('./lines.js');

const SEASON = 2093;
const NS = `joinfirst-${Date.now()}`;
const now = Date.now();
// RELATIVE TO NOW: the contest locks a week from today, so "before the lock" is today, whenever this runs.
const LOCK = new Date(now + 7 * 86_400_000).toISOString();
const BEFORE = new Date(now);
const AFTER = new Date(now + 8 * 86_400_000);
const ENV = { BRACKET_CFP: 'on' };
let contest; let teams; const U = {}; const leagues = [];
const o = () => ({ env: ENV, now: BEFORE, contest });
const mkUser = async (tag) => (await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-${tag}@example.invalid`}, ${`jf_${tag}_${now % 1e6}`}) RETURNING id, handle`)[0];
const where = async (entryId) => (await sql`SELECT COALESCE(league_id, 0) AS k FROM bracket_placements WHERE entry_id = ${entryId} ORDER BY 1`).map((r) => Number(r.k));
const mirror = async (u) => (await sql`SELECT lineup FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${u.id}`)[0] ?? null;
const primaryOf = async (u) => (await sql`SELECT id FROM bracket_entries WHERE contest_id = ${contest.id} AND user_id = ${u.id} AND is_primary`).map((r) => Number(r.id));
const chalk = () => chalkBracket(contest.shape, contest.field).picks;
const SETTINGS = { games: ['bracket'], span: 'season', scoring: 'total', format: 'table', dropWorst: false, maxMembers: 12, lateJoins: true };

async function mkLeague(owner, tag) {
  const r = await core.createLeague(owner.id, `JF ${tag} ${now % 1e5}`, SETTINGS);
  assert.equal(r.ok, true, `league ${tag}: ${r.reason ?? ''}`);
  await sql`UPDATE player_leagues SET name = ${`JF ${tag} ${NS}`} WHERE id = ${r.leagueId}`;
  leagues.push(r.leagueId);
  return r;
}

before(async () => {
  teams = await sql`SELECT t.id, t.abbreviation, t.name FROM teams t JOIN leagues l ON l.id = t.league_id AND l.slug = 'cfb' ORDER BY t.id LIMIT 12`;
  assert.equal(teams.length, 12);
  const seeds = teams.map((t, i) => ({ teamId: t.id, seed: i + 1, abbr: t.abbreviation, name: t.name, colors: null }));
  assert.equal((await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE, fileHouse: false })).created, true);
  contest = await bracketContest('cfb', SEASON);
  for (const t of ['ann', 'ben', 'cat', 'dan', 'eve', 'fay', 'gus', 'zed']) U[t] = await mkUser(t);
});

after(async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;   // brackets, placements, rules cascade
  for (const id of leagues) {
    await sql`DELETE FROM league_events WHERE league_id = ${id}`;
    await sql`DELETE FROM league_members WHERE league_id = ${id}`;
    await sql`DELETE FROM player_league_games WHERE league_id = ${id}`;
    await sql`DELETE FROM player_leagues WHERE id = ${id}`;
  }
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON})
         + (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM player_leagues WHERE name LIKE ${`%${NS}%`})
         + (SELECT count(*) FROM bracket_placements p JOIN contests c ON c.id = p.contest_id WHERE c.season_year = ${SEASON}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('NO AUTO-ADD: a new bracket, a first save and JOINING a league (no bracket picked) enter nothing', async () => {
  const a = await createBracket(U.ann.id, 'Chalk', o());
  assert.deepEqual(await where(a.id), [], 'a new bracket plays nowhere');
  assert.equal((await saveBracketEntry(U.ann.id, { picks: chalk(), tiebreak: { champ: 31, opp: 24 }, entryId: a.id }, o())).ok, true);
  assert.deepEqual(await where(a.id), [], 'a save changes nothing about where it plays');
  assert.equal(await mirror(U.ann), null, 'and nothing is mirrored into contest_entries');
  // a first save with no bracket at all
  const s = await saveBracketEntry(U.ben.id, { picks: { 'R1-5v12': teams[4].id } }, o());
  assert.deepEqual(await where(s.entryId), []);
  // a league join
  const lg = await mkLeague(U.ann, 'keeper');
  assert.equal((await core.joinLeague(U.ben.id, lg.joinCode)).ok, true);
  assert.deepEqual(await where(s.entryId), [], 'joining a league enters no bracket');
  const board = await bracketBoard(U.ann.id, contest, { now: AFTER, results: {} });
  assert.equal(board.rows.length, 0, 'the Sportsvyn board holds nobody who did not join it');
  assert.equal(board.joined, false);
  const lb = await bracketBoard(U.ann.id, contest, { leagueId: String(lg.leagueId), now: AFTER, results: {} });
  assert.equal(lb.rows.length, 0, 'nor does the league board');
});

test('JOIN3 (14 Dec): a league join places the bracket in the league AND the Sportsvyn contest - no yes/no, no opt-in', async () => {
  const L = leagues[0];
  const [chalkB] = await listBrackets(U.ann.id, contest);
  // an existing bracket, in neither: the league join puts it in both (room: 0 of 5)
  const first = await enterContest(U.ann.id, { leagueId: L, entryId: chalkB.id }, o());
  assert.equal(first.ok, true);
  assert.equal(first.svFull, undefined, 'there was room');
  assert.deepEqual(await where(chalkB.id), [0, L]);
  assert.deepEqual(await primaryOf(U.ann), [chalkB.id], 'now in the Sportsvyn contest: the primary');
  // a NEW bracket, made and placed in both
  await setLeagueRules(U.ann.id, L, { maxEntries: 2 }, o());
  const yes = await enterContest(U.ann.id, { leagueId: L, name: 'Chaos' }, o());
  assert.deepEqual([yes.ok, yes.created], [true, true]);
  assert.deepEqual(await where(yes.entryId), [0, L]);
  assert.deepEqual(await primaryOf(U.ann), [chalkB.id], 'the oldest Sportsvyn bracket stays the primary');
  // taking one out of the Sportsvyn contest on purpose is still a move of its own (Manage contests); it sticks
  const out = await changePlacements(U.ann.id, chalkB.id, { remove: ['sv'] }, o());
  assert.deepEqual([out.ok, out.removed], [true, ['sv']]);
  assert.deepEqual(await where(chalkB.id), [L], 'Chalk is league-only again, on purpose');
  assert.deepEqual(await primaryOf(U.ann), [yes.entryId], 'the other Sportsvyn bracket takes over');
  // a refused join makes nothing: ben's league is at its cap? no - a stranger's league
  const strange = await enterContest(U.cat.id, { leagueId: L, name: 'Sneaky' }, o());
  assert.equal(strange.reason, 'not_member');
  assert.equal((await listBrackets(U.cat.id, contest)).length, 0, 'a refused join made no bracket');
  // the Sportsvyn contest's own JOIN (no league): a fresh 'My bracket', there and nowhere else
  const sv = await enterContest(U.cat.id, { leagueId: null, name: 'My bracket' }, o());
  assert.deepEqual(await where(sv.entryId), [0]);
  // junk ids are not leagues
  assert.equal((await enterContest(U.cat.id, { leagueId: 'abc', name: 'x' }, o())).reason, 'not_member');
  assert.equal((await enterContest(U.cat.id, { leagueId: null }, o())).reason, 'none', 'no bracket and no name: nothing');
});

test('JOIN2: "use it in a league too?" adds a Sportsvyn bracket to a league; removing is the same door', async () => {
  const L = leagues[0];
  const [mine] = await listBrackets(U.cat.id, contest);
  assert.equal((await core.joinLeague(U.cat.id, (await sql`SELECT join_code FROM player_leagues WHERE id = ${L}`)[0].join_code)).ok, true);
  const add = await changePlacements(U.cat.id, mine.id, { add: [L] }, o());
  assert.deepEqual([add.ok, add.added], [true, [L]]);
  assert.deepEqual(await where(mine.id), [0, L]);
  const again = await changePlacements(U.cat.id, mine.id, { add: [L] }, o());
  assert.deepEqual(again.added, [], 'adding twice is a no-op');
  const rm = await changePlacements(U.cat.id, mine.id, { remove: [L] }, o());
  assert.deepEqual(rm.removed, [L]);
  assert.deepEqual(await where(mine.id), [0]);
});

test('CAPS: the Sportsvyn contest takes 5, a league its maxEntries; past either, or after the lock, is refused; a race at the cap gives one', async () => {
  assert.equal(SPORTSVYN_CAP, 5);
  const ids = [];
  for (const n of ['d1', 'd2', 'd3', 'd4', 'd5']) ids.push((await createBracket(U.dan.id, n, o())).id);
  for (const id of ids) assert.equal((await changePlacements(U.dan.id, id, { add: ['sv'] }, o())).ok, true);
  assert.equal((await contestsFor(U.dan.id, contest)).sportsvyn.used, 5, 'all five in the Sportsvyn contest');
  // a league with the default cap of 1
  const lg = await mkLeague(U.dan, 'onecap');
  const first = await changePlacements(U.dan.id, ids[0], { add: [lg.leagueId] }, o());
  assert.equal(first.ok, true);
  const second = await changePlacements(U.dan.id, ids[1], { add: [lg.leagueId] }, o());
  assert.deepEqual([second.ok, second.reason, second.line], [false, 'league_cap', 'This league takes up to 1 bracket each.']);
  // the race: cap 2, one slot left, two taps at once -> exactly one
  await setLeagueRules(U.dan.id, lg.leagueId, { maxEntries: 2 }, o());
  const race = await Promise.all([ids[2], ids[3]].map((id) => changePlacements(U.dan.id, id, { add: [lg.leagueId] }, o())));
  assert.equal(race.filter((r) => r.ok).length, 1, 'exactly one of two racing adds gets the last slot');
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM bracket_placements WHERE league_id = ${lg.leagueId} AND user_id = ${U.dan.id}`;
  assert.equal(n, 2, 'never past the cap');
  // the board chooser's door holds the same cap, and swaps within it
  assert.equal((await setLeagueEntries(U.dan.id, lg.leagueId, ids.slice(0, 3), o())).reason, 'over_cap');
  assert.equal((await setLeagueEntries(U.dan.id, lg.leagueId, [ids[4], ids[0]], o())).ok, true);
  assert.deepEqual((await sql`SELECT entry_id FROM bracket_placements WHERE league_id = ${lg.leagueId} ORDER BY entry_id`).map((r) => Number(r.entry_id)), [ids[0], ids[4]].sort((a, b) => a - b));
  // the lock freezes placements; a stranger's bracket and a league you are not in are refused
  assert.equal((await changePlacements(U.dan.id, ids[1], { remove: ['sv'] }, { ...o(), now: AFTER })).reason, 'locked');
  assert.equal((await enterContest(U.dan.id, { leagueId: null, entryId: ids[1] }, { ...o(), now: AFTER })).reason, 'locked');
  assert.equal((await changePlacements(U.eve.id, ids[1], { add: ['sv'] }, o())).reason, 'not_yours');
  assert.equal((await changePlacements(U.dan.id, ids[1], { add: [leagues[0]] }, o())).reason, 'not_member');
});

test('THE PRIMARY is a Sportsvyn bracket, and contest_entries mirrors it only while there is one', async () => {
  const a = (await createBracket(U.eve.id, 'One', o())).id;
  const b = (await createBracket(U.eve.id, 'Two', o())).id;
  await saveBracketEntry(U.eve.id, { picks: { 'R1-5v12': teams[4].id }, entryId: a }, o());
  await saveBracketEntry(U.eve.id, { picks: { 'R1-5v12': teams[11].id }, entryId: b }, o());
  assert.deepEqual(await primaryOf(U.eve), []);
  assert.equal((await setPrimaryBracket(U.eve.id, a, o())).reason, 'not_in_sportsvyn');
  await changePlacements(U.eve.id, b, { add: ['sv'] }, o());
  assert.deepEqual(await primaryOf(U.eve), [b], 'entering the first Sportsvyn bracket makes it primary');
  assert.deepEqual((await mirror(U.eve)).lineup, { 'R1-5v12': teams[11].id }, 'and mirrors it');
  await changePlacements(U.eve.id, a, { add: ['sv'] }, o());
  assert.deepEqual(await primaryOf(U.eve), [b], 'a second one does not take over');
  assert.equal((await setPrimaryBracket(U.eve.id, a, o())).ok, true);
  assert.deepEqual((await mirror(U.eve)).lineup, { 'R1-5v12': teams[4].id });
  // take the primary out of the Sportsvyn contest: the other Sportsvyn bracket takes over
  await changePlacements(U.eve.id, a, { remove: ['sv'] }, o());
  assert.deepEqual(await primaryOf(U.eve), [b]);
  assert.deepEqual((await mirror(U.eve)).lineup, { 'R1-5v12': teams[11].id });
  // take the last one out: no primary, no mirror row
  await changePlacements(U.eve.id, b, { remove: ['sv'] }, o());
  assert.deepEqual(await primaryOf(U.eve), []);
  assert.equal(await mirror(U.eve), null, 'out of the Sportsvyn contest = out of contest_entries');
  // delete promotes only among Sportsvyn brackets
  await changePlacements(U.eve.id, a, { add: ['sv'] }, o());
  assert.deepEqual((await deleteBracket(U.eve.id, a, o())).promoted, null, 'b is not in the Sportsvyn contest, so nobody is promoted');
  assert.equal(await mirror(U.eve), null);
});

test('BOARDS AND THE TREE by placement: a league opens only what is placed in it; the public view only Sportsvyn brackets', async () => {
  const L = leagues[0];          // ann's: ann (Chalk league-only, Chaos both), ben, cat
  const ann = await listBrackets(U.ann.id, contest);
  const chalkB = ann.find((b) => b.name === 'Chalk'); const chaosB = ann.find((b) => b.name === 'Chaos');
  await saveBracketEntry(U.ann.id, { picks: chalk(), tiebreak: { champ: 30, opp: 20 }, entryId: chaosB.id }, o());
  const sv = await bracketBoard(U.ben.id, contest, { now: AFTER, results: {} });
  assert.deepEqual(sv.rows.filter((r) => r.handle === U.ann.handle).map((r) => r.bracketName), ['Chaos'], 'Chalk is not in the Sportsvyn contest');
  const lb = await bracketBoard(U.ben.id, contest, { leagueId: String(L), now: AFTER, results: {} });
  assert.deepEqual(lb.rows.filter((r) => r.handle === U.ann.handle).map((r) => r.bracketName).sort(), ['Chalk', 'Chaos']);
  // the tree: Chalk opens through the league, not through the public view, not through another league
  assert.equal((await entryView(U.ben.id, contest, U.ann.handle, { now: AFTER, results: {}, entryId: chalkB.id, leagueId: String(L) })).bracketName, 'Chalk');
  assert.equal(await entryView(U.ben.id, contest, U.ann.handle, { now: AFTER, results: {}, entryId: chalkB.id }), null, 'a league-only bracket is not public');
  assert.equal((await entryView(U.ben.id, contest, U.ann.handle, { now: AFTER, results: {}, entryId: chaosB.id })).bracketName, 'Chaos');
  assert.equal((await entryView(U.ann.id, contest, 'me', { now: AFTER, results: {}, entryId: chalkB.id })).bracketName, 'Chalk', 'your own always opens');
  // the game page's counts follow joins, never the house
  const c = await contestsFor(U.ann.id, contest);
  assert.equal(c.sportsvyn.used, 1);
  const lg = c.leagues.find((l) => l.id === L);
  assert.deepEqual([lg.used, lg.cap, lg.rulesLine], [2, 2, 'Standard · 2 brackets each']);
  assert.ok(lg.entrants >= 1);
});

test('SETTLE ranks the Sportsvyn contest only: a league-only bracket is scored, never ranked there', async () => {
  const seedOf = (id) => [...contest.field].find(([, t]) => t === id)[0];
  const results = {};
  for (const s of contest.shape.slots) {
    const [x, y] = [s.a, s.b].map((sd) => (sd.seed != null ? contest.field.get(sd.seed) : results[sd.from].winner));
    const w = seedOf(x) < seedOf(y) ? x : y;
    results[s.id] = { winner: w, loser: w === x ? y : x, final: true, champPts: 31, oppPts: 24 };
  }
  await settleBracket(contest, { results, now: AFTER });
  const ann = await sql`SELECT name, score, ranks FROM bracket_entries WHERE contest_id = ${contest.id} AND user_id = ${U.ann.id} ORDER BY name`;
  const by = Object.fromEntries(ann.map((r) => [r.name, r]));
  assert.equal(Number(by.Chalk.score), 280, 'scored');
  assert.equal(by.Chalk.ranks, null, 'but not ranked in a contest it is not in');
  assert.equal(by.Chaos.ranks.rank, 1);
  await sql`UPDATE contests SET settled = false, settled_at = NULL WHERE id = ${contest.id}`;
});

test('ADOPTION at runtime: a legacy contest_entries row becomes a bracket in the Sportsvyn contest AND the member\'s bracket leagues', async () => {
  const L = leagues[0];
  assert.equal((await core.joinLeague(U.fay.id, (await sql`SELECT join_code FROM player_leagues WHERE id = ${L}`)[0].join_code)).ok, true);
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup, meta, submitted_at) VALUES (${contest.id}, ${U.fay.id}, ${JSON.stringify({ 'R1-5v12': teams[4].id })}::jsonb, '{}'::jsonb, now())`;
  assert.equal(await adoptOrphans(contest.id), 1);
  const [b] = await listBrackets(U.fay.id, contest);
  assert.deepEqual([b.name, b.primary, b.inSportsvyn, b.leagueIds], ['My bracket', true, true, [L]], 'exactly where it showed before');
  assert.equal(await adoptOrphans(contest.id), 0, 'idempotent');
  assert.ok((await entriesFor(contest)).some((e) => e.userId === U.fay.id && e.placedIn.includes(L)));
});

test('THE BACKFILL (migration 161) keeps every board a bracket is on today: run in a rolled-back transaction', async () => {
  // A PRE-161 WORLD for gus and his league, written straight to the tables: three brackets (primary P), two of
  // them CHOSEN for a cap-2 league (league_bracket_entries); hal, a member who chose nothing (his primary plays);
  // ivy's save from the gap (contest_entries newer than her primary); joe, a contest_entries row with no bracket.
  const lg = await mkLeague(U.gus, 'backfill');
  const L = lg.leagueId;
  const hal = await mkUser('hal'); const ivy = await mkUser('ivy'); const joe = await mkUser('joe');
  for (const u of [hal, ivy]) assert.equal((await core.joinLeague(u.id, lg.joinCode)).ok, true);
  await sql`INSERT INTO league_bracket_settings (league_id, contest_id, max_entries) VALUES (${L}, ${contest.id}, 2)`;
  const ins = async (u, name, primary, lineup = {}) => Number((await sql`
    INSERT INTO bracket_entries (contest_id, user_id, name, is_primary, lineup, submitted_at, updated_at)
    VALUES (${contest.id}, ${u.id}, ${name}, ${primary}, ${JSON.stringify(lineup)}::jsonb, now(), now() - interval '1 hour') RETURNING id`)[0].id);
  const gP = await ins(U.gus, 'P', true); const g1 = await ins(U.gus, 'G1', false); const g2 = await ins(U.gus, 'G2', false);
  const hP = await ins(hal, 'HP', true); await ins(hal, 'H2', false);
  const iP = await ins(ivy, 'IP', true, { 'R1-5v12': teams[4].id });
  await sql`INSERT INTO league_bracket_entries (league_id, entry_id, user_id, contest_id) VALUES (${L}, ${g1}, ${U.gus.id}, ${contest.id}), (${L}, ${g2}, ${U.gus.id}, ${contest.id})`;
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup, meta, submitted_at, updated_at) VALUES
              (${contest.id}, ${ivy.id}, ${JSON.stringify({ 'R1-5v12': teams[11].id })}::jsonb, '{}'::jsonb, now(), now()),
              (${contest.id}, ${joe.id}, ${JSON.stringify({ 'R1-8v9': teams[7].id })}::jsonb, '{}'::jsonb, now(), now())`;
  const mine = [U.gus.id, hal.id, ivy.id, joe.id];

  const client = new pkg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  let got; let ivyLineup; let joeRow;
  try {
    await client.query('BEGIN');
    await client.query(readFileSync(new URL('../../migrations/161_bracket_placements.sql', import.meta.url), 'utf8'));
    got = (await client.query(`SELECT b.name, COALESCE(p.league_id, 0) AS k FROM bracket_placements p JOIN bracket_entries b ON b.id = p.entry_id
                                WHERE b.contest_id = $1 AND b.user_id = ANY($2)`, [contest.id, mine])).rows.map((r) => `${r.name}@${Number(r.k) === 0 ? 'sv' : 'L'}`).sort();
    ivyLineup = (await client.query('SELECT lineup FROM bracket_entries WHERE id = $1', [iP])).rows[0].lineup;
    joeRow = (await client.query('SELECT name, is_primary FROM bracket_entries WHERE contest_id = $1 AND user_id = $2', [contest.id, joe.id])).rows;
  } finally {
    await client.query('ROLLBACK').catch((e) => { console.error('[joinFirst] rollback', e?.message); });
    await client.end();
  }
  // TODAY'S VISIBILITY: the Sportsvyn board = every bracket; the league = chosen, else the primary, capped.
  assert.deepEqual(got, [
    'G1@L', 'G1@sv', 'G2@L', 'G2@sv', 'H2@sv', 'HP@L', 'HP@sv', 'IP@L', 'IP@sv', 'My bracket@sv', 'P@sv',
  ].sort());
  assert.deepEqual(ivyLineup, { 'R1-5v12': teams[11].id }, 'the save made in the gap is the one kept');
  assert.deepEqual(joeRow, [{ name: 'My bracket', is_primary: true }], 'an orphan row is adopted');
  // the transaction left nothing behind
  assert.equal((await sql`SELECT count(*)::int AS n FROM bracket_placements WHERE entry_id = ANY(${[gP, g1, g2, hP, iP]}::int[])`)[0].n, 0);
  await sql`DELETE FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ANY(${[ivy.id, joe.id]}::int[])`;
});

test('EVERY LEAGUE ENTRY COUNTS IN THE SPORTSVYN CONTEST (14 Dec): placed when there is room; league-only with the line when full; never into a locked contest', async () => {
  const lg = await mkLeague(U.zed, 'counts');
  await setLeagueRules(U.zed.id, lg.leagueId, { maxEntries: 3 }, o());
  const a = (await createBracket(U.zed.id, 'A', o())).id;
  const b = (await createBracket(U.zed.id, 'B', o())).id;
  const c = (await createBracket(U.zed.id, 'C', o())).id;
  // room: placed in both, and no "full" line
  const r1 = await changePlacements(U.zed.id, a, { add: [lg.leagueId] }, o());
  assert.deepEqual([r1.ok, r1.svFull], [true, undefined]);
  assert.deepEqual(await where(a), [0, lg.leagueId]);
  // FULL: the Sportsvyn contest takes 2 here (svCap is the seam: 5 brackets each can never be 5 of 6) - the third stays league-only, with the line
  const r2 = await changePlacements(U.zed.id, b, { add: [lg.leagueId] }, { ...o(), svCap: 2 });
  assert.deepEqual([r2.ok, r2.svFull], [true, undefined], 'one more fits under a cap of 2');
  const r3 = await changePlacements(U.zed.id, c, { add: [lg.leagueId] }, { ...o(), svCap: 2 });
  assert.equal(r3.ok, true, 'the league entry itself is never refused for a full Sportsvyn contest');
  assert.equal(r3.svFull, true);
  assert.equal(r3.line, 'Your Sportsvyn contest is full (2 brackets), so this one counts in the league only.');
  assert.deepEqual(await where(c), [lg.leagueId], 'league-only');
  assert.deepEqual(r3.added, [lg.leagueId]);
  // the real 5: the line reads "(5 brackets)"
  assert.equal(svFullLine(), 'Your Sportsvyn contest is full (5 brackets), so this one counts in the league only.');
  // a bracket already in the Sportsvyn contest, or moved there on purpose, is not touched
  const again = await changePlacements(U.zed.id, a, { add: [lg.leagueId] }, o());
  assert.deepEqual(again.added, []);
  // LOCKED: nothing is placed anywhere - league included - and nothing is made
  const d = (await createBracket(U.zed.id, 'D', o())).id;
  await changePlacements(U.zed.id, c, { remove: [lg.leagueId] }, o());
  const locked = await changePlacements(U.zed.id, d, { add: [lg.leagueId] }, { ...o(), now: AFTER });
  assert.equal(locked.ok, false); assert.equal(locked.reason, 'locked');
  assert.deepEqual(await where(d), [], 'a locked Sportsvyn contest takes nothing, and the league entry is refused with it');
  const lockedJoin = await enterContest(U.zed.id, { leagueId: lg.leagueId, name: 'E' }, { ...o(), now: AFTER });
  assert.equal(lockedJoin.reason, 'locked');
  // the join step carries the one line, and no yes/no
  assert.equal(COUNTS_LINE, 'Counts on the Sportsvyn board too · earns coins');
});

test('JOIN ROUTING: a league that plays The Bracket lands on its pick-a-bracket step; the Run keeps Your six', () => {
  assert.equal(joinedHref(12, [{ game_type: 'bracket', sport: 'cfb' }], ENV), '/bracket/cfp/join?league=12');
  assert.equal(joinedHref(12, [{ game_type: 'bracket', sport: 'cfb' }], {}), null, 'BRACKET_CFP off: the league home');
  assert.equal(joinedHref(19, [{ game_type: 'run', sport: 'cfb' }, { game_type: 'bracket', sport: 'cfb' }], ENV), '/run/cfp/join?league=19');
});
