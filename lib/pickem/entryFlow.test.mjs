// lib/pickem/entryFlow.test.mjs - the living board's laws against the
// database. Hermetic like the builder's tests: own league slug, own users,
// an OCTOBER 2031 window (the builder file owns August 2031 - different
// windows so the two files cannot cross-adopt boards when the suite runs
// them in parallel), torn down whole.
//
// CALENDAR FACT PINNED: Mon 2031-10-06 starts the window; the slate sits on
// Sat Oct 11 with a Sunday-UTC straggler.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureMark, sweepStale, sweepStaleLeagues } from '../testing/fixtureMark.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..', '..');
(function loadEnv(p) {
  let t; try { t = readFileSync(p, 'utf8'); } catch { return; }
  for (const line of t.split('\n')) {
    const s = line.trim(); if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('='); if (eq < 0) continue;
    const k = s.slice(0, eq).trim(); let v = s.slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
})(path.resolve(REPO, '.env.local'));

const { sql } = await import('../db.js');
const { ensurePickemBoard } = await import('./create.js');
const { savePick, pickemBoardView, pickemCardData } = await import('./entry.js');
const { winnerOf, gameRows, recordOf, progressOf } = await import('./view.js');

const MARK = fixtureMark('pickemtestentry');
const LG = MARK.slug('cfb');
const EMAIL_A = MARK.email('a');
const EMAIL_B = MARK.email('b');
// A KILLED RUN SKIPS after(): every name below is unique to this run (fixtureMark), and a dead
// run's rows of this family, an hour old or more, are removed before this one seeds.
await sweepStaleLeagues(sql, MARK);
await sweepStale(sql, MARK);
const src = (rel) => readFileSync(path.join(REPO, rel), 'utf8');

// The one wire shape a board game may have - the leak law's exact key set.
//
// FOUR KEYS ARGUED IN, per the law that says a new key here must be justified
// rather than merely added: home_team_id / away_team_id / home_rank / away_rank,
// added so a Pick'em row can wear an AP rank badge. The board previously sent
// only the two team NAME strings, so the badge was impossible without them.
//
// NONE OF THE FOUR IS VIEWER-SCOPED. A team's id and its AP rank are the same
// for every reader of the board - they carry no pick, no entry, no user id, and
// leak nothing about anyone. That is exactly why they are safe to add and why
// my_side stays the only field that differs between two viewers.
// THREE MORE ARGUED IN, 30 Aug: home_record / away_record / spread_home, so a
// board row can show the two facts a reader actually picks on. Same test as
// the rank badges and the same answer: a win-loss record and the market's
// consensus spread are identical for every reader of the board. They carry no
// pick, no entry and no user id, so they leak nothing - my_side is still the
// only field that differs between two viewers. All three are nullable and
// render as nothing when absent.
// TWO MORE ARGUED IN, 10 Sep: home_colors / away_colors, the helmet's two hex
// strings. Same test, same answer: a team's colors are a fact about the team,
// identical for every reader, carrying no pick, entry or user id. Nullable;
// null draws no helmet.
// THREE MORE KEYS FOR v2, and each passes the same test the others did: none
// is viewer-scoped. A live period and clock, and which network is carrying the
// game, are identical for every reader of the board - they carry no pick, no
// entry and no user id. my_side remains the only field that differs between
// two viewers, which is what this list exists to keep true.
// TWO MORE ARGUED IN, 25 Sep (HEADGEAR-WEB): home_abbr / away_abbr, the
// team's stored abbreviation, so the board can draw its headgear
// (lib/teams/headgear.js). A team's abbreviation is a fact about the team,
// identical for every reader, carrying no pick, entry or user id. Nullable;
// null draws the disc.
// THREE MORE ARGUED IN, tue-7 (CONFIDENCE): my_rank / my_points / void. UNLIKE the
// rest of this list, my_rank and my_points ARE viewer-scoped - they are the
// reader's OWN rank sheet and what it scored - which is exactly the class
// my_side belongs to: they carry the viewer's own entry and nobody else's, so
// two viewers differ in them and no viewer sees another's. `void` is a fact
// about the game (identical for every reader) and is false on a regular board.
// All three are null / false off a confidence board; the leak below is still
// pinned by the planted second entry.
// ONE MORE ARGUED IN, tue-10 (TIME TBD): kickoff_tbd - an unset MLB first pitch.
// A fact about the game, identical for every reader; false everywhere but MLB.
// ONE MORE ARGUED IN (sat, confidence lines): home_win_pct - the moneyline's
// de-vigged home win chance, the spread's class: the market's, same for every
// reader, null after kickoff or without a clean two-sided read.
const WIRE_KEYS = ['match_id', 'slug', 'kickoff_at', 'home', 'away', 'status',
  'home_score', 'away_score', 'kicked', 'my_side', 'graded', 'nopick',
  'home_team_id', 'away_team_id', 'home_rank', 'away_rank',
  'home_record', 'away_record', 'spread_home', 'frozen_spread_home', 'home_colors', 'away_colors',
  'period', 'clock', 'network', 'home_abbr', 'away_abbr',
  'my_rank', 'my_points', 'void', 'kickoff_tbd', 'home_win_pct'].sort();

const KO = {
  g1: '2031-10-11T16:00:00Z', // Sat noon ET - kicks first
  g2: '2031-10-11T19:30:00Z',
  g3: '2031-10-11T23:00:00Z',
  g4: '2031-10-12T00:30:00Z', // Sat 8:30 PM ET, Sunday in UTC
};
const OPEN = new Date('2031-10-07T13:00:00Z');      // Tue 9 AM ET, derived
const MIDSAT = new Date('2031-10-11T20:00:00Z');    // g1+g2 kicked, g3+g4 not

let leagueId, uA, uB, contestId;
const matchIds = {};

// ---- fixture ---------------------------------------------------------------
{
  leagueId = (await sql`
    INSERT INTO leagues (slug, name, sport, external_ids, metadata)
    VALUES (${LG}, 'Pickem Entry Test', 'cfb', '{}'::jsonb, '{}'::jsonb) RETURNING id`)[0].id;
  const tA = (await sql`INSERT INTO teams (league_id, slug, name, short_name, external_ids, metadata)
    VALUES (${leagueId}, 'pk2-alpha', 'Alpha', 'Alpha', '{}'::jsonb, '{}'::jsonb) RETURNING id`)[0].id;
  const tB = (await sql`INSERT INTO teams (league_id, slug, name, short_name, external_ids, metadata)
    VALUES (${leagueId}, 'pk2-beta', 'Beta', 'Beta', '{}'::jsonb, '{}'::jsonb) RETURNING id`)[0].id;
  for (const [key, ko] of Object.entries(KO)) {
    matchIds[key] = (await sql`
      INSERT INTO matches (league_id, slug, kickoff_at, status, home_team_id, away_team_id,
                           season_year, season_phase, week, external_ids, metadata)
      VALUES (${leagueId}, ${MARK.slug('pk2' + key)}, ${ko}, 'scheduled', ${tA}, ${tB},
              2031, 'REG', 99, '{}'::jsonb, '{}'::jsonb) RETURNING id`)[0].id;
  }
  for (const email of [EMAIL_A, EMAIL_B]) {
    await sql`INSERT INTO users (email) VALUES (${email}) ON CONFLICT DO NOTHING`;
  }
  uA = (await sql`SELECT id FROM users WHERE email = ${EMAIL_A}`)[0].id;
  uB = (await sql`SELECT id FROM users WHERE email = ${EMAIL_B}`)[0].id;
  const made = await ensurePickemBoard({ leagueSlug: LG, now: new Date('2031-10-08T12:00:00Z') });
  contestId = made.id;
}

after(async () => {
  await sql`DELETE FROM contest_entries WHERE contest_id = ${contestId}`;
  await sql`DELETE FROM contests WHERE game_type = 'pickem' AND sport = ${LG}`;
  await sql`DELETE FROM matches WHERE league_id = ${leagueId}`;
  await sql`DELETE FROM teams WHERE league_id = ${leagueId}`;
  await sql`DELETE FROM leagues WHERE id = ${leagueId}`;
  await sql`DELETE FROM users WHERE email IN (${EMAIL_A}, ${EMAIL_B})`;
});

// ---- the per-game lock -----------------------------------------------------

test('a pick saves before ITS kickoff, is refused after, exact at the boundary', async () => {
  const wed = new Date('2031-10-08T15:00:00Z');
  assert.equal((await savePick(uA, contestId, matchIds.g1, 'home', { now: wed })).ok, true,
    'Wednesday: every game is open');
  // Mid-Saturday: g1 kicked, g3 not
  const locked = await savePick(uA, contestId, matchIds.g1, 'away', { now: MIDSAT });
  assert.equal(locked.ok, false);
  assert.equal(locked.reason, 'game_locked', 'the error names the lock');
  assert.equal((await savePick(uA, contestId, matchIds.g3, 'away', { now: MIDSAT })).ok, true,
    'an un-kicked game on the same board still saves');
  // THE BOUNDARY IS EXACT: kickoff <= now seals - at the instant, sealed.
  const atKick = await savePick(uA, contestId, matchIds.g2, 'home', { now: new Date(KO.g2) });
  assert.equal(atKick.reason, 'game_locked', 'at the kickoff instant the pick is sealed');
  const justBefore = await savePick(uA, contestId, matchIds.g2, 'home',
    { now: new Date(new Date(KO.g2).getTime() - 1000) });
  assert.equal(justBefore.ok, true, 'one second before, it is still yours to change');
});

test('the failed save changed nothing - the sealed pick still reads home', async () => {
  const v = await pickemBoardView(uA, { now: MIDSAT });
  const g1 = v.games.find((g) => g.match_id === matchIds.g1);
  assert.equal(g1.my_side, 'home', 'the rejected away-flip never landed');
  assert.equal(g1.kicked, true);
});

// ---- mid-board entry -------------------------------------------------------

test('a mid-board entrant picks only what has not kicked; kicked games read no-pick', async () => {
  const r1 = await savePick(uB, contestId, matchIds.g1, 'home', { now: MIDSAT });
  assert.equal(r1.reason, 'game_locked', 'the kicked game refuses the newcomer too');
  assert.equal((await savePick(uB, contestId, matchIds.g4, 'away', { now: MIDSAT })).ok, true);
  const v = await pickemBoardView(uB, { now: MIDSAT });
  const g1 = v.games.find((g) => g.match_id === matchIds.g1);
  assert.equal(g1.nopick, true, 'kicked + unpicked = a no-pick row, dimmed, no mark');
  assert.equal(g1.my_side, null);
  assert.equal(v.progress.picked, 1);
});

// ---- sealed per-game: the leak law ----------------------------------------

// THE THREE MAPS LAND IN THEIR OWN KEYS. pickemBoardView builds records,
// spreads and colors in one Promise.all and destructures them by position;
// the helmets relay put the color map in the spreads' seat and shipped a board
// with home_colors null and spread_home null on every row. This reads the
// served board against the teams table: a dressed team's row carries exactly
// the two hexes the table holds, and a spread is a number or null, never a
// map.
// And the same guard with no board needed: the producers stand in the order
// the destructure names them. Read from the source, so DEV having no living
// board never turns this into a pass by early return.
test('pickemBoardView: the Promise.all producers are in destructure order (records, spreads, colors, networks, abbrs, h2h)', async () => {
  // POSITIONAL, AND NOW FOUR. The helmets relay shipped a board with every
  // colour null because a map was slipped into the wrong seat; the v2 reader
  // adds a fourth (networks) to the same array, so the guard counts four.
  // HEADGEAR-WEB appends a fifth (abbrs), last, so no earlier seat moves.
  // The confidence lines append a sixth (h2h, the moneyline), last again.
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./entry.js', import.meta.url), 'utf8');
  const start = src.indexOf('const [records, spreads, colors, networks, abbrs, h2h] = await Promise.all([');
  assert.ok(start > 0, 'the six-map destructure exists');
  const block = src.slice(start, src.indexOf(']);', start));
  const at = (s) => { const i = block.indexOf(s); assert.ok(i > 0, `${s} is produced in the block`); return i; };
  assert.ok(at('recordMapFor(') < at('getSpreadHome('), 'records before spreads');
  assert.ok(at('getSpreadHome(') < at('teamColorMap('), 'spreads before colors');
  assert.ok(at('teamColorMap(') < at('networksFor('), 'colors before networks');
  assert.ok(at('networksFor(') < at('teamAbbrMap('), 'networks before abbrs');
  assert.ok(at('teamAbbrMap(') < at('getH2hOdds('), 'abbrs before h2h');
});

test('records, spreads and colors reach the row they belong to', async () => {
  const { sql } = await import('../db.js');
  const v = await pickemBoardView(null, { sport: 'nfl' });
  if (v.phase === 'preopen' || !v.games?.length) return; // no board to read
  const ids = [...new Set(v.games.flatMap((g) => [g.home_team_id, g.away_team_id]).filter(Boolean))];
  const rows = await sql`SELECT id, color_primary, color_secondary, abbreviation FROM teams WHERE id = ANY(${ids}::int[])`;
  const want = new Map(rows.map((r) => [r.id, r.color_primary && r.color_secondary ? { primary: r.color_primary, secondary: r.color_secondary } : null]));
  const abbr = new Map(rows.map((r) => [r.id, r.abbreviation ?? null]));
  assert.ok([...want.values()].some(Boolean), 'at least one dressed team on the board, or this test proves nothing');
  for (const g of v.games) {
    assert.deepEqual(g.home_colors, want.get(g.home_team_id) ?? null, `${g.slug} home colors`);
    assert.deepEqual(g.away_colors, want.get(g.away_team_id) ?? null, `${g.slug} away colors`);
    assert.equal(g.home_abbr, abbr.get(g.home_team_id) ?? null, `${g.slug} home abbr`);
    assert.equal(g.away_abbr, abbr.get(g.away_team_id) ?? null, `${g.slug} away abbr`);
    assert.ok(g.spread_home == null || typeof g.spread_home === 'number', `${g.slug} spread_home is a number or null, got ${typeof g.spread_home}`);
    assert.ok(g.home_record == null || typeof g.home_record === 'string', `${g.slug} record is a string or null`);
  }
});

test('LEAK: the board payload carries MY picks and no trace of anyone else', async () => {
  // B holds a pick on g4 (planted above). Serve A's board.
  const v = await pickemBoardView(uA, { now: MIDSAT });
  for (const g of v.games) {
    assert.deepEqual(Object.keys(g).sort(), WIRE_KEYS,
      'a board game carries exactly the pinned key set - nothing rides along');
  }
  const g4 = v.games.find((g) => g.match_id === matchIds.g4);
  assert.equal(g4.my_side, null, "B's g4 pick must not surface as anyone's my_side");
  const flat = JSON.stringify(v);
  assert.ok(!flat.includes(String(uB)), "no other user's id in the wire");
  // NEGATIVE CONTROL: the same field carries A's own pick - the probe would
  // have caught a leak shaped like this.
  const g1 = v.games.find((g) => g.match_id === matchIds.g1);
  assert.equal(g1.my_side, 'home');
});

// ---- grading + record ------------------------------------------------------

test('grades and the record derive from finals; a no-pick final marks nobody', async () => {
  await sql`UPDATE matches SET status = 'final', home_score = 31, away_score = 17
    WHERE id = ${matchIds.g1}`;                       // A picked home: W
  await sql`UPDATE matches SET status = 'live', home_score = 14, away_score = 17
    WHERE id = ${matchIds.g2}`;
  const late = new Date('2031-10-11T21:30:00Z');
  const v = await pickemBoardView(uA, { now: late });
  const g1 = v.games.find((g) => g.match_id === matchIds.g1);
  assert.equal(g1.graded, 'W');
  assert.equal(v.record.wins, 1);
  assert.equal(v.record.losses, 0);
  assert.equal(v.record.pending, 3, 'live + the two un-kicked');
  assert.equal(v.record.anyKicked, true);
  // B never picked g1 - final, but no W, no L, a dim row.
  const vb = await pickemBoardView(uB, { now: late });
  const bg1 = vb.games.find((g) => g.match_id === matchIds.g1);
  assert.equal(bg1.nopick, true);
  assert.equal(bg1.graded, null);
  assert.equal(vb.record.wins, 0);
  assert.equal(vb.record.losses, 0);
  // cleanup for later tests: back to scheduled
  await sql`UPDATE matches SET status = 'scheduled', home_score = NULL, away_score = NULL
    WHERE id IN (${matchIds.g1}, ${matchIds.g2})`;
});

test('winnerOf: final + scores only; a tie crowns nobody', () => {
  assert.equal(winnerOf({ status: 'final', home_score: 20, away_score: 10 }), 'home');
  assert.equal(winnerOf({ status: 'final', home_score: 10, away_score: 20 }), 'away');
  assert.equal(winnerOf({ status: 'final', home_score: 20, away_score: 20 }), null);
  assert.equal(winnerOf({ status: 'live', home_score: 20, away_score: 10 }), null);
});

// ---- pre-open + never-404 --------------------------------------------------

test('before opens_at the view is preopen with no games; no board at all likewise', async () => {
  // SCOPED TO THIS FILE'S OWN BOARD, and it has to be. currentPickemBoard()
  // takes the latest UNSETTLED board with opens_at <= now, across every
  // pickem contest in the database - so an unscoped read at 2031-10-06,
  // BEFORE this file's October window opens, adopts whatever else is
  // unsettled and older. The builder file (pickem.test.mjs) owns AUGUST 2031
  // for exactly this reason, and that is precisely the board this assertion
  // picked up: August opens before October, so the separate windows protect
  // every OTHER test here and not this one. It passed only while the two
  // files did not overlap, and went red the moment three new pure test files
  // shifted the parallel schedule.
  //
  // The fixtures already carry the isolation key: `sport` holds the league
  // slug, unique per file and per run (fixtureMark: one family here, another there),
  // and the teardown on line 111 already deletes by it. Reading by it too
  // makes the assertion true about THIS file's board rather than about the
  // whole database - which is what it always meant.
  const v = await pickemBoardView(uA, { sport: LG, now: new Date('2031-10-06T12:00:00Z') });
  assert.equal(v.phase, 'preopen');
  assert.deepEqual(v.games, []);
  const none = await pickemBoardView(uA, { sport: LG, now: new Date('2020-01-01T00:00:00Z') });
  assert.equal(none.phase, 'preopen');
});

test('bare /pickem never renders a board, only redirects (relay 2c item 6)', () => {
  const t = src('app/pickem/page.js');
  assert.ok(!/notFound/.test(t), 'the bare route itself never 404s - it always has a sport to send you to');
  assert.match(t, /redirect\(`\/pickem\/\$\{sport\}`\)/);
  assert.match(t, /soonestPickemSport/, 'the redirect target is derived, never a hardcoded sport');
});

test('the sport route can never 404 for "no board yet" and holds the sign-in law', () => {
  const t = src('app/pickem/[sport]/page.js');
  // An UNKNOWN sport segment DOES 404 (a real refusal of bad input) - the
  // guarantee is narrower than the old single-route test's: no board yet is
  // never a 404, a nonsense /pickem/xyz correctly is.
  // THE ROUTE'S SPORTS are the football pair plus the daily NBA board
  // (lib/nba/dayPickem.js) - and nothing else.
  assert.match(t, /const ROUTE_SPORTS = \[\.\.\.PICKEM_SPORTS, 'nba'\];/);
  assert.match(t, /if \(!ROUTE_SPORTS\.includes\(sport\)\) notFound\(\);/);
  assert.match(t, /requireSignInInShell\(\{ isShell, userId, dest \}\)/);
  assert.match(t, /shellSigninHref\(dest, isShell\)/);
  assert.match(t, /pk-ghost/, 'the pre-open ghost renders, not an error');
});

// ---- lobby card ------------------------------------------------------------

test('the lobby card summary is viewer-scoped and ghosts without a board', async () => {
  const card = await pickemCardData(uA, { sport: LG, now: MIDSAT });
  assert.equal(card.entered, true);
  assert.equal(card.total, 4);
  assert.ok(card.picked >= 2);
  assert.equal(card.nextKickoff, KO.g3.replace('Z', '.000Z').replace('T', 'T'), 'next un-kicked kickoff');
  const nobody = await pickemCardData(null, { sport: LG, now: MIDSAT });
  assert.equal(nobody.entered, false, 'a stranger gets board facts, never an entry');
  assert.equal(await pickemCardData(uA, { sport: LG, now: new Date('2020-01-01T00:00:00Z') }), null);
});

// ---- ruling P1: the lock reads the CURRENT kickoff and live status ----------
//
// The snapshot froze g4 at Sun 00:30Z. The provider moves it EARLIER, to Sat
// 21:00Z, after the board was built. The save must refuse from the NEW time
// (the old snapshot law let a pick in until 00:30Z - after the game had
// really kicked), the board must draw it sealed, and the lobby card must stop
// counting it as pickable. A game that goes LIVE before any kickoff time is
// locked by its status alone. Restored in finally so no later test moves.
test('P1: a game moved EARLIER than the frozen board time is refused from its new time', async () => {
  const MOVED = '2031-10-11T21:00:00Z';
  const afterNewBeforeOld = new Date('2031-10-11T22:00:00Z'); // past MOVED, before the snapshot 00:30Z
  const snap = (await sql`SELECT board FROM contests WHERE id = ${contestId}`)[0].board
    .find((g) => g.match_id === matchIds.g4);
  assert.equal(new Date(snap.kickoff_at).toISOString(), new Date(KO.g4).toISOString(), 'the snapshot keeps the old time');
  try {
    await sql`UPDATE matches SET kickoff_at = ${MOVED} WHERE id = ${matchIds.g4}`;
    const before = await savePick(uA, contestId, matchIds.g4, 'home', { now: new Date(Date.parse(MOVED) - 1000) });
    assert.equal(before.ok, true, 'one second before the NEW kickoff it still saves');
    const r = await savePick(uA, contestId, matchIds.g4, 'away', { now: afterNewBeforeOld });
    assert.equal(r.ok, false, 'refused although the snapshot says it has not kicked');
    assert.equal(r.reason, 'game_locked');
    assert.equal(r.kickoffAt, new Date(MOVED).toISOString(), 'the error names the CURRENT kickoff');
    const atNew = await savePick(uA, contestId, matchIds.g4, 'away', { now: new Date(MOVED) });
    assert.equal(atNew.reason, 'game_locked', 'exact at the new kickoff instant');

    const v = await pickemBoardView(uA, { now: afterNewBeforeOld });
    const row = v.games.find((g) => g.match_id === matchIds.g4);
    assert.equal(row.kicked, true, 'the board seals it where the save does');
    assert.equal(new Date(row.kickoff_at).toISOString(), new Date(MOVED).toISOString(), 'and draws the current time');
    assert.equal(row.my_side, 'home', 'the refused flip never landed');
    const card = await pickemCardData(uA, { sport: LG, now: afterNewBeforeOld });
    assert.equal(card.pickable, 1, 'only g3 is still pickable on the lobby card');

    // STATUS ALONE LOCKS: back to the old time, but the game is live.
    await sql`UPDATE matches SET kickoff_at = ${KO.g4}, status = 'live' WHERE id = ${matchIds.g4}`;
    const live = await savePick(uA, contestId, matchIds.g4, 'away', { now: MIDSAT });
    assert.equal(live.reason, 'game_locked', 'a live game is locked whatever the clock says');
  } finally {
    await sql`UPDATE matches SET kickoff_at = ${KO.g4}, status = 'scheduled' WHERE id = ${matchIds.g4}`;
  }
});

test('P1: the save reads the match row, never the snapshot kickoff', () => {
  const t = src('lib/pickem/entry.js');
  const body = t.slice(t.indexOf('export async function savePick'), t.indexOf('async function saveDayPick'));
  assert.match(body, /SELECT id, kickoff_at, status,[\s\S]*FROM matches WHERE id = /);
  assert.match(body, /dayGameLocked\(m, now\)/);
  assert.doesNotMatch(body, /game\.kickoff_at\)\.getTime\(\) <= t/, 'the snapshot comparison is gone');
});
