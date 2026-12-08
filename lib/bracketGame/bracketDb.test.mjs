// lib/bracketGame/bracketDb.test.mjs - the DB half of The Bracket: the contest, the server-side save
// refusals, privacy before the lock, the house on the Sportsvyn board only, one run:cfb league on both
// boards, settle. DEV, season 2097 (no real game uses it), sentinel users removed in after().
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { sql } = await import('../db.js');
const core = await import('../leagues/core.js');
const { leaguesForBoard } = await import('../leagues/boardScope.js');
const { ensureBracketContest, bracketContest, myEntry, entriesFor, entryByHandle, fieldFromSeeds, BRACKET_LOCK } = await import('./contest.js');
const { saveBracketEntry } = await import('./save.js');
const { bracketBoard, entryView } = await import('./board.js');
const { settleBracket } = await import('./settle.js');
const { chalkBracket } = await import('../house/pickBracket.js');
const { PERSONAS } = await import('../house/personas.js');
const { changePlacements } = await import('./placements.js');
const { listBrackets } = await import('./entries.js');

const SEASON = 2097;
const NS = `bracketdb-${Date.now()}`;
const LOCK = '2097-12-19T01:00:00.000Z';
const BEFORE = new Date('2097-12-01T12:00:00Z');
const AFTER = new Date('2097-12-20T12:00:00Z');
const ENV_ON = { BRACKET_CFP: 'on' };
let teams; let seeds; let contest; let alice; let bob; let carol; let league;

const picksFor = (c) => chalkBracket(c.shape, c.field).picks;
/** JOIN-FIRST: a saved bracket plays nowhere until its owner enters it - here, every bracket of `u` into `key` ('sv' | league id). */
async function enter(u, key = 'sv') {
  for (const b of await listBrackets(u.id, contest)) {
    const r = await changePlacements(u.id, b.id, { add: [key] }, { env: ENV_ON, now: BEFORE, contest });
    assert.equal(r.ok, true, `${u.handle} -> ${key}: ${r.line ?? ''}`);
  }
}

before(async () => {
  teams = await sql`SELECT t.id, t.abbreviation, t.name FROM teams t JOIN leagues l ON l.id = t.league_id AND l.slug = 'cfb' ORDER BY t.id LIMIT 12`;
  assert.equal(teams.length, 12, 'DEV has twelve cfb teams to stand in as the field');
  seeds = teams.map((t, i) => ({ teamId: t.id, seed: i + 1, abbr: t.abbreviation, name: t.name, colors: null }));
  [alice] = await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-alice@example.invalid`}, ${`bk_alice_${Date.now() % 1e6}`}) RETURNING id, handle`;
  [bob] = await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-bob@example.invalid`}, ${`bk_bob_${Date.now() % 1e6}`}) RETURNING id, handle`;
  [carol] = await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-carol@example.invalid`}, ${`bk_carol_${Date.now() % 1e6}`}) RETURNING id, handle`;
});

after(async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;   // entries cascade
  if (league) {
    await sql`DELETE FROM league_events WHERE league_id = ${league.leagueId}`;
    await sql`DELETE FROM league_members WHERE league_id = ${league.leagueId}`;
    await sql`DELETE FROM player_league_games WHERE league_id = ${league.leagueId}`;
    await sql`DELETE FROM player_leagues WHERE id = ${league.leagueId}`;
  }
  await sql`DELETE FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}`;
  const [{ n }] = await sql`
    SELECT (SELECT count(*) FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON})
         + (SELECT count(*) FROM users WHERE email LIKE ${`${NS}-%@example.invalid`})
         + (SELECT count(*) FROM player_leagues WHERE name LIKE ${`%${NS}%`}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('the lock constant for 2026 is Fri 18 Dec 5:00 PM PT', () => {
  assert.equal(BRACKET_LOCK[2026], '2026-12-19T01:00:00Z');
});

test('ensureBracketContest needs all twelve seeds, then freezes the field and the shape', async () => {
  const short = await ensureBracketContest('cfb', SEASON, { seeds: seeds.slice(0, 11), firstKickoff: LOCK, now: BEFORE, fileHouse: false });
  assert.equal(short.created, false);
  assert.equal(short.reason, 'seeds-incomplete');
  assert.equal(fieldFromSeeds([...seeds.slice(0, 11), { ...seeds[10], teamId: 0 }]), null, 'a repeated seed is not a field');
  assert.equal((await ensureBracketContest('nfl', SEASON, { seeds })).reason, 'unsupported-sport');

  const r = await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE });
  assert.equal(r.created, true);
  assert.equal(r.locksAt, LOCK);
  contest = await bracketContest('cfb', SEASON);
  assert.equal(contest.shape.key, 'cfp12');
  assert.equal(contest.field.size, 12);
  assert.equal(contest.field.get(1), teams[0].id);
  assert.equal(contest.locksAt, LOCK);
  const [row] = await sql`SELECT board, week FROM contests WHERE id = ${contest.id}`;
  assert.equal(Array.isArray(row.board), true, 'board is an array like every other game\'s');
  assert.equal(row.week, 1);
  // idempotent
  assert.equal((await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE })).created, false);
});

test('the lock moves to the real first kickoff while it is ahead, never after it has passed', async () => {
  const later = '2097-12-19T04:00:00.000Z';
  const r = await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: later, now: BEFORE });
  assert.equal(r.moved, true);
  assert.equal((await bracketContest('cfb', SEASON)).locksAt, later);
  const back = await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE });
  assert.equal(back.moved, true);
  contest = await bracketContest('cfb', SEASON);
  assert.equal(contest.locksAt, LOCK);
  // a clock past the lock: nothing moves (the bracket never reopens)
  const late = await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: '2097-12-30T00:00:00.000Z', now: AFTER });
  assert.equal(late.moved, false);
  assert.equal((await bracketContest('cfb', SEASON)).locksAt, LOCK);
});

test('the house files Chalk, Fade and Gut once each, never the Homer, and a re-run changes nothing', async () => {
  const es = await entriesFor(contest);
  const house = es.filter((e) => e.isHouse);
  assert.deepEqual(house.map((e) => e.handle).sort(), ['The_Chalk', 'The_Fade', 'The_Gut']);
  assert.ok(house.every((e) => e.complete), 'each with all 11 picks and a tiebreak');
  const before = JSON.stringify(house.map((e) => [e.handle, e.picks, e.tiebreak]));
  await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE });
  const again = (await entriesFor(contest)).filter((e) => e.isHouse);
  assert.equal(JSON.stringify(again.map((e) => [e.handle, e.picks, e.tiebreak])), before);
  assert.equal(PERSONAS.some((p) => p.key === 'homer' && house.some((e) => e.handle === p.handle)), false);
});

test('SAVE: signed out, flag off, impossible picks and a bad tiebreak are refused; a partial save is kept', async () => {
  const opts = { env: ENV_ON, now: BEFORE, contest };
  assert.equal((await saveBracketEntry(null, { picks: {} }, opts)).reason, 'signed_out');
  assert.equal((await saveBracketEntry(alice.id, { picks: {} }, { ...opts, env: {} })).reason, 'closed', 'flag off, not the admin');
  assert.equal((await saveBracketEntry(alice.id, { picks: { 'NOPE-1': teams[0].id } }, opts)).reason, 'bad_picks', 'unknown slot');
  assert.equal((await saveBracketEntry(alice.id, { picks: { 'R1-5v12': teams[0].id } }, opts)).reason, 'bad_picks', 'a team that is not in that game');
  assert.equal((await saveBracketEntry(alice.id, { picks: {}, tiebreak: { champ: 20, opp: 24 } }, opts)).reason, 'bad_tiebreak');
  assert.equal(await myEntry(alice.id, contest), null, 'nothing was stored by any refusal');

  const partial = await saveBracketEntry(alice.id, { picks: { 'R1-5v12': teams[4].id } }, opts);
  assert.equal(partial.ok, true);
  assert.deepEqual([partial.made, partial.total], [1, 11]);
  const mine = await myEntry(alice.id, contest);
  assert.equal(mine.complete, false);
  assert.equal(mine.picks['R1-5v12'], teams[4].id);
});

test('SAVE: flow-forward is applied server-side - a stale later pick is cleared, not stored', async () => {
  const opts = { env: ENV_ON, now: BEFORE, contest };
  const full = picksFor(contest);
  // the client sends seed 8 to win round 1 slot 8v9 but still has seed 9 carried through the quarter
  const stale = { ...full, 'R1-8v9': teams[8].id };          // seed 9 wins 8v9 now; QF-1 pick (seed 1) fine
  const r = await saveBracketEntry(alice.id, { picks: { ...stale, 'QF-1': teams[7].id } }, opts);   // seed 8 no longer reaches QF-1
  assert.equal(r.ok, true);
  assert.ok(r.cleared.includes('QF-1'));
  assert.ok(r.cleared.includes('SF-14') || r.picks['SF-14'] === undefined);
  const stored = (await myEntry(alice.id, contest)).picks;
  assert.equal(stored['QF-1'], undefined);
  assert.equal(stored['R1-8v9'], teams[8].id);
});

test('SAVE: a complete bracket with a tiebreak is saved, and the lock refuses edits from the server', async () => {
  const full = picksFor(contest);
  const ok = await saveBracketEntry(alice.id, { picks: full, tiebreak: { champ: 31, opp: 24 } }, { env: ENV_ON, now: BEFORE, contest });
  assert.equal(ok.ok, true);
  assert.equal((await myEntry(alice.id, contest)).complete, true);

  // the lock is in the past: every edit is refused, and what was stored is untouched
  const before = await myEntry(alice.id, contest);
  const stolen = await saveBracketEntry(alice.id, { picks: { ...full, F: teams[1].id }, tiebreak: { champ: 50, opp: 3 } }, { env: ENV_ON, now: AFTER, contest });
  assert.deepEqual([stolen.ok, stolen.reason], [false, 'locked']);
  const newcomer = await saveBracketEntry(bob.id, { picks: full, tiebreak: { champ: 31, opp: 24 } }, { env: ENV_ON, now: AFTER, contest });
  assert.equal(newcomer.reason, 'locked', 'and no new entry after the lock');
  assert.equal(await myEntry(bob.id, contest), null);
  assert.deepEqual((await myEntry(alice.id, contest)).picks, before.picks);
  // the exact lock instant is closed too
  assert.equal((await saveBracketEntry(alice.id, { picks: full }, { env: ENV_ON, now: new Date(LOCK), contest })).reason, 'locked');
});

test('PRIVACY: before the lock another player\'s picks and tiebreak never leave the server; after it they do', async () => {
  // bob and carol file directly (bob a different champion) while the bracket is open
  const full = picksFor(contest);
  const other = { ...full, F: teams[3].id, 'SF-14': teams[3].id, 'QF-4': teams[3].id };
  assert.equal((await saveBracketEntry(bob.id, { picks: other, tiebreak: { champ: 28, opp: 17 } }, { env: ENV_ON, now: BEFORE, contest })).ok, true);
  await enter(alice); await enter(bob);

  const view = await bracketBoard(alice.id, contest, { now: BEFORE, results: {} });
  const mine = view.rows.find((r) => r.isYou);
  const bobRow = view.rows.find((r) => r.handle === bob.handle);
  assert.ok(mine.champion && mine.tiebreak && mine.href, 'my own row shows my own picks');
  assert.equal(mine.tiebreak.total, 55);
  assert.ok(bobRow, 'his row is on the board');
  assert.deepEqual([bobRow.champion, bobRow.tiebreak, bobRow.href], [null, null, null], 'but not his picks, tiebreak or link');
  for (const r of view.rows.filter((x) => !x.isYou)) assert.deepEqual([r.champion, r.tiebreak, r.href], [null, null, null], r.handle);
  assert.equal(view.rows.every((r) => r.rank === null), true, 'no ranks before there is anything to rank');

  // the tree page
  assert.deepEqual(await entryView(alice.id, contest, bob.handle, { now: BEFORE, results: {} }), { hidden: true, handle: bob.handle });
  assert.equal((await entryView(alice.id, contest, alice.handle, { now: BEFORE, results: {} })).picks.F, picksFor(contest).F);
  assert.equal((await entryView(alice.id, contest, 'me', { now: BEFORE, results: {} })).isYou, true);
  assert.equal(await entryView(alice.id, contest, 'nobody-by-that-name', { now: BEFORE, results: {} }), null);
  assert.deepEqual(await entryView(null, contest, bob.handle, { now: BEFORE, results: {} }), { hidden: true, handle: bob.handle }, 'signed out sees nothing either');

  // after the lock everybody's
  const after = await bracketBoard(alice.id, contest, { now: AFTER, results: {} });
  const bob2 = after.rows.find((r) => r.handle === bob.handle);
  assert.equal(bob2.champion.teamId, teams[3].id);
  assert.deepEqual(bob2.tiebreak, { champ: 28, opp: 17, total: 45 });
  assert.equal(bob2.href, `/bracket/cfp/${bob.handle}`);
  const bobTree = await entryView(alice.id, contest, bob.handle, { now: AFTER, results: {} });
  assert.equal(bobTree.picks.F, teams[3].id);
  assert.equal(bobTree.hidden, undefined);
});

test('the house is on the Sportsvyn board only; a league board holds its members', async () => {
  const sv = await bracketBoard(alice.id, contest, { now: AFTER, results: {} });
  assert.deepEqual(sv.rows.filter((r) => r.isHouse).map((r) => r.handle).sort(), ['The_Chalk', 'The_Fade', 'The_Gut']);
  assert.ok(sv.rows.filter((r) => r.isHouse).every((r) => r.method && r.personaName), 'marked with their method line');

  league = await core.createRunLeague(alice.id, `Run ${NS}`.slice(0, 40), { sport: 'cfb', season: SEASON });
  assert.equal(league.ok, true);
  await sql`UPDATE player_leagues SET name = ${`Run ${NS}`} WHERE id = ${league.leagueId}`;
  assert.equal((await core.joinLeague(bob.id, league.joinCode)).ok, true);
  await enter(alice, league.leagueId); await enter(bob, league.leagueId);

  const lb = await bracketBoard(alice.id, contest, { leagueId: String(league.leagueId), now: AFTER, results: {} });
  assert.equal(lb.missing, undefined);
  assert.deepEqual(lb.rows.map((r) => r.handle).sort(), [alice.handle, bob.handle].sort());
  assert.equal(lb.rows.some((r) => r.isHouse), false, 'never the house on a league board');
  assert.equal(lb.scope.id, league.leagueId);
  // carol is in no league: she cannot name it, and it is not hers to read
  assert.equal((await bracketBoard(carol.id, contest, { leagueId: String(league.leagueId), now: AFTER, results: {} })).missing, true);
});

test('ONE run:cfb league shows on the Run board AND the Bracket board', async () => {
  const run = await leaguesForBoard(alice.id, 'run', 'cfb');
  const bracket = await leaguesForBoard(alice.id, 'bracket', 'cfb');
  assert.equal(run.some((l) => l.id === league.leagueId), true);
  assert.equal(bracket.some((l) => l.id === league.leagueId), true);
  // and not on a board it has no claim on
  assert.equal((await leaguesForBoard(alice.id, 'bracket', 'nfl')).some((l) => l.id === league.leagueId), false);
  assert.equal((await leaguesForBoard(alice.id, 'weekly', 'nfl')).some((l) => l.id === league.leagueId), false);
});

test('SETTLE: writes score, max_score and ranks; the tiebreak decides ties once the title is final; idempotent', async () => {
  // the chalk bracket is the whole truth, with a title score of 31-24 (total 55, margin 7)
  const full = picksFor(contest);
  const seedOf = (id) => [...contest.field].find(([, t]) => t === id)[0];
  const results = {};
  for (const s of contest.shape.slots) {
    const [x, y] = [s.a, s.b].map((sd) => (sd.seed != null ? contest.field.get(sd.seed) : results[sd.from].winner));
    const w = seedOf(x) < seedOf(y) ? x : y;
    results[s.id] = { winner: w, loser: w === x ? y : x, final: true, champPts: 31, oppPts: 24 };
  }
  // alice = the chalk bracket with a 31-24 guess; carol files the same picks with a worse guess
  await saveBracketEntry(carol.id, { picks: full, tiebreak: { champ: 45, opp: 3 } }, { env: ENV_ON, now: BEFORE, contest });
  await saveBracketEntry(alice.id, { picks: full, tiebreak: { champ: 31, opp: 24 } }, { env: ENV_ON, now: BEFORE, contest });
  await enter(carol);

  const a = await settleBracket(contest, { results, now: AFTER });
  assert.equal(a.settled, true);
  const rows = await sql`SELECT e.user_id, e.score, e.max_score, e.ranks FROM contest_entries e WHERE e.contest_id = ${contest.id}`;
  const by = new Map(rows.map((r) => [r.user_id, r]));
  assert.equal(Number(by.get(alice.id).score), 280);
  assert.equal(Number(by.get(alice.id).max_score), 280);
  assert.equal(by.get(alice.id).ranks.rank, 1, 'the closest title guess wins the tie');
  assert.equal(by.get(carol.id).ranks.rank > by.get(alice.id).ranks.rank, true);
  // bob picked a different champion, so he trails; every complete entry has a rank
  assert.ok(Number(by.get(bob.id).score) < 280);
  assert.ok(rows.every((r) => r.ranks && r.ranks.rank >= 1));
  const [c] = await sql`SELECT settled, settled_at FROM contests WHERE id = ${contest.id}`;
  assert.equal(c.settled, true);

  const snapshot = JSON.stringify(rows.sort((x, y) => x.user_id - y.user_id));
  await settleBracket(contest, { results, now: AFTER });
  const rows2 = await sql`SELECT e.user_id, e.score, e.max_score, e.ranks FROM contest_entries e WHERE e.contest_id = ${contest.id}`;
  assert.equal(JSON.stringify(rows2.sort((x, y) => x.user_id - y.user_id)), snapshot, 'settling twice writes the same rows');

  // the board agrees with what settle wrote (read time, same engine), and the tiebreak is public by now
  const view = await bracketBoard(alice.id, contest, { now: AFTER, results });
  assert.equal(view.titleFinal, true);
  assert.equal(view.rows.find((r) => r.isYou).rank, 1);
  assert.equal(view.rows.find((r) => r.handle === carol.handle).rank > 1, true);
});

test('settle before the title is final leaves the contest open and the tiebreak out of the ranks', async () => {
  await sql`UPDATE contests SET settled = false, settled_at = NULL WHERE id = ${contest.id}`;
  const partial = { 'R1-5v12': { winner: teams[4].id, loser: teams[11].id, final: true, champPts: 24, oppPts: 17 } };
  const r = await settleBracket(contest, { results: partial, now: AFTER });
  assert.equal(r.settled, false);
  const [c] = await sql`SELECT settled FROM contests WHERE id = ${contest.id}`;
  assert.equal(c.settled, false);
  const rows = await sql`SELECT user_id, ranks FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ANY(${[alice.id, carol.id]})`;
  assert.deepEqual(rows.map((x) => x.ranks.rank), [1, 1], 'tied on points, equal ranks - the tiebreak waits for the title game');
});

test('RANKING: after the lock a partial bracket is a ranked row, zero picks is not, a missing tiebreak is last among ties', async () => {
  const mk = async (tag) => (await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-${tag}@example.invalid`}, ${`bk_${tag}_${Date.now() % 1e6}`}) RETURNING id, handle`)[0];
  const dave = await mk('dave'); const erin = await mk('erin'); const fran = await mk('fran');
  const seedOf = (id) => [...contest.field].find(([, t]) => t === id)[0];
  const results = {};
  for (const s of contest.shape.slots) {
    const [x, y] = [s.a, s.b].map((sd) => (sd.seed != null ? contest.field.get(sd.seed) : results[sd.from].winner));
    const w = seedOf(x) < seedOf(y) ? x : y;
    results[s.id] = { winner: w, loser: w === x ? y : x, final: true, champPts: 31, oppPts: 24 };
  }
  const o = { env: ENV_ON, now: BEFORE, contest };
  const full = picksFor(contest);
  assert.equal((await saveBracketEntry(dave.id, { picks: { 'R1-5v12': teams[4].id } }, o)).ok, true);   // one pick, no tiebreak
  assert.equal((await saveBracketEntry(erin.id, { picks: {} }, o)).ok, true);                         // nothing picked
  assert.equal((await saveBracketEntry(fran.id, { picks: full }, o)).ok, true);                       // all picks, NO tiebreak
  for (const u of [dave, erin, fran]) await enter(u);
  const view = await bracketBoard(alice.id, contest, { now: AFTER, results });
  const by = new Map(view.rows.map((r) => [r.handle, r]));
  assert.ok(by.has(dave.handle), 'a partial bracket is a row');
  assert.equal(by.get(dave.handle).complete, false);
  assert.equal(by.get(dave.handle).points, 10);
  assert.equal(by.get(dave.handle).maxLeft, 10, 'unpicked slots add nothing to max-left');
  assert.ok(by.get(dave.handle).rank > 1);
  assert.equal(by.has(erin.handle), false, 'zero picks is not a row');
  // alice and carol (31-24 / 45-3 guesses) and fran (none) all have 280: the missing tiebreak is last of the three
  assert.ok(by.get(fran.handle).rank > by.get(alice.handle).rank);
  assert.ok(by.get(fran.handle).rank > by.get(carol.handle).rank);
  await settleBracket(contest, { results, now: AFTER });
  const rows = await sql`SELECT user_id, score, ranks FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ANY(${[dave.id, erin.id, fran.id]})`;
  const r = new Map(rows.map((x) => [x.user_id, x]));
  assert.equal(r.get(erin.id).ranks, null);
  assert.equal(Number(r.get(erin.id).score), 0);
  assert.equal(r.get(dave.id).ranks.rank, by.get(dave.handle).rank, 'settle and the board agree');
  assert.equal(r.get(fran.id).ranks.rank, by.get(fran.handle).rank);
});

test('entryByHandle is case-insensitive', async () => {
  assert.equal((await entryByHandle(contest, alice.handle.toUpperCase())).userId, alice.id);
  assert.equal(await entryByHandle(contest, 'nobody_here_xyz'), null);
});
