// lib/bracketGame/multiBracket.test.mjs - the DB half of MANY BRACKETS (migration 160) under JOIN-FIRST (161): the
// 5-cap, name rules, the primary (only a Sportsvyn-placed bracket) / switch / delete-promotes, the contest_entries
// mirror, orphan adoption, legacy mode with the tables "missing", league rules and placements (cap, frozen at the
// lock, scored with the league's rules), settle, the house. joinFirst.test.mjs holds the join rules themselves.
// DEV, season 2094 (no real game uses it), sentinel users and league removed in after().
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const { sql } = await import('../db.js');
const core = await import('../leagues/core.js');
const { ensureBracketContest, bracketContest, myEntry, entriesFor, entryByHandle } = await import('./contest.js');
const { saveBracketEntry } = await import('./save.js');
const { createBracket, renameBracket, deleteBracket, setPrimaryBracket, listBrackets } = await import('./entries.js');
const { bracketBoard, entryView } = await import('./board.js');
const { settleBracket } = await import('./settle.js');
const { setLeagueRules, leagueRules } = await import('./leagueRules.js');
const { setLeagueEntries, changePlacements } = await import('./placements.js');
const { chalkBracket } = await import('../house/pickBracket.js');
const { bracketEntriesPresent, forgetAdoption } = await import('./tables.js');

const SEASON = 2094;
const NS = `multibk-${Date.now()}`;
const LOCK = '2094-12-19T01:00:00.000Z';
const BEFORE = new Date('2094-12-01T12:00:00Z');
const AFTER = new Date('2094-12-20T12:00:00Z');
const ENV = { BRACKET_CFP: 'on' };
let teams; let seeds; let contest; let alice; let bob; let carol; let dave; let league;
const o = () => ({ env: ENV, now: BEFORE, contest });
const chalk = () => chalkBracket(contest.shape, contest.field).picks;
const mkUser = async (tag) => (await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-${tag}@example.invalid`}, ${`mb_${tag}_${Date.now() % 1e6}`}) RETURNING id, handle`)[0];
const brackets = (u, extra = {}) => listBrackets(u.id, contest, extra);
/** Enter brackets in the Sportsvyn contest (join-first: nothing is there until its owner puts it there). */
const toSportsvyn = async (u, ...ids) => { for (const id of ids) assert.equal((await changePlacements(u.id, id, { add: ['sv'] }, o())).ok, true, `sv ${id}`); };
const mirror = async (u) => (await sql`SELECT lineup, meta, submitted_at, score FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${u.id}`)[0] ?? null;

/** Every game won by the higher seed, title game 31-24. */
function chalkResults() {
  const seedOf = (id) => [...contest.field].find(([, t]) => t === id)[0];
  const results = {};
  for (const s of contest.shape.slots) {
    const [x, y] = [s.a, s.b].map((sd) => (sd.seed != null ? contest.field.get(sd.seed) : results[sd.from].winner));
    const w = seedOf(x) < seedOf(y) ? x : y;
    results[s.id] = { winner: w, loser: w === x ? y : x, final: true, champPts: 31, oppPts: 24 };
  }
  return results;
}

before(async () => {
  assert.equal(await bracketEntriesPresent(), true, 'migrations 160 + 161 are applied on DEV (apply-migrations.mjs 160 161)');
  teams = await sql`SELECT t.id, t.abbreviation, t.name FROM teams t JOIN leagues l ON l.id = t.league_id AND l.slug = 'cfb' ORDER BY t.id LIMIT 12`;
  assert.equal(teams.length, 12);
  seeds = teams.map((t, i) => ({ teamId: t.id, seed: i + 1, abbr: t.abbreviation, name: t.name, colors: null }));
  [alice, bob, carol, dave] = await Promise.all(['alice', 'bob', 'carol', 'dave'].map(mkUser));
  const r = await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE });
  assert.equal(r.created, true);
  contest = await bracketContest('cfb', SEASON);
});

after(async () => {
  await sql`DELETE FROM contests WHERE game_type = 'bracket' AND season_year = ${SEASON}`;   // bracket_entries, league rows cascade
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
         + (SELECT count(*) FROM bracket_entries WHERE user_id IN (SELECT id FROM users WHERE email LIKE ${`${NS}-%@example.invalid`}))
         + (SELECT count(*) FROM player_leagues WHERE name LIKE ${`%${NS}%`}) AS n`;
  assert.equal(Number(n), 0, 'teardown left nothing behind');
});

test('the house is filed into bracket_entries too: one each, primary, named for the persona, in the Sportsvyn contest ONLY', async () => {
  const rows = await sql`SELECT b.name, b.is_primary, u.handle,
                                (SELECT array_agg(COALESCE(p.league_id, 0)) FROM bracket_placements p WHERE p.entry_id = b.id) AS placed
                           FROM bracket_entries b JOIN users u ON u.id = b.user_id WHERE b.contest_id = ${contest.id} AND u.is_house ORDER BY u.handle`;
  assert.deepEqual(rows.map((r) => r.handle), ['The_Chalk', 'The_Fade', 'The_Gut']);
  assert.deepEqual(rows.map((r) => r.name), ['The Chalk', 'The Fade', 'The Gut']);
  assert.ok(rows.every((r) => r.is_primary));
  assert.ok(rows.every((r) => JSON.stringify(r.placed) === '[0]'), 'the house plays the Sportsvyn contest and nothing else');
  await ensureBracketContest('cfb', SEASON, { seeds, firstKickoff: LOCK, now: BEFORE });
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM bracket_entries b JOIN users u ON u.id = b.user_id WHERE b.contest_id = ${contest.id} AND u.is_house`;
  assert.equal(n, 3, 'a re-run files nothing twice');
});

test('NAMES: trimmed and collapsed, 1-30, filtered, unique per player in any case; a new bracket is in no contest, so not primary', async () => {
  const a = await createBracket(alice.id, '   Chaos   Bracket ', o());
  assert.equal(a.ok, true);
  assert.equal(a.primary, false, 'join-first: a bracket outside the Sportsvyn contest is never the primary');
  const [row] = await sql`SELECT name FROM bracket_entries WHERE id = ${a.id}`;
  assert.equal(row.name, 'Chaos Bracket');
  assert.equal((await createBracket(alice.id, 'chaos bracket', o())).reason, 'dup_name', 'unique in any case');
  assert.equal((await createBracket(alice.id, '   ', o())).reason, 'empty');
  assert.equal((await createBracket(alice.id, 'x'.repeat(31), o())).reason, 'too_long');
  assert.equal((await createBracket(alice.id, 'fuck this', o())).reason, 'filtered');
  assert.equal((await createBracket(alice.id, 'Sc4nthorpe Class', o())).ok, true, 'no false positive');
  assert.equal((await createBracket(bob.id, 'Chaos Bracket', o())).ok, true, 'another player may use the same name');
  let list = await brackets(alice);
  assert.deepEqual(list.map((b) => [b.name, b.primary, b.inSportsvyn, b.leagueIds]), [['Chaos Bracket', false, false, []], ['Sc4nthorpe Class', false, false, []]]);
  await toSportsvyn(alice, list[0].id, list[1].id);
  list = await brackets(alice);
  assert.deepEqual(list.map((b) => [b.name, b.primary]), [['Chaos Bracket', true], ['Sc4nthorpe Class', false]], 'the oldest Sportsvyn bracket becomes primary');
});

test('THE 5-CAP: a sixth is refused, and so is a race for it', async () => {
  for (const n of ['Third', 'Fourth', 'Fifth']) assert.equal((await createBracket(alice.id, n, o())).ok, true, n);
  assert.equal((await brackets(alice)).length, 5);
  const six = await createBracket(alice.id, 'Sixth', o());
  assert.deepEqual([six.ok, six.reason], [false, 'cap']);
  // carol: two taps at once with one slot left
  for (const n of ['c1', 'c2', 'c3', 'c4']) await createBracket(carol.id, n, o());
  const race = await Promise.all([createBracket(carol.id, 'race one', o()), createBracket(carol.id, 'race two', o())]);
  assert.equal(race.filter((r) => r.ok).length, 1, 'exactly one of two racing creates gets the last slot');
  assert.equal(race.filter((r) => !r.ok && r.reason === 'cap').length, 1);
  assert.equal((await brackets(carol)).length, 5, 'never more than five');
});

test('SERVER REFUSALS: signed out, flag off, locked, not yours, no contest', async () => {
  assert.equal((await createBracket(null, 'x', o())).reason, 'signed_out');
  assert.equal((await createBracket(dave.id, 'x', { ...o(), env: {} })).reason, 'closed');
  assert.equal((await createBracket(dave.id, 'x', { ...o(), now: AFTER })).reason, 'locked');
  const [bobMain] = await brackets(bob);
  assert.equal((await renameBracket(dave.id, bobMain.id, 'mine now', o())).reason, 'not_yours');
  assert.equal((await deleteBracket(dave.id, bobMain.id, o())).reason, 'not_yours');
  assert.equal((await setPrimaryBracket(dave.id, bobMain.id, o())).reason, 'not_yours');
  assert.equal((await saveBracketEntry(dave.id, { picks: {}, entryId: bobMain.id }, o())).reason, 'not_yours');
  assert.equal((await renameBracket(bob.id, bobMain.id, 'Late', { ...o(), now: AFTER })).reason, 'locked', 'rename is frozen at the lock');
  assert.equal((await deleteBracket(bob.id, bobMain.id, { ...o(), now: AFTER })).reason, 'locked', 'and so is delete');
  assert.equal((await setPrimaryBracket(bob.id, bobMain.id, { ...o(), now: AFTER })).reason, 'locked');
  assert.equal((await brackets(dave)).length, 0, 'nothing was created by a refusal');
});

test('THE MIRROR: contest_entries always holds a copy of the primary - save, set primary, delete primary, delete last', async () => {
  const full = chalk();
  const [b1, b2] = [(await createBracket(dave.id, 'Alpha', o())).id, (await createBracket(dave.id, 'Beta', o())).id];
  await toSportsvyn(dave, b1, b2);
  assert.equal(await mirror(dave), null, 'an empty primary has no copy');
  // save into the primary: copied
  assert.equal((await saveBracketEntry(dave.id, { picks: { 'R1-5v12': teams[4].id } }, o())).entryId, b1, 'no entryId = the primary');
  assert.deepEqual((await mirror(dave)).lineup, { 'R1-5v12': teams[4].id });
  // save into the SECOND bracket: the primary's copy does not move
  assert.equal((await saveBracketEntry(dave.id, { picks: full, tiebreak: { champ: 31, opp: 24 }, entryId: b2 }, o())).ok, true);
  assert.deepEqual((await mirror(dave)).lineup, { 'R1-5v12': teams[4].id }, 'a non-primary save never touches the mirror');
  // set primary: the copy is now Beta's
  assert.equal((await setPrimaryBracket(dave.id, b2, o())).ok, true);
  assert.deepEqual((await mirror(dave)).lineup, full);
  assert.equal((await mirror(dave)).meta.tiebreak.champ, 31);
  assert.deepEqual((await brackets(dave)).map((b) => [b.name, b.primary]), [['Beta', true], ['Alpha', false]]);
  // delete the primary: the OLDEST remaining (Alpha) becomes primary, and the copy follows
  const del = await deleteBracket(dave.id, b2, o());
  assert.deepEqual([del.ok, del.promoted], [true, b1]);
  assert.deepEqual((await mirror(dave)).lineup, { 'R1-5v12': teams[4].id });
  // delete the last: the copy is gone
  assert.equal((await deleteBracket(dave.id, b1, o())).ok, true);
  assert.equal(await mirror(dave), null);
  assert.equal((await brackets(dave)).length, 0);
  // a first save with no bracket at all files 'My bracket' - in no contest, so not primary and no copy
  assert.equal((await saveBracketEntry(dave.id, { picks: { 'R1-5v12': teams[4].id } }, o())).ok, true);
  assert.deepEqual((await brackets(dave)).map((b) => [b.name, b.primary, b.inSportsvyn]), [['My bracket', false, false]]);
  assert.equal(await mirror(dave), null, 'not in the Sportsvyn contest: no contest_entries row');
  // entering it there makes it the primary and copies it
  await toSportsvyn(dave, (await brackets(dave))[0].id);
  assert.deepEqual((await mirror(dave)).lineup, { 'R1-5v12': teams[4].id });
});

test('ADOPTION and LEGACY: a contest_entries row with no bracket becomes "My bracket"; with the tables "missing" saves stay on contest_entries', async () => {
  // a save from the gap between deploy and migration: contest_entries only
  const legacy = await saveBracketEntry(bob.id, { picks: { 'R1-5v12': teams[4].id } }, { ...o(), present: false });
  assert.equal(legacy.ok, true);
  assert.equal(legacy.entryId, undefined, 'legacy mode has no bracket id');
  assert.deepEqual((await mirror(bob)).lineup, { 'R1-5v12': teams[4].id });
  const stored = await sql`SELECT lineup FROM bracket_entries WHERE contest_id = ${contest.id} AND user_id = ${bob.id}`;
  assert.ok(stored.every((r) => JSON.stringify(r.lineup) === '{}'), 'the bracket table was not written in legacy mode');
  // legacy reads: one bracket, from contest_entries
  const list = await brackets(bob, { present: false });
  assert.deepEqual(list.map((b) => [b.id, b.name, b.primary]), [[null, 'My bracket', true]]);
  assert.equal((await createBracket(bob.id, 'More', { ...o(), present: false })).reason, 'not_yet', 'many brackets wait for the migration');
  // with the tables back, the next read adopts nothing new here (bob has a bracket row) - but an orphan is adopted
  const [orphan] = await sql`INSERT INTO users (email, handle) VALUES (${`${NS}-orphan@example.invalid`}, ${`mb_orphan_${Date.now() % 1e6}`}) RETURNING id`;
  await sql`INSERT INTO contest_entries (contest_id, user_id, lineup, meta, submitted_at) VALUES (${contest.id}, ${orphan.id}, ${JSON.stringify({ 'R1-5v12': teams[4].id })}::jsonb, '{}'::jsonb, now())`;
  assert.equal((await sql`SELECT 1 FROM bracket_entries WHERE contest_id = ${contest.id} AND user_id = ${orphan.id}`).length, 0);
  forgetAdoption();                                                // reads adopt once per process; a fresh process would here
  const all = await entriesFor(contest);
  const adopted = all.find((e) => e.userId === orphan.id);
  assert.equal(adopted.bracketName, 'My bracket');
  assert.equal(adopted.primary, true);
  assert.deepEqual(adopted.placedIn, [0], 'an adopted bracket was in the Sportsvyn contest, and still is');
  assert.equal((await sql`SELECT 1 FROM bracket_entries WHERE contest_id = ${contest.id} AND user_id = ${orphan.id} AND is_primary`).length, 1);
  assert.deepEqual((await myEntry(orphan.id, contest)).picks, { 'R1-5v12': teams[4].id });
});

test('THE BOARD: every bracket is its own row ("handle · name"), the primary flagged; others\' picks stay hidden before the lock', async () => {
  const full = chalk();
  const [a1, a2] = await brackets(alice);
  await saveBracketEntry(alice.id, { picks: full, tiebreak: { champ: 31, opp: 24 }, entryId: a1.id }, o());
  await saveBracketEntry(alice.id, { picks: { ...full, F: teams[1].id }, tiebreak: { champ: 24, opp: 20 }, entryId: a2.id }, o());
  const view = await bracketBoard(bob.id, contest, { now: BEFORE, results: {} });
  const aRows = view.rows.filter((r) => r.handle === alice.handle);
  assert.deepEqual(aRows.map((r) => [r.bracketName, r.primary]).sort(), [['Chaos Bracket', true], ['Sc4nthorpe Class', false]]);
  assert.ok(aRows.every((r) => r.champion === null && r.tiebreak === null && r.href === null), 'hidden before the lock');
  // the tree links: the primary plain, the others ?b=<entryId>
  const after = await bracketBoard(bob.id, contest, { now: AFTER, results: {} });
  const hrefs = after.rows.filter((r) => r.handle === alice.handle).map((r) => r.href).sort();
  assert.deepEqual(hrefs, [`/bracket/cfp/${alice.handle}`, `/bracket/cfp/${alice.handle}?b=${a2.id}`].sort());
  // the tree of a non-primary bracket by ?b, and the default is the primary
  const v2 = await entryView(bob.id, contest, alice.handle, { now: AFTER, results: {}, entryId: a2.id });
  assert.equal(v2.picks.F, teams[1].id);
  assert.equal(v2.bracketName, 'Sc4nthorpe Class');
  assert.equal((await entryView(bob.id, contest, alice.handle, { now: AFTER, results: {} })).bracketName, 'Chaos Bracket');
  assert.deepEqual(await entryView(bob.id, contest, alice.handle, { now: BEFORE, results: {}, entryId: a2.id }), { hidden: true, handle: alice.handle });
  // 'me' with ?b
  assert.equal((await entryView(alice.id, contest, 'me', { now: BEFORE, results: {}, entryId: a2.id })).bracketName, 'Sc4nthorpe Class');
});

test('LEAGUE: owner-only settings, validated; a member picks brackets up to the cap; rules apply on the league board only', async () => {
  league = await core.createRunLeague(alice.id, `Run ${NS}`.slice(0, 40), { sport: 'cfb', season: SEASON });
  assert.equal(league.ok, true);
  await sql`UPDATE player_leagues SET name = ${`Run ${NS}`} WHERE id = ${league.leagueId}`;
  for (const u of [bob, carol]) assert.equal((await core.joinLeague(u.id, league.joinCode)).ok, true);
  const L = league.leagueId;

  assert.deepEqual(await leagueRules(L, contest.id), { maxEntries: 1, preset: 'standard', roundPoints: null, tiebreak: 'title' }, 'defaults');
  assert.equal((await setLeagueRules(bob.id, L, { maxEntries: 2 }, o())).reason, 'not_owner', 'a member is not the owner');
  assert.equal((await setLeagueRules(dave.id, L, { maxEntries: 2 }, o())).reason, 'not_owner');
  assert.equal((await setLeagueRules(alice.id, L, { maxEntries: 6 }, o())).reason, 'bad_entries');
  assert.equal((await setLeagueRules(alice.id, L, { maxEntries: 2, preset: 'custom', roundPoints: [1, 2, 3] }, o())).reason, 'bad_points');
  assert.equal((await setLeagueRules(alice.id, L, { maxEntries: 2, preset: 'custom', roundPoints: [1, 2, 3, 1001] }, o())).reason, 'bad_points');
  assert.equal((await setLeagueRules(alice.id, L, { maxEntries: 2, preset: 'nope' }, o())).reason, 'bad_preset');
  assert.equal((await setLeagueRules(alice.id, L, { maxEntries: 2, tiebreak: 'x' }, o())).reason, 'bad_tiebreak');
  assert.deepEqual(await leagueRules(L, contest.id), { maxEntries: 1, preset: 'standard', roundPoints: null, tiebreak: 'title' }, 'refusals changed nothing');

  const set = await setLeagueRules(alice.id, L, { maxEntries: 2, preset: 'custom', roundPoints: [1, 2, 3, 4], tiebreak: 'total' }, o());
  assert.equal(set.ok, true);
  assert.deepEqual(await leagueRules(L, contest.id), { maxEntries: 2, preset: 'custom', roundPoints: [1, 2, 3, 4], tiebreak: 'total' });

  // bob: two brackets, both chalk; carol none in the league. Members choose within the cap.
  const full = chalk();
  const b1 = (await createBracket(bob.id, 'Bob Two', o())).id;
  await saveBracketEntry(bob.id, { picks: full, tiebreak: { champ: 31, opp: 24 } }, o());               // the primary (adopted 'My bracket')
  await saveBracketEntry(bob.id, { picks: full, tiebreak: { champ: 31, opp: 24 }, entryId: b1 }, o());
  const mine = await brackets(bob);
  assert.equal(mine.length, 2);
  const ids = mine.map((b) => b.id);
  assert.equal((await setLeagueEntries(bob.id, L, ids, o())).ok, true);
  await toSportsvyn(bob, ...ids);
  const over = await setLeagueEntries(bob.id, L, [...ids, 9999999], o());
  assert.equal(over.reason, 'over_cap');
  assert.equal((await setLeagueEntries(bob.id, L, [(await brackets(alice))[0].id], o())).reason, 'not_yours', 'only your own brackets');
  assert.equal((await setLeagueEntries(dave.id, L, [], o())).reason, 'not_member');

  // the league board scores with the league's points: custom 1/2/3/4 (a chalk bracket = 4*1 + 4*2 + 2*3 + 4 = 22); Sportsvyn stays 280
  const results = chalkResults();
  const lb = await bracketBoard(bob.id, contest, { leagueId: String(L), now: AFTER, results });
  const bobRows = lb.rows.filter((r) => r.handle === bob.handle);
  assert.equal(bobRows.length, 2, 'both chosen brackets count');
  assert.ok(bobRows.every((r) => r.points === 22), `league points ${bobRows.map((r) => r.points)}`);
  assert.deepEqual(lb.rules, { maxEntries: 2, preset: 'custom', roundPoints: [1, 2, 3, 4], tiebreak: 'total' });
  assert.equal(lb.rows.some((r) => r.isHouse), false);
  const sv = await bracketBoard(bob.id, contest, { now: AFTER, results });
  assert.ok(sv.rows.filter((r) => r.handle === bob.handle).every((r) => r.points === 280), 'the same picks score 280 on the Sportsvyn board');
  assert.ok(sv.rows.some((r) => r.isHouse), 'the house is on the Sportsvyn board');

  // a cap lowered below the chosen count: only the first <cap> count, primary first
  assert.equal((await setLeagueRules(alice.id, L, { maxEntries: 1, preset: 'flat', tiebreak: 'none' }, o())).ok, true);
  const low = await bracketBoard(bob.id, contest, { leagueId: String(L), now: AFTER, results });
  const lowRows = low.rows.filter((r) => r.handle === bob.handle);
  assert.equal(lowRows.length, 1, 'cap 1 keeps one of the two chosen');
  assert.equal(lowRows[0].primary, true, 'the primary first');
  assert.equal(lowRows[0].points, 11, 'flat 1 per right pick');
  // JOIN-FIRST: alice put none of hers in this league, so none of hers plays here (no fallback to her primary)
  assert.equal(low.rows.filter((r) => r.handle === alice.handle).length, 0);
});

test('JUNK ?b= / entryId never reaches SQL: a refusal on writes, NOTHING on reads (the page 404s)', async () => {
  const { parseEntryId } = await import('./hrefs.js');
  for (const bad of ['abc', '1.5', '0', '-3', '', ['x', '2'], '99999999999', NaN, {}]) assert.equal(parseEntryId(bad), null, String(bad));
  assert.equal(parseEntryId('12'), 12);
  for (const bad of ['abc', NaN, '1;DROP', 0]) {
    assert.equal((await renameBracket(alice.id, bad, 'zzz', o())).reason, 'not_yours');
    assert.equal((await deleteBracket(alice.id, bad, o())).reason, 'not_yours');
    assert.equal((await setPrimaryBracket(alice.id, bad, o())).reason, 'not_yours');
    assert.equal((await saveBracketEntry(alice.id, { picks: chalk(), entryId: bad }, o())).reason, 'not_yours');
  }
  // STRICT (Derik, 8 Dec): an asked-for bracket is that bracket or nothing - never a quiet fallback to the primary.
  assert.equal(await myEntry(alice.id, contest, 'abc'), null, 'junk: no bracket, no throw');
  assert.equal(await entryByHandle(contest, alice.handle, 'abc'), null);
  const bobs = (await brackets(bob))[0].id;
  assert.equal(await myEntry(alice.id, contest, bobs), null, "someone else's id is not yours");
  assert.equal(await entryByHandle(contest, alice.handle, bobs), null, "another player's id under this handle is nothing");
  assert.equal(await entryView(alice.id, contest, 'me', { now: BEFORE, results: {}, entryId: bobs }), null);
  assert.equal(await entryView(bob.id, contest, alice.handle, { now: AFTER, results: {}, entryId: bobs }), null);
  assert.equal(await myEntry(alice.id, contest, null).then((e) => e.primary), true, 'no ?b: the primary');
});

test('SET PRIMARY is atomic and always leaves exactly one; a stranger\'s id changes nothing', async () => {
  const mine = await brackets(alice);
  const other = mine.find((b) => !b.primary && b.inSportsvyn);
  const outside = mine.find((b) => !b.inSportsvyn);
  assert.equal((await setPrimaryBracket(alice.id, outside.id, o())).reason, 'not_in_sportsvyn', 'only a Sportsvyn bracket can be the primary');
  const before = mine.find((b) => b.primary).id;
  assert.equal((await setPrimaryBracket(alice.id, (await brackets(bob))[0].id, o())).reason, 'not_yours');
  assert.equal((await brackets(alice)).find((b) => b.primary).id, before, 'not-yours left the primary alone');
  await Promise.all([setPrimaryBracket(alice.id, other.id, o()), setPrimaryBracket(alice.id, before, o())]);
  const rows = await sql`SELECT count(*)::int n FROM bracket_entries WHERE contest_id = ${contest.id} AND user_id = ${alice.id} AND is_primary`;
  assert.equal(rows[0].n, 1, 'two racing set-primaries leave one primary');
});

test('LEAGUE TREE: league board links carry ?league, and the tree scores with that league\'s rules for members only', async () => {
  const L = league.leagueId;
  await setLeagueRules(alice.id, L, { maxEntries: 1, preset: 'flat', tiebreak: 'none' }, o());   // already so, kept explicit
  const chaos = (await brackets(alice)).find((b) => b.name === 'Chaos Bracket').id;
  assert.equal((await setPrimaryBracket(alice.id, chaos, o())).ok, true);   // the full-chalk one
  assert.equal((await changePlacements(alice.id, chaos, { add: [L] }, o())).ok, true, 'alice enters it in her league');
  const results = chalkResults();
  const lb = await bracketBoard(bob.id, contest, { leagueId: String(L), now: AFTER, results });
  const aRow = lb.rows.find((r) => r.handle === alice.handle);
  assert.match(aRow.href, new RegExp(`league=${L}$`));
  assert.ok(lb.players >= 1 && lb.players <= lb.field, 'distinct players, never more than brackets');
  const sv = await bracketBoard(bob.id, contest, { now: AFTER, results });
  assert.ok(sv.rows.every((r) => !r.href || !/league=/.test(r.href)), 'the Sportsvyn board links stay plain');
  const member = await entryView(bob.id, contest, alice.handle, { now: AFTER, results, leagueId: String(L) });
  assert.equal(member.league.id, L);
  assert.equal(member.rules.preset, 'flat');
  assert.equal(member.points, 11, 'flat 1 per right pick, as the league board says');
  // STRICT ?league: a non-member, or a junk id, gets nothing (the page 404s); the plain view is the URL without it.
  assert.equal(await entryView(dave.id, contest, alice.handle, { now: AFTER, results, leagueId: String(L) }), null, 'a non-member: 404');
  assert.equal(await entryView(bob.id, contest, alice.handle, { now: AFTER, results, leagueId: 'abc' }), null, 'junk league: 404');
  assert.equal((await entryView(dave.id, contest, alice.handle, { now: AFTER, results })).points, 280, 'no ?league: standard points');
  // A league opens only the brackets it COUNTS: with a cap of 1, alice's non-counted bracket is a 404 through it...
  const notCounted = (await brackets(alice)).find((b) => !b.primary);
  assert.equal(await entryView(bob.id, contest, alice.handle, { now: AFTER, results, leagueId: String(L), entryId: notCounted.id }), null, 'not counted in this league: 404');
  // ...while alice herself may open any of her own through it.
  assert.equal((await entryView(alice.id, contest, 'me', { now: AFTER, results, leagueId: String(L), entryId: notCounted.id })).entryId, notCounted.id);
});

test('FROZEN AT THE LOCK: league rules and entries refuse after it, and nothing changes', async () => {
  const L = league.leagueId;
  const before = await leagueRules(L, contest.id);
  assert.equal((await setLeagueRules(alice.id, L, { maxEntries: 5, preset: 'upset' }, { ...o(), now: AFTER })).reason, 'locked');
  assert.equal((await setLeagueEntries(bob.id, L, [], { ...o(), now: AFTER })).reason, 'locked');
  assert.deepEqual(await leagueRules(L, contest.id), before);
  assert.equal((await setLeagueRules(alice.id, L, { maxEntries: 5 }, { ...o(), env: {} })).reason, 'closed');
});

test('SETTLE: every bracket is scored and ranked in bracket_entries; the primary\'s numbers are mirrored into contest_entries', async () => {
  const results = chalkResults();
  const s = await settleBracket(contest, { results, now: AFTER });
  assert.equal(s.settled, true);
  const rows = await sql`SELECT b.id, b.user_id, b.is_primary, b.score, b.ranks FROM bracket_entries b WHERE b.contest_id = ${contest.id} AND b.submitted_at IS NOT NULL
                            AND EXISTS (SELECT 1 FROM bracket_placements p WHERE p.entry_id = b.id AND p.league_id IS NULL)`;
  assert.ok(rows.length >= 5);
  assert.ok(rows.every((r) => r.score != null && r.ranks && r.ranks.rank >= 1), 'every Sportsvyn bracket with picks is ranked');
  const [aliceAlt] = rows.filter((r) => r.user_id === alice.id && !r.is_primary);
  assert.ok(Number(aliceAlt.score) < 280, 'the upset-champion bracket scores less than chalk');
  for (const u of [alice, bob]) {
    const prim = rows.find((r) => r.user_id === u.id && r.is_primary);
    const m = await mirror(u);
    assert.equal(Number(m.score), Number(prim.score), `${u.handle}'s contest_entries mirrors the primary`);
  }
  const [ce] = await sql`SELECT ranks FROM contest_entries WHERE contest_id = ${contest.id} AND user_id = ${alice.id}`;
  assert.equal(ce.ranks.rank, rows.find((r) => r.user_id === alice.id && r.is_primary).ranks.rank);
  // idempotent
  const again = await sql`SELECT b.id, b.score, b.ranks FROM bracket_entries b WHERE b.contest_id = ${contest.id} AND b.submitted_at IS NOT NULL ORDER BY b.id`;
  await settleBracket(contest, { results, now: AFTER });
  const again2 = await sql`SELECT b.id, b.score, b.ranks FROM bracket_entries b WHERE b.contest_id = ${contest.id} AND b.submitted_at IS NOT NULL ORDER BY b.id`;
  assert.deepEqual(again2, again);
});
