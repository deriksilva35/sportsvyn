// lib/football/nflBracket.test.mjs - the NFL playoff bracket's pure rules (run-nfl-1).
//   - the round is the game's WEEK (1/2/3, the last week >= 4 the Super Bowl); a Pro Bowl is skipped
//   - the field is 7 + 7 seeds; the Wild Card is 2v7 / 3v6 / 4v5, never a 1 seed
//   - the import's whole decision (planNflPostseason): stages, byes held, never an overwrite
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NFL_STAGES, NFL_GAMES_IN_STAGE, NFL_STAGE_LABEL, stageFromWeek, superBowlWeek, placeNflGames,
  validateNflField, seedProblems, planNflPostseason,
} from './nflBracket.js';
import { runSport } from '../run/sports.js';

// 14 clubs: AFC teams 101-107 are seeds 1-7, NFC teams 201-207 are seeds 1-7.
const CONF = new Map([
  ...[1, 2, 3, 4, 5, 6, 7].map((s) => [String(100 + s), 'AFC']),
  ...[1, 2, 3, 4, 5, 6, 7].map((s) => [String(200 + s), 'NFC']),
]);
const SEEDS = new Map([...CONF.keys()].map((t) => [t, Number(t) % 100]));
const SEED_ROWS = [...SEEDS].map(([teamId, seed]) => ({ teamId, seed }));

// the six Wild Card games, the better seed hosting
const wcGames = () => ['1', '2'].flatMap((c) => [[2, 7], [3, 6], [4, 5]].map(([h, a], i) => ({
  id: `wc${c}${i}`, week: 1, stage: null, home: `${c}0${h}`, away: `${c}0${a}`,
})));

test('THE ROUNDS: four, 6/4/2/1 games, the labels the strip and the pages print', () => {
  assert.deepEqual(NFL_STAGES, ['wild_card', 'divisional', 'conference', 'super_bowl']);
  assert.deepEqual(NFL_GAMES_IN_STAGE, { wild_card: 6, divisional: 4, conference: 2, super_bowl: 1 });
  assert.equal(NFL_STAGE_LABEL.super_bowl, 'Super Bowl LXI');
  const spec = runSport('nfl');
  assert.deepEqual(spec.rounds, [...NFL_STAGES], 'the registry reads the bracket\'s own list');
  assert.deepEqual(spec.roundShort, { wild_card: 'WC', divisional: 'DIV', conference: 'CONF', super_bowl: 'SB LXI' });
  assert.deepEqual(spec.roundLabel, { wild_card: 'Wild Card', divisional: 'Divisional', conference: 'Conference Championship', super_bowl: 'Super Bowl LXI' });
  assert.deepEqual(spec.gamesInRound, NFL_GAMES_IN_STAGE);
});

test('STAGE BY WEEK: 1/2/3 are the rounds, the last week >= 4 is the Super Bowl (week 5 now, week 4 in 2005)', () => {
  assert.equal(superBowlWeek([1, 1, 2, 3, 5]), 5);
  assert.equal(superBowlWeek([1, 2, 3, 4]), 4, '2005: the Super Bowl was week 4');
  assert.equal(superBowlWeek([1, 2, 3]), null, 'the Super Bowl is not on the schedule yet');
  const sb = { sbWeek: 5 };
  assert.deepEqual([1, 2, 3, 5].map((w) => stageFromWeek(w, sb)), ['wild_card', 'divisional', 'conference', 'super_bowl']);
  assert.equal(stageFromWeek(4, sb), null, 'a Pro Bowl week is not the bracket');
  assert.equal(stageFromWeek(null, sb), null);
  assert.equal(stageFromWeek(5, { sbWeek: null }), null, 'no Super Bowl week known, nothing guessed');
});

test('PLACE: a full season, a Pro Bowl skipped, a game with no week refused, conference rules checked', () => {
  const games = [
    ...wcGames(),
    { id: 'd1', week: 2, home: '101', away: '105' }, { id: 'd2', week: 2, home: '202', away: '203' },
    { id: 'c1', week: 3, home: '101', away: '102' },
    { id: 'sb', week: 5, home: '101', away: '201' },
    { id: 'pro', week: 4, home: '104', away: '204' },
    { id: 'nowk', week: null, home: '103', away: '104' },
  ];
  const { stages, skipped, unplaced } = placeNflGames(games, { confOf: CONF });
  assert.equal(stages.get('wc10'), 'wild_card');
  assert.equal(stages.get('d1'), 'divisional');
  assert.equal(stages.get('c1'), 'conference');
  assert.equal(stages.get('sb'), 'super_bowl');
  assert.deepEqual(skipped.map((s) => s.id), ['pro']);
  assert.deepEqual(unplaced.map((s) => s.id), ['nowk']);
  // a divisional game across conferences, or a Super Bowl inside one, is refused, never staged
  const bad = placeNflGames([
    { id: 'x1', week: 2, home: '101', away: '201' }, { id: 'x2', week: 5, home: '101', away: '102' },
  ], { confOf: CONF });
  assert.equal(bad.stages.size, 0);
  assert.deepEqual(bad.unplaced.map((u) => u.id), ['x1', 'x2']);
});

test('THE FIELD: seven a conference, seeds 1-7 once each', () => {
  assert.deepEqual(validateNflField(SEEDS, CONF), []);
  const missing = new Map(SEEDS); missing.delete('107');
  assert.deepEqual(validateNflField(missing, CONF), ['AFC seed 7 missing']);
  const dup = new Map(SEEDS); dup.set('106', 5);
  assert.match(validateNflField(dup, CONF).join(';'), /AFC seed 5: teams 105 and 106/);
  assert.match(validateNflField(new Map([['999', 1]]), CONF).join(';'), /no conference/);
  assert.match(validateNflField(new Map([['101', 9]]), CONF).join(';'), /outside 1-7/);
});

test('BYE SEEDS: the 1 seed in each conference is not in the Wild Card, and the registry says so', () => {
  assert.deepEqual(runSport('nfl').byeSeeds, { wild_card: [1] });
  assert.equal(runSport('nfl').seedMax, 7);
  const staged = wcGames().map((g) => ({ ...g, stage: 'wild_card' }));
  assert.deepEqual(seedProblems(staged, SEEDS), [], 'the real pairings agree');
  // a 1 seed on the Wild Card
  const ones = [{ id: 'g', stage: 'wild_card', home: '101', away: '107' }];
  assert.match(seedProblems(ones, SEEDS)[0], /a bye seed is in the Wild Card/);
  // seeds that cannot meet
  const wrong = [{ id: 'g', stage: 'wild_card', home: '102', away: '106' }];
  assert.match(seedProblems(wrong, SEEDS)[0], /seeds 2 v 6 are not a Wild Card pairing/);
  // the away club hosting
  const flipped = [{ id: 'g', stage: 'wild_card', home: '107', away: '102' }];
  assert.match(seedProblems(flipped, SEEDS)[0], /not a Wild Card pairing/);
});

test('THE IMPORT PLAN: stages the Wild Card by week, holds the OPENING when the field is bad, never overwrites', () => {
  const ok = planNflPostseason({ games: wcGames(), seedRows: SEED_ROWS, confOf: CONF });
  assert.equal(ok.toWrite.length, 6);
  assert.deepEqual(ok.counts, { wild_card: 6 });
  assert.equal(ok.held, null);
  assert.equal(ok.seeds.size, 14);

  // no seeds at all (standings not in): STAGED, opening HELD
  const none = planNflPostseason({ games: wcGames(), seedRows: [], confOf: CONF });
  assert.equal(none.toWrite.length, 6, 'staging needs no seeds');
  assert.match(none.held, /seeds not usable for the Wild Card/);
  // ... unless the round is already open (its board froze long ago)
  assert.equal(planNflPostseason({ games: wcGames(), seedRows: [], confOf: CONF, roundOpen: { wild_card: true } }).held, null);
  // a hand-entered field REPLACES the stored one
  const hand = new Map([...SEEDS]);
  const withHand = planNflPostseason({ games: wcGames(), seedRows: [], confOf: CONF, hand });
  assert.equal(withHand.held, null);
  // seeds that contradict the games hold it too
  const swapped = SEED_ROWS.map((r) => (r.teamId === '102' ? { ...r, seed: 3 } : r.teamId === '103' ? { ...r, seed: 2 } : r));
  const contra = planNflPostseason({ games: wcGames(), seedRows: swapped, confOf: CONF });
  assert.ok(contra.problems.length >= 1);
  assert.match(contra.held, /seeds not usable/);
  // an incomplete Wild Card (4 of 6 listed) holds nothing: the round is not whole anyway
  assert.equal(planNflPostseason({ games: wcGames().slice(0, 4), seedRows: [], confOf: CONF }).held, null);

  // a stored stage that disagrees is a conflict, never an overwrite
  const stored = wcGames().map((g, i) => (i === 0 ? { ...g, stage: 'divisional' } : g));
  const conflict = planNflPostseason({ games: stored, seedRows: SEED_ROWS, confOf: CONF });
  assert.equal(conflict.toWrite.length, 5);
  assert.match(conflict.unplaced[0].why, /stored stage divisional, the week says wild_card/);
  // an already-staged game is not rewritten
  const done = planNflPostseason({ games: wcGames().map((g) => ({ ...g, stage: 'wild_card' })), seedRows: SEED_ROWS, confOf: CONF });
  assert.equal(done.toWrite.length, 0);
});
