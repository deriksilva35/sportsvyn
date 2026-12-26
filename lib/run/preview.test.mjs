// lib/run/preview.test.mjs - four rounds on four days, keyed so they cannot
// collide with the real ones.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { previewBoardFor, etDayOf, rowsForEtDay } from './preview.js';
import { clubStarters, probablesByClub } from './pool.js';
import { refuseReason, SLOTS, MAX_PER_CLUB } from './rules.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (rel) => readFileSync(path.join(REPO, rel), 'utf8');

const g = (id, iso, home, away) => ({
  match_id: id, slug: `g${id}`, kickoff_at: iso,
  home_team_id: home[0], home_abbr: home[1], home_name: home[1], home_c1: '#1', home_c2: '#2',
  away_team_id: away[0], away_abbr: away[1], away_name: away[1], away_c1: '#3', away_c2: '#4',
});
const DAY = [
  g(1, '2026-09-24T16:35:00Z', [10, 'NYY'], [11, 'BAL']),
  g(2, '2026-09-24T20:10:00Z', [12, 'LAD'], [13, 'SD']),
  // A DOUBLEHEADER: the same pair again, later.
  g(3, '2026-09-24T23:05:00Z', [10, 'NYY'], [11, 'BAL']),
];

test('THE BOARD IS CLUBS, and a doubleheader gives a club ONE tile', () => {
  const { clubs, meta } = previewBoardFor('2026-09-24', DAY, 1);
  assert.ok(Array.isArray(clubs), 'contests.board is an array for every game');
  assert.deepEqual(clubs.map((c) => c.abbr), ['BAL', 'LAD', 'NYY', 'SD']);
  // The grid is clubs. A club playing twice is still one club you may take
  // three players from - its players simply score both games.
  assert.equal(clubs.find((c) => c.abbr === 'NYY').games, 2);
  assert.equal(clubs.find((c) => c.abbr === 'LAD').games, 1);
  assert.deepEqual(meta.matchIds, [1, 2, 3]);
  // THE ROUND LOCKS AT THE DAY'S EARLIEST FIRST PITCH.
  assert.equal(meta.firstPitch, '2026-09-24T16:35:00.000Z');
});

test('THE PREVIEW SAYS SO IN ITS OWN META, not only on the card', () => {
  const { meta } = previewBoardFor('2026-09-24', DAY, 1);
  assert.equal(meta.preview, true);
  assert.equal(meta.season_label, 'PREVIEW · regular season');
  assert.equal(meta.roundIndex, 1);
  assert.equal(meta.label, 'Wild Card · preview');
  assert.equal(meta.day, '2026-09-24');
  // Round 4 is the World Series slot, labelled as a preview.
  assert.equal(previewBoardFor('2026-09-27', DAY, 4).meta.label, 'World Series · preview');
});

test('NO BYES IN THE PREVIEW - every club on the board is playing', () => {
  const { clubs } = previewBoardFor('2026-09-24', DAY, 1);
  assert.ok(clubs.every((c) => c.bye === false));
  // So the bye refusal is inert and the alive check is the only one that
  // fires - the same posture every non-wild-card round takes.
  const board = { round: 'wild_card', firstPitch: '2026-09-24T16:35:00Z', clubs };
  const now = new Date('2026-09-24T12:00:00Z');
  assert.equal(refuseReason({}, 'bat1', { playerId: 1, teamId: 10, kind: 'bat' }, { board, now }), null);
  assert.equal(refuseReason({}, 'bat1', { playerId: 1, teamId: 99, kind: 'bat' }, { board, now }), 'club_not_alive');
});

test('THE RULES ARE THE RULES: nine, three per club, a lock per club', () => {
  const { clubs, meta } = previewBoardFor('2026-09-24', DAY, 1);
  const board = { round: 'wild_card', firstPitch: meta.firstPitch, clubs };
  const before = new Date('2026-09-24T12:00:00Z');
  assert.equal(SLOTS.length, 9);
  const three = { bat1: { playerId: '1', teamId: 10 }, bat2: { playerId: '2', teamId: 10 }, bat3: { playerId: '3', teamId: 10 } };
  assert.equal(MAX_PER_CLUB, 3);
  assert.equal(refuseReason(three, 'bat4', { playerId: 4, teamId: 10, kind: 'bat' }, { board, now: before }), 'max_per_club');
  // A LOCK PER CLUB, at its own first game - the preview's rule is the
  // postseason's. At NYY-BAL's first pitch NYY is sealed and LAD is not.
  const after = new Date(meta.firstPitch);
  const games = DAY.map((r) => ({ matchId: String(r.match_id), kickoffAt: r.kickoff_at, status: 'scheduled',
    homeTeamId: r.home_team_id, awayTeamId: r.away_team_id }));
  assert.equal(refuseReason({}, 'bat1', { playerId: 1, teamId: 10, kind: 'bat' }, { board, now: after, games }), 'game_started');
  assert.equal(refuseReason({}, 'bat1', { playerId: 5, teamId: 12, kind: 'bat' }, { board, now: after, games }), null);
});

test('DATE-KEYED, so the preview cannot occupy the real rounds\' keys', () => {
  // A real round is keyed (game_type, sport, season_year, week) 1-4 through
  // idx_contests_week, which is UNIQUE and partial on puzzle_date IS NULL. If
  // the preview reused weeks 1-4 the October import would find "round 1
  // exists" and never open the real one.
  const s = src('lib/run/preview.js');
  assert.match(s, /week, puzzle_date/, 'the insert names both columns');
  assert.match(s, /\$\{season\}, NULL, \$\{day\}/, 'week NULL, puzzle_date set');
  assert.match(s, /WHERE game_type = 'run' AND sport = \$\{sport\} AND puzzle_date = \$\{day\}/);   // keyed per sport (lib/run/sports.js)
  // And the real opener still keys on week, untouched by any of this.
  assert.match(src('lib/run/create.js'), /AND season_year = \$\{season\} AND week = \$\{week\}/);
});

test('THE PREVIEW SETTLES ON THE DAY\'S LAST FINAL, not on a series', () => {
  const s = src('lib/run/settle.js');
  // There are no series to decide, so "every match on this board final" is
  // the same gate in the vocabulary this round actually has.
  assert.match(s, /previewRoundComplete/);
  // The flag is read off the ROW'S meta - fetched if the caller did not bring
  // it, which is exactly what settleDueRun failed to do on 23 Sep.
  assert.match(s, /const preview = meta\?\.preview === true;/);
  // And the real path is unchanged - it still asks the series.
  assert.match(s, /const undecided = series\.filter\(\(s\) => s\.winner == null\);/);
});

test('THE BURN DOES NOT CROSS THE PREVIEW LINE', () => {
  // Preview and postseason are the same season. Without the scope a nine
  // spent in September would be gone from the real tournament.
  //
  // THE RUN ONLY. lib/october/pool.js was in this list and is not any more:
  // October has no burn, so it has no burn read to scope. The boundary itself is
  // pinned by lib/october/pool.test.mjs.
  assert.match(src('lib/run/pool.js'), /COALESCE\(\(c\.meta->>'preview'\)::boolean, false\) = \$\{preview\}/);
  // And the boards are separate for the same reason.
  assert.match(src('lib/run/board.js'), /COALESCE\(\(c\.meta->>'preview'\)::boolean, false\) = \$\{preview\}/);
});

// THE HOTFIX OF 24 SEP. A round is an ET calendar day - lib/october/create.js's
// rule - and these are the two sentences it has to keep true.
const WED = '2026-09-23';
const THU = '2026-09-24';
const WEEK = [
  // Wednesday 5:05 PM PT = 20:05 ET Wed = 00:05Z THURSDAY.
  g(21, '2026-09-24T00:05:00Z', [20, 'SEA'], [21, 'HOU']),
  g(22, '2026-09-23T17:10:00Z', [22, 'DET'], [23, 'WSH']),
  // Thursday's earliest real first pitch, 12:35 ET.
  g(23, '2026-09-24T16:35:00Z', [24, 'PIT'], [25, 'STL']),
  g(24, '2026-09-24T23:05:00Z', [26, 'NYY'], [27, 'TB']),
  // Thursday 7:10 PM PT = 10:10 PM ET = 02:10Z FRIDAY, still Thursday's round.
  g(25, '2026-09-25T02:10:00Z', [28, 'LAD'], [29, 'SD']),
];

test('A 5:05 PM PT GAME ON WEDNESDAY IS IN WEDNESDAY\'S ROUND, never Thursday\'s', () => {
  assert.equal(etDayOf('2026-09-24T00:05:00Z'), WED, '00:05Z Thu is 8:05 PM ET Wed');
  const wed = rowsForEtDay(WEEK, WED).map((r) => r.match_id);
  const thu = rowsForEtDay(WEEK, THU).map((r) => r.match_id);
  assert.deepEqual(wed, [22, 21]);
  assert.ok(!thu.includes(21), 'the West Coast Wednesday game is not on Thursday\'s board');
  assert.deepEqual(thu, [23, 24, 25], 'a late West Coast Thursday game stays on Thursday');
});

test('THURSDAY LOCKS AT THURSDAY\'S EARLIEST FIRST PITCH', () => {
  // Handed the rows in the WRONG order: the lock is a minimum, not rows[0].
  const thu = rowsForEtDay(WEEK, THU).reverse();
  const { meta } = previewBoardFor(THU, thu, 1);
  assert.equal(meta.firstPitch, '2026-09-24T16:35:00.000Z');
  // And never Wednesday night's 00:05Z game, which a UTC day would have made
  // Thursday's "earliest".
  const utcThu = WEEK.filter((r) => r.kickoff_at.startsWith(THU));
  assert.equal(previewBoardFor(THU, utcThu, 1).meta.firstPitch, '2026-09-24T00:05:00.000Z',
    'the UTC grouping is the bug this test exists for');
  assert.notEqual(meta.firstPitch, '2026-09-24T00:05:00.000Z');
});

test('THE ET DAY FOLLOWS DST - a November game still lands on its own evening', () => {
  // 1 Nov 2026 is after the fall-back: ET is UTC-5, so 04:30Z is 11:30 PM ET.
  assert.equal(etDayOf('2026-11-02T04:30:00Z'), '2026-11-01');
  assert.equal(etDayOf('2026-11-02T05:30:00Z'), '2026-11-02');
  assert.equal(etDayOf('not a date'), null);
});

test('clubsOnDay DECIDES THE DAY THROUGH rowsForEtDay, not a UTC date cast', () => {
  const body = src('lib/run/preview.js').split('export async function clubsOnDay')[1].split('\n}\n')[0];
  assert.match(body, /rowsForEtDay\(rows, d\)/);
  assert.doesNotMatch(body, /kickoff_at::date/);
});

test('THE HOUSE FILES AT ROUND OPEN, in both openers, and reads the preview burn', () => {
  for (const f of ['lib/run/create.js', 'lib/run/preview.js']) {
    assert.match(src(f), /\(await import\('\.\.\/house\/run\.js'\)\)\.fileRunRound\(row, \{ now \}\)/, f);
  }
  const house = src('lib/house/run.js');
  const fn = house.slice(house.indexOf('export async function fileRun('), house.indexOf('export async function fileRunRound'));
  assert.match(fn, /runUsedPlayers\(userId, contest\.season_year, \{\s*excludeContestId: contest\.id, preview: isRunPreview\(contest\), previewSet: previewSetOf\(contest\), sport,\s*\}\)/);
});

// THE PANEL'S ARMS ARE STARTERS (hotfix 24 Sep).
const arm = (name, position, ppg, extra = {}) => ({ playerId: name, name, kind: 'arm', team: 'NYY', position, ppg, ...extra });
const bat = (name, ppg) => ({ playerId: name, name, kind: 'bat', team: 'NYY', position: 'OF', ppg });

test('ARMS: the probable (or the SPs) lead, and every other arm is the Bullpen (tue-5)', () => {
  const rows = [arm('Gerrit Cole', 'SP', 18), arm('David Bednar', 'RP', 4), arm('Luke Weaver', 'RP', 5),
    arm('Cam Schlittler', 'SP', 24), bat('Aaron Judge', 11), bat('Juan Soto', 13)];
  const groups = (cut) => Object.fromEntries(['lead', 'bullpen', 'nine', 'bench'].map((k) => [k, cut.rows.filter((r) => r.group === k).map((r) => r.name)]));
  // No probable, no frozen G1: the SPs lead by PPG, the RPs are the Bullpen -
  // offered now, collapsed; they used to be dropped.
  assert.deepEqual(groups(clubStarters(rows)), {
    lead: ['Cam Schlittler', 'Gerrit Cole'], bullpen: ['Luke Weaver', 'David Bednar'], nine: ['Juan Soto', 'Aaron Judge'], bench: [],
  });
  // An opener LISTED AS RP who is today's probable leads alone, flagged G1.
  const opener = clubStarters(rows, { probable: { name: 'Luke Weaver' } }).rows;
  assert.equal(opener[0].name, 'Luke Weaver');
  assert.equal(opener[0].probable, true);
  assert.equal(opener[0].gameNo, 1);
  assert.deepEqual(opener.filter((r) => r.group === 'lead').map((r) => r.name), ['Luke Weaver']);
  assert.ok(opener.some((r) => r.name === 'David Bednar' && r.group === 'bullpen'));
  // G1 then G2 when BDL has both; without G2 the second SP is the Bullpen.
  const both = clubStarters(rows, { probable: { name: 'Gerrit Cole' }, probable2: { name: 'Cam Schlittler' } }).rows.filter((r) => r.group === 'lead');
  assert.deepEqual(both.map((r) => [r.name, r.gameNo]), [['Gerrit Cole', 1], ['Cam Schlittler', 2]], 'G1 first even with the lower PPG');
  const one = clubStarters(rows, { probable: { name: 'Gerrit Cole' } }).rows;
  assert.deepEqual(one.filter((r) => r.group === 'lead').map((r) => r.name), ['Gerrit Cole']);
  assert.equal(one.find((r) => r.name === 'Cam Schlittler').group, 'bullpen');
});

test('BATS: the posted nine IN BATTING ORDER, the rest the Bench by PPG (tue-5)', () => {
  const rows = [bat('Aaron Judge', 11), bat('Juan Soto', 13), bat('Benched Guy', 20), bat('Other Bench', 2)];
  const posted = [{ name: 'Aaron Judge', order: 2 }, { name: 'Juan Soto', order: 3 }];
  const cut = clubStarters(rows, { posted }).rows;
  assert.deepEqual(cut.map((r) => [r.name, r.group, r.order]), [
    ['Aaron Judge', 'nine', 2], ['Juan Soto', 'nine', 3], ['Benched Guy', 'bench', null], ['Other Bench', 'bench', null],
  ]);
});

test('BATS BEFORE THE CARD: the PROJECTED nine from the last final, in order; a posted card replaces it (tue-5)', () => {
  const rows = [bat('Aaron Judge', 11), bat('Juan Soto', 13), bat('Benched Guy', 20)];
  const projected = [{ name: 'Juan Soto', order: 1 }, { name: 'Aaron Judge', order: 2 }];
  const before = clubStarters(rows, { projected });
  assert.equal(before.projected, true);
  assert.deepEqual(before.rows.map((r) => [r.name, r.group, r.order, r.projected]), [
    ['Juan Soto', 'nine', 1, true], ['Aaron Judge', 'nine', 2, true], ['Benched Guy', 'bench', null, false],
  ]);
  // The card posts with Benched Guy in it and Soto out: the posted card wins
  // outright - nothing of the projection survives.
  const after = clubStarters(rows, { projected, posted: [{ name: 'Benched Guy', order: 1 }, { name: 'Aaron Judge', order: 4 }] });
  assert.equal(after.projected, false);
  assert.equal(after.posted, true);
  assert.deepEqual(after.rows.map((r) => [r.name, r.group, r.order, r.projected]), [
    ['Benched Guy', 'nine', 1, false], ['Aaron Judge', 'nine', 4, false], ['Juan Soto', 'bench', null, false],
  ]);
  // No card and no projection: every bat, by PPG, as before.
  assert.deepEqual(clubStarters(rows).rows.map((r) => [r.name, r.group]), [['Benched Guy', 'nine'], ['Juan Soto', 'nine'], ['Aaron Judge', 'nine']]);
});

test('THE PROBABLE IS READ OFF EACH CLUB\'S NEXT UNFINISHED GAME', () => {
  const m = (id, ko, home, away, status, probables) => ({ id, kickoff_at: ko, home_team_id: home, away_team_id: away, status, probables });
  const by = probablesByClub([
    m(2, '2026-09-25T23:05:00Z', 10, 11, 'scheduled', { home: { name: 'Gerrit Cole' }, away: { name: 'X' } }),
    m(1, '2026-09-24T23:05:00Z', 10, 11, 'final', { home: { name: 'Old Guy' }, away: { name: 'Y' } }),
    m(3, '2026-09-24T23:05:00Z', 12, 13, 'scheduled', null),
  ]);
  assert.equal(by.get('10').name, 'Gerrit Cole', 'the final game is skipped');
  assert.equal(by.get('11').name, 'X');
  assert.equal(by.get('12'), null, 'not announced yet');
});
