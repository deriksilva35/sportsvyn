// lib/run/settle.test.mjs - a roster scores every game its clubs play, a
// swept club stops scoring, and nothing is zeroed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreRoster, clubStateFrom, runTotal, settleGate } from './settle.js';
import { readFileSync } from 'node:fs';
import { SLOTS, DNF, rosterState } from './rules.js';

const g = (matchId, playerId, row) => ({ match_id: matchId, bdl_player_id: String(playerId), ...row });
const pick = (playerId, teamId) => ({ playerId: String(playerId), teamId });

// Two arms, seven bats, across four clubs.
const ROSTER = {
  arm1: pick(10, 1), arm2: pick(11, 2),
  bat1: pick(1, 1), bat2: pick(2, 1), bat3: pick(3, 3), bat4: pick(4, 2),
  bat5: pick(5, 2), bat6: pick(6, 4), bat7: pick(7, 4),
};
const CLUBS = [
  { teamId: 1, abbr: 'TB', alive: true, gamesPlayed: 2 },
  { teamId: 2, abbr: 'ATL', alive: true, gamesPlayed: 2 },
  { teamId: 3, abbr: 'NYY', alive: false, gamesPlayed: 2 },   // swept
  { teamId: 4, abbr: 'SD', alive: false, gamesPlayed: 2 },    // swept
];

test('A ROSTER SCORES EVERY GAME ITS CLUB PLAYS IN THE ROUND', () => {
  // THE UNIT IS THE ROUND. A sweep is three games and a full series is five,
  // which is the whole strategic question: a safe club winning in three can
  // be worth less than a coin-flip club going the distance.
  const rows = [
    g(100, 1, { at_bats: 4, hits: 2, doubles: 1, rbi: 2 }),      // 12
    g(101, 1, { at_bats: 3, hits: 1, home_runs: 1, runs: 1 }),   // 12
  ];
  const c = scoreRoster(ROSTER, rows, CLUBS);
  const bat1 = c.slots.find((s) => s.slot === 'bat1');
  assert.equal(bat1.games, 2, 'two games, both counted');
  assert.equal(bat1.points, 24);
  // AND THE SUB-LINE IS THE ROUND'S, not one box score: 3-7 across both.
  assert.equal(bat1.line, '3-7 · 2B · HR · 2 RBI · 1 R');
});

test('A SWEPT CLUB STOPS SCORING AND NOTHING IS ZEROED', () => {
  // The relay's own rule, and the mock draws it: Judge's slot is marked OUT
  // and KEEPS 7.0. Zeroing would punish a reader twice for one call and make
  // the board unreadable - a 0 is indistinguishable from never appearing.
  const rows = [
    g(200, 3, { at_bats: 4, hits: 1, rbi: 1 }),   // 5
    g(201, 3, { at_bats: 3, hits: 1 }),           // 3
  ];
  const c = scoreRoster(ROSTER, rows, CLUBS);
  const swept = c.slots.find((s) => s.slot === 'bat3');
  assert.equal(swept.state, 'out');
  assert.equal(swept.points, 8, 'kept, not zeroed');
  assert.equal(swept.abbr, 'NYY');
  // The alive ones are not marked out.
  assert.equal(c.slots.find((s) => s.slot === 'bat1').state, 'pending');
  assert.equal(c.out, 3, 'bat3, bat6 and bat7 are on eliminated clubs');
  assert.equal(c.alive, 6);
  // AND THE TOTAL STILL INCLUDES THEM.
  assert.equal(c.total, 8);
});

test('A PLAYER WHO DID NOT APPEAR SCORES 0 ONLY ONCE HIS CLUB HAS PLAYED', () => {
  const played = scoreRoster(ROSTER, [], CLUBS);
  // Every club has gamesPlayed 2, so a player with no rows sat them out: 0,
  // not null. The bench is a risk the picker took.
  assert.ok(played.slots.every((s) => s.points === 0));
  // Before a club plays at all there is NO NUMBER - "no line yet" is a
  // different thing from "did not play", and only true while the round is
  // ahead of them.
  const unplayed = scoreRoster(ROSTER, [], CLUBS.map((c) => ({ ...c, gamesPlayed: 0 })));
  assert.ok(unplayed.slots.every((s) => s.points === null));
  assert.equal(unplayed.total, 0);
});

test('AN ARM SCORES AS AN ARM across the round', () => {
  const rows = [
    g(300, 10, { outs_recorded: 21, strikeouts_pitched: 11, earned_runs: 1, wins: 1, hits_allowed: 4, walks_allowed: 1 }),
    g(301, 10, { outs_recorded: 18, strikeouts_pitched: 7, earned_runs: 2, hits_allowed: 5, walks_allowed: 2 }),
  ];
  const c = scoreRoster(ROSTER, rows, CLUBS);
  const arm = c.slots.find((s) => s.slot === 'arm1');
  // G1: 15.75 + 22 + 4 - 2 - 2.4 - 0.6 = 36.75
  // G2: 13.5 + 14 - 4 - 3 - 1.2 = 19.3
  assert.equal(arm.points, 56.1);
  assert.equal(arm.games, 2);
  assert.match(arm.line, /13\.0 IP · 18 K · 3 ER · W/);
});

test('A POSTPONED GAME IS SIMPLY NOT PLAYED YET', () => {
  // There is no special case: the round's stat rows are whatever exists, and
  // a game not yet played has none. The round does not settle until its last
  // SERIES is decided, which a postponed game cannot be part of.
  const rows = [g(400, 1, { at_bats: 4, hits: 2, doubles: 1, rbi: 2 })];
  const partial = scoreRoster(ROSTER, rows, CLUBS.map((c) => ({ ...c, gamesPlayed: 1 })));
  assert.equal(partial.slots.find((s) => s.slot === 'bat1').games, 1);
  assert.equal(partial.slots.find((s) => s.slot === 'bat1').points, 12);
  // When the makeup is played the same roster picks it up, no carry by hand.
  const later = scoreRoster(ROSTER, [...rows, g(401, 1, { at_bats: 4, hits: 3, home_runs: 1, rbi: 3 })], CLUBS);
  assert.equal(later.slots.find((s) => s.slot === 'bat1').points, 12 + (2 * 3 + 10 + 6));
});

test('ALIVE IS DERIVED FROM THE SERIES, never stored', () => {
  const series = [
    { key: 'wild_card:CHW-TB', winner: 1, teams: [{ id: 1, abbreviation: 'TB' }, { id: 2, abbreviation: 'CHW' }],
      games: [{ status: 'final' }, { status: 'final' }] },
    { key: 'wild_card:BOS-NYY', winner: null, teams: [{ id: 3, abbreviation: 'NYY' }, { id: 4, abbreviation: 'BOS' }],
      games: [{ status: 'final' }, { status: 'live' }] },
  ];
  const clubs = clubStateFrom(series, []);
  const by = new Map(clubs.map((c) => [c.abbr, c]));
  assert.equal(by.get('TB').alive, true);
  assert.equal(by.get('CHW').alive, false, 'lost the series');
  // AN UNDECIDED SERIES LEAVES BOTH ALIVE - that is what "2 going to game 3"
  // means on the mock's sub-line.
  assert.equal(by.get('NYY').alive, true);
  assert.equal(by.get('BOS').alive, true);
  assert.equal(by.get('TB').gamesPlayed, 2);
  assert.equal(by.get('NYY').gamesPlayed, 1, 'only the final one counts as played');
  // A club on the board with no series row keeps its entry rather than
  // vanishing from a roster that named it.
  const withBoard = clubStateFrom([], [{ teamId: 9, abbr: 'MIL' }]);
  assert.deepEqual(withBoard, [{ teamId: 9, abbr: 'MIL', gamesPlayed: 0, alive: true }]);
});

test('THE OCTOBER TOTAL is the sum of settled rounds, and a DNF is 0', () => {
  const rounds = [
    { settled: true, state: 'set', points: 94.5 },
    { settled: true, state: DNF, points: 41.0 },   // scored, never counted
    { settled: true, state: 'set', points: 63.5 },
    { settled: false, state: 'open', points: 12.0 },
  ];
  assert.deepEqual(runTotal(rounds), { total: 158, rounds: 3, dnf: 1, of: 9 });
  assert.equal(runTotal([]).total, 0);
  assert.equal(SLOTS.length, 9);
});

// 23 SEP, 06:00Z: settleDueRun read its rounds without meta, every preview
// round looked like a real round with no series, and "no undecided series" was
// true of an empty list. All four preview rounds settled, three of them days
// before a pitch was thrown.
test('NOTHING DECIDED IS NOT EVERYTHING DECIDED - the gate refuses an empty reading', () => {
  assert.equal(settleGate({ meta: undefined, series: [] }).ok, false, 'no meta');
  assert.equal(settleGate({ meta: {}, series: [] }).ok, false, 'no round');
  assert.equal(settleGate({ meta: { round: 'division' }, series: [] }).ok, false, 'no series');
  assert.equal(settleGate({ meta: { round: 'division' }, series: [{ key: 'a', winner: null }] }).ok, false);
  assert.equal(settleGate({ meta: { round: 'division' }, series: [{ key: 'a', winner: 7 }] }).ok, true);
});

test('A PREVIEW SETTLES ONLY WHEN EVERY GAME ON ITS BOARD IS FINAL', () => {
  const meta = { preview: true, round: 'wild_card' };
  assert.equal(settleGate({ meta, previewComplete: null }).ok, false);
  assert.equal(settleGate({ meta, previewComplete: { complete: false, remaining: 12 } }).ok, false);
  // A preview never falls through to the series branch, even with series handed in.
  assert.equal(settleGate({ meta, series: [{ key: 'a', winner: 1 }], previewComplete: { complete: false } }).ok, false);
  assert.equal(settleGate({ meta, previewComplete: { complete: true, remaining: 0 } }).ok, true);
});

test('settleDueRun READS META - the column whose absence settled the preview', () => {
  const src = readFileSync(new URL('./settle.js', import.meta.url), 'utf8');
  const due = src.split('export async function settleDueRun')[1].split('\n}\n')[0];
  assert.match(due, /SELECT[^`]*\bmeta\b[^`]*FROM contests/);
});

// THE LOCK IS THE CLUB'S, AND A POINT IS NEVER BACKFILLED (ruling of 24 Sep).
test('A LATE-ADDED BAT SCORES GAME 2, NOT GAME 1', () => {
  // TB played game 1 on the 29th; the bat went on the nine that night, before
  // game 2. Game 1's 12 points happened without him on anybody's roster.
  const rows = [
    { ...g(100, 1, { at_bats: 4, hits: 2, doubles: 1, rbi: 2 }), kickoff_at: '2026-09-29T14:05:00Z' },   // 12
    { ...g(101, 1, { at_bats: 3, hits: 1, home_runs: 1, runs: 1 }), kickoff_at: '2026-09-30T14:05:00Z' }, // 12
  ];
  const late = { bat1: { ...pick(1, 1), at: '2026-09-29T20:00:00Z' } };
  const bat1 = scoreRoster(late, rows, CLUBS).slots.find((s) => s.slot === 'bat1');
  assert.equal(bat1.games, 1, 'game 2 only');
  assert.equal(bat1.points, 12);
  assert.equal(bat1.line, '1-3 · HR · 1 R', "the sub-line is the games he was on the nine for");
  // Made before game 1, he scores both - the stamp only ever takes away what
  // happened before the pick.
  const early = { bat1: { ...pick(1, 1), at: '2026-09-29T10:00:00Z' } };
  assert.equal(scoreRoster(early, rows, CLUBS).slots.find((s) => s.slot === 'bat1').points, 24);
  // A pick with no stamp predates the rule and scores every game, as before.
  assert.equal(scoreRoster({ bat1: pick(1, 1) }, rows, CLUBS).slots.find((s) => s.slot === 'bat1').points, 24);
});

test('SIX EMPTY AT ROUND END ARE DNF - AND THE THREE FILLED STILL SCORE', () => {
  const three = { arm1: pick(10, 1), bat1: pick(1, 1), bat3: pick(3, 3) };
  const rows = [
    g(100, 1, { at_bats: 4, hits: 2, doubles: 1, rbi: 2 }),                  // 12
    g(100, 3, { at_bats: 4, hits: 1, home_runs: 1, rbi: 1, runs: 1 }),       // 13
    g(100, 10, { outs_recorded: 18, strikeouts_pitched: 6, earned_runs: 2 }),
  ];
  const card = scoreRoster(three, rows, CLUBS);
  const v = rosterState(three, { final: true });
  assert.equal(v.state, 'short', 'a partial nine is not a DNF round');
  assert.equal(v.dnfSlots, 6);
  assert.ok(card.total > 0, 'it scores what it scored');
  assert.equal(card.filled, 3);
  assert.equal(card.slots.filter((s) => s.state === 'empty').length, 6);
  // The settle's own sum: a DNF round would be 0, a short one keeps its total.
  const points = v.state === DNF ? 0 : card.total;
  assert.equal(points, card.total);
});

test('THE SETTLE DECIDES DNF WITH final: true, and boxForRound carries each kickoff', () => {
  const src = readFileSync(new URL('./settle.js', import.meta.url), 'utf8');
  assert.match(src, /rosterState\(e\.lineup \?\? \{\}, \{ final: true(, sport)? \}\)/);
  // The reader moved to lib/run/lines.js (per sport); baseball's SELECT is unchanged there.
  const lines = readFileSync(new URL('./lines.js', import.meta.url), 'utf8');
  assert.match(lines, /FROM mlb_player_game_stats s JOIN matches m ON m\.id = s\.match_id/);
});
