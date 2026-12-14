// lib/football/bracket.test.mjs - the CFP stager, pure (run-cfp-1 piece D).
// The fixture is the REAL 2025 bracket as CFBD served it on 30 Nov 2026 (notes
// and playoff object, trimmed to what the stager reads), so "stage from notes"
// is tested against the provider's own words, not ours. A team id here IS its
// 2025 seed (one club, one id, whatever round it plays).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  stageFromNotes, stageFromRound, stageBySeeds, quarterOf, placeGames, seedsFromGames,
  firstRoundPairs, validateField, cfbdPlayoff,
} from './bracket.js';

const NOTE = {
  fr: 'College Football Playoff First Round Game',
  qf: (b) => `College Football Playoff Quarterfinal at the ${b}`,
  sf: (b) => `College Football Playoff Semifinal at the ${b}`,
  ch: 'College Football Playoff National Championship Presented by AT&T',
};
const P = (round, slot, homeSeed, awaySeed) => ({ round, bracketSlot: slot, homeSeed, awaySeed });
const g = (id, home, away, notes, playoff) => ({ id, home, away, notes, playoff });
const BRACKET_2025 = [
  g(1, 8, 9, NOTE.fr, P('first_round', 'FR4', 8, 9)),
  g(2, 7, 10, NOTE.fr, P('first_round', 'FR3', 7, 10)),
  g(3, 6, 11, NOTE.fr, P('first_round', 'FR2', 6, 11)),
  g(4, 5, 12, NOTE.fr, P('first_round', 'FR1', 5, 12)),
  g(5, 1, 9, NOTE.qf('Rose Bowl'), P('quarterfinal', 'QF1', 1, 9)),
  g(6, 4, 5, NOTE.qf('Orange Bowl'), P('quarterfinal', 'QF2', 4, 5)),
  g(7, 2, 10, NOTE.qf('Cotton Bowl'), P('quarterfinal', 'QF3', 2, 10)),
  g(8, 3, 6, NOTE.qf('Sugar Bowl'), P('quarterfinal', 'QF4', 3, 6)),
  g(9, 1, 5, NOTE.sf('Peach Bowl'), P('semifinal', 'SF1', 1, 5)),
  g(10, 6, 10, NOTE.sf('Fiesta Bowl'), P('semifinal', 'SF2', 6, 10)),
  g(11, 1, 10, NOTE.ch, P('championship', 'CH', 1, 10)),
];
const FIELD = new Map(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1]));

test('stage from notes: the four CFP rounds, and nothing from the other playoffs', () => {
  assert.equal(stageFromNotes(NOTE.fr), 'first_round');
  assert.equal(stageFromNotes(NOTE.qf('Goodyear Cotton Bowl Classic')), 'quarterfinal');
  assert.equal(stageFromNotes(NOTE.sf('Vrbo Fiesta Bowl')), 'semifinal');
  assert.equal(stageFromNotes(NOTE.ch), 'final');
  assert.equal(stageFromNotes('FCS Championship - Semifinals'), null, 'FCS semifinal is not ours');
  assert.equal(stageFromNotes('Division III Championship - Semifinal'), null);
  assert.equal(stageFromNotes('Division II Championship'), null);
  assert.equal(stageFromNotes('Cricket Celebration Bowl'), null);
  assert.equal(stageFromNotes('College Football Playoff something new'), null, 'an unknown CFP phrase is null, never a guess');
  assert.equal(stageFromNotes(null), null);
});

test("stage from CFBD's playoff.round: championship is our final", () => {
  assert.equal(stageFromRound('first_round'), 'first_round');
  assert.equal(stageFromRound('championship'), 'final');
  assert.equal(stageFromRound('wild_card'), null);
});

test("the whole 2025 bracket places from the provider's own fields; the seeds come off the games", () => {
  const r = placeGames(BRACKET_2025);
  assert.deepEqual(r.unplaced, []);
  assert.deepEqual(r.conflicts, []);
  const by = (s) => [...r.stages].filter(([, v]) => v === s).length;
  assert.deepEqual([by('first_round'), by('quarterfinal'), by('semifinal'), by('final')], [4, 4, 2, 1]);
  assert.ok([...r.how.values()].every((v) => v === 'playoff'));
  assert.deepEqual([...r.seeds.keys()].map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test('notes alone place a game when the playoff object is absent', () => {
  const r = placeGames([g(1, 1, 2, NOTE.sf('Peach Bowl'), null)]);
  assert.equal(r.stages.get('1'), 'semifinal');
  assert.equal(r.how.get('1'), 'notes');
});

test('seed arithmetic: the one round two seeds can meet in', () => {
  for (const [a, b] of [[5, 12], [6, 11], [7, 10], [8, 9]]) assert.equal(stageBySeeds(a, b), 'first_round', `${a}v${b}`);
  for (const [h, o] of [[1, 8], [1, 9], [2, 7], [2, 10], [3, 6], [3, 11], [4, 5], [4, 12]]) assert.equal(stageBySeeds(h, o), 'quarterfinal', `${h}v${o}`);
  assert.equal(stageBySeeds(1, 5), 'semifinal');       // 2025 Peach
  assert.equal(stageBySeeds(6, 10), 'semifinal');      // 2025 Fiesta
  assert.equal(stageBySeeds(1, 10), 'final');          // 2025 final
  assert.equal(stageBySeeds(2, 3), 'semifinal');
  assert.equal(stageBySeeds(4, 7), 'final');
  assert.equal(stageBySeeds(3, 3), null);
  assert.equal(stageBySeeds(0, 5), null);
  assert.equal(stageBySeeds(5, 13), null);
});

test('quarterOf maps the hosts and their first-round clubs', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(quarterOf), [1, 2, 3, 4, 4, 3, 2, 1, 1, 2, 3, 4]);
  assert.equal(quarterOf(0), null);
  assert.equal(quarterOf(13), null);
});

test('BACKTRACKING FALLBACK: no notes, no playoff object - the seeds place the same games the same way', () => {
  const bare = BRACKET_2025.map((x) => g(x.id, x.home, x.away, null, null));
  const r = placeGames(bare, { seedOf: FIELD });
  assert.deepEqual(r.unplaced, []);
  assert.ok([...r.how.values()].every((v) => v === 'seeds'));
  const named = placeGames(BRACKET_2025);
  for (const x of BRACKET_2025) assert.equal(r.stages.get(String(x.id)), named.stages.get(String(x.id)), `game ${x.id}`);
});

test('seeds 5-12 make the round-1 pairs 5v12, 6v11, 7v10, 8v9; a bowl outside the field is not ours', () => {
  const seedOf = new Map(Array.from({ length: 12 }, (_, i) => [100 + i + 1, i + 1]));
  assert.deepEqual(firstRoundPairs(seedOf).map((p) => p.teams), [[105, 112], [106, 111], [107, 110], [108, 109]]);
  const r = placeGames([g(1, 105, 112, null, null), g(2, 900, 901, 'Some Bowl', null)], { seedOf });
  assert.equal(r.stages.get('1'), 'first_round');
  assert.equal(r.stages.has('2'), false);
  assert.deepEqual(r.unplaced, [], 'not the bracket, so not a failure either');
});

test('REFUSES on ambiguity rather than guessing', () => {
  // the two provider fields disagree
  let r = placeGames([g(1, 1, 2, NOTE.sf('Peach'), P('quarterfinal', 'QF1', 1, 2))]);
  assert.equal(r.stages.size, 0);
  assert.match(r.unplaced[0].why, /playoff\.round quarterfinal vs notes semifinal/);
  // a name the seeds contradict (1 v 2 can only be the final)
  r = placeGames([g(1, 1, 2, NOTE.fr, null)], { seedOf: new Map([[1, 1], [2, 2]]) });
  assert.equal(r.stages.size, 0);
  assert.match(r.unplaced[0].why, /first_round by notes, final by seeds 1 v 2/);
  // a seeded club against one outside the field
  r = placeGames([g(1, 1, 900, null, null)], { seedOf: new Map([[1, 1]]) });
  assert.equal(r.stages.size, 0);
  assert.match(r.unplaced[0].why, /one club seeded/);
  // two seeded clubs of one quarter-pair that are not a real pairing: 5 and 8 are both first-round clubs
  r = placeGames([g(1, 5, 8, null, null)], { seedOf: new Map([[5, 5], [8, 8]]) });
  assert.equal(r.stages.get('1'), 'semifinal', 'quarters 4 and 1 share a half - the arithmetic allows it, a real QF winner pair');
  r = placeGames([g(1, 5, 7, null, null)], { seedOf: new Map([[5, 5], [7, 7]]) });
  assert.equal(r.stages.get('1'), 'final');
});

test('seed conflicts are reported, never resolved', () => {
  let r = seedsFromGames([
    g(1, 1, 2, null, P('first_round', 'FR1', 5, 12)),
    g(2, 1, 3, null, P('quarterfinal', 'QF1', 6, 11)),
  ]);
  assert.ok(r.conflicts.some((c) => /team 1: seed 5 and 6/.test(c)), r.conflicts.join('|'));
  r = seedsFromGames([g(1, 1, 2, null, P('first_round', 'FR1', 5, 12)), g(2, 3, 4, null, P('first_round', 'FR2', 5, 11))]);
  assert.ok(r.conflicts.some((c) => /seed 5: teams 1, 3/.test(c)), r.conflicts.join('|'));
  const p = placeGames([g(1, 1, 2, NOTE.fr, P('first_round', 'FR1', 5, 12))], { seedOf: new Map([[1, 6]]) });
  assert.ok(p.conflicts.some((c) => /CFBD says 5, hand-entered 6/.test(c)));
});

test('validateField wants seeds 1-12 exactly once', () => {
  assert.deepEqual(validateField(FIELD), []);
  assert.ok(validateField(new Map([[1, 1], [2, 1]])).length > 0);
  assert.ok(validateField(new Map([[1, 13]])).some((e) => /outside 1-12/.test(e)));
});

test('cfbdPlayoff keeps the five fields and nothing else', () => {
  assert.deepEqual(cfbdPlayoff({ competition: 'cfp', format: 'x', round: 'semifinal', roundName: 'Semifinal', bracketSlot: 'SF1', homeSeed: 1, awaySeed: 5, bowlName: 'Peach' }),
    { round: 'semifinal', bracketSlot: 'SF1', homeSeed: 1, awaySeed: 5, bowlName: 'Peach' });
  assert.equal(cfbdPlayoff(null), null);
});
