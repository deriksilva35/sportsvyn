// lib/bracketGame/engine.test.mjs - the pure engine: shapes, flow-forward, scoring, max-left,
// the tiebreak, results by seeds, the house pickers, the flag. No database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cfpShape, ncaaShape, perfectScore, entrants, titleSlot } from './shape.js';
import { options, setPick, prune, progress, champion, complete, cleanTiebreak } from './picks.js';
import { score, eliminated, rankEntries, actualTitle } from './score.js';
import { resultsFromMatches } from './results.js';
import { bracketCfpOn, bracketCfpLobbyOn, bracketAccess } from './flag.js';
import { chalkBracket, fadeBracket, gutBracket, seededRng, pickBracket } from '../house/pickBracket.js';
import { playsGame, methodLine } from '../house/personas.js';

// team ids are 100 + seed so a seed is readable in a pick
const fieldOf = (n) => new Map(Array.from({ length: n }, (_, i) => [i + 1, 100 + i + 1]));
const T = (seed) => 100 + seed;

// the engine tests run on EVERY shape: nothing may know "CFP"
const SHAPES = [
  ['cfp12', cfpShape(), fieldOf(12)],
  ['ncaa64', ncaaShape(64), fieldOf(64)],
];

test('the CFP shape: 11 games, 10/20/40/80, 280 max, ids stable, built from the football bracket', () => {
  const s = cfpShape();
  assert.deepEqual(s.slots.map((x) => x.id), [
    'R1-5v12', 'R1-6v11', 'R1-7v10', 'R1-8v9', 'QF-1', 'QF-2', 'QF-3', 'QF-4', 'SF-14', 'SF-23', 'F']);
  assert.deepEqual(s.rounds.map((r) => r.points), [10, 20, 40, 80]);
  assert.equal(perfectScore(s), 4 * 10 + 4 * 20 + 2 * 40 + 80);
  assert.equal(perfectScore(s), 280);
  const by = Object.fromEntries(s.slots.map((x) => [x.id, x]));
  assert.deepEqual(by['QF-1'], { id: 'QF-1', round: 1, a: { seed: 1 }, b: { from: 'R1-8v9' } });
  assert.deepEqual(by['QF-4'].b, { from: 'R1-5v12' });
  assert.deepEqual(by['QF-3'].b, { from: 'R1-6v11' });
  assert.deepEqual(by['QF-2'].b, { from: 'R1-7v10' });
  assert.deepEqual([by['SF-14'].a, by['SF-14'].b], [{ from: 'QF-1' }, { from: 'QF-4' }]);
  assert.deepEqual([by['SF-23'].a, by['SF-23'].b], [{ from: 'QF-2' }, { from: 'QF-3' }]);
  assert.equal(titleSlot(s).id, 'F');
});

test('the NCAA 64 shape: 6 rounds, 63 slots, 10/20/40/80/160/320, the standard bracket', () => {
  const s = ncaaShape(64);
  assert.equal(s.rounds.length, 6);
  assert.equal(s.slots.length, 63);
  assert.deepEqual(s.rounds.map((r) => r.points), [10, 20, 40, 80, 160, 320]);
  assert.equal(perfectScore(s), 32 * 10 + 16 * 20 + 8 * 40 + 4 * 80 + 2 * 160 + 320);
  assert.deepEqual([s.slots[0].a, s.slots[0].b], [{ seed: 1 }, { seed: 64 }]);
  assert.deepEqual([s.slots[1].a, s.slots[1].b], [{ seed: 32 }, { seed: 33 }]);
  // 1 and 2 can only meet in the final
  const ent = entrants(s);
  const f = ent.get(titleSlot(s).id);
  assert.ok(f.a.has(1) && f.b.has(2));
  assert.equal(new Set([...f.a, ...f.b]).size, 64);
});

for (const [name, shape, field] of SHAPES) {
  test(`${name}: flow-forward clears exactly the dependent picks`, () => {
    // pick the better seed everywhere (the chalk bracket)
    const full = chalkBracket(shape, field).picks;
    assert.equal(progress(shape, full).made, shape.slots.length);
    assert.equal(champion(shape, full), T(1));
    // a slot whose winner was carried into a later slot (the champion's first win)
    const first = shape.slots.find((s) => shape.slots.some((t) => t.id !== s.id && full[t.id] === full[s.id] && shape.slots.indexOf(t) > shape.slots.indexOf(s)));
    const [a, b] = options(shape, field, full, first.id);
    const flip = a === full[first.id] ? b : a;      // the other team
    const r = setPick(shape, field, full, first.id, flip);
    assert.equal(r.ok, true);
    assert.equal(r.picks[first.id], flip);
    // every later pick that named the beaten-in-the-pick team is gone, and nothing else changed
    const gone = new Set(r.cleared);
    assert.ok(gone.size > 0, 'the old pick had been carried forward, so something clears');
    for (const s of shape.slots) {
      if (s.id === first.id) continue;
      if (gone.has(s.id)) assert.equal(r.picks[s.id], undefined);
      else assert.equal(r.picks[s.id], full[s.id], `${s.id} untouched`);
    }
    // the cleared picks are exactly the ones naming the team that no longer reaches them
    for (const id of gone) assert.equal(full[id], full[first.id]);
    // and what is left is internally consistent
    assert.deepEqual(prune(shape, field, r.picks).cleared, []);
  });

  test(`${name}: a pick outside a slot's two options is refused and stores nothing`, () => {
    const s = shape.slots[0];
    const bad = setPick(shape, field, {}, s.id, 999999);
    assert.equal(bad.ok, false);
    assert.deepEqual(bad.picks, {});
    // a later slot has no options until its feeders are picked
    const late = shape.slots[shape.slots.length - 1];
    assert.deepEqual(options(shape, field, {}, late.id), [null, null]);
    assert.equal(setPick(shape, field, {}, late.id, T(1)).ok, false);
  });

  test(`${name}: a perfect bracket scores the max and a wrong one is dead`, () => {
    const picks = chalkBracket(shape, field).picks;
    // results: the better seed always wins
    const results = {};
    for (const s of shape.slots) {
      const [x, y] = options(shape, field, picks, s.id);
      results[s.id] = { winner: Math.min(x, y), loser: Math.max(x, y), final: true, champPts: 30, oppPts: 20 };
    }
    const sc = score(shape, picks, results);
    assert.equal(sc.points, perfectScore(shape));
    assert.equal(sc.maxLeft, perfectScore(shape));
    assert.ok(Object.values(sc.perSlot).every((v) => v === 'right'));
    // the fade bracket is wrong in every first game
    const fade = fadeBracket(shape, field).picks;
    assert.equal(score(shape, fade, results).points, 0);
  });
}

test('scoring + max-left with eliminations (CFP)', () => {
  const shape = cfpShape(); const field = fieldOf(12);
  // a bracket: 5, 6, 7, 8 win round 1 (upsets); 1,2,3,4 win quarters over them; 1 and 2 win semis; 1 the title
  const picks = {
    'R1-5v12': T(5), 'R1-6v11': T(6), 'R1-7v10': T(7), 'R1-8v9': T(8),
    'QF-1': T(1), 'QF-2': T(2), 'QF-3': T(3), 'QF-4': T(4),
    'SF-14': T(1), 'SF-23': T(2), F: T(1),
  };
  assert.equal(complete(shape, picks, { champ: 31, opp: 24 }), true);
  // round 1 is final: 5 won, 11 upset 6, 7 won, 9 upset 8
  const results = {
    'R1-5v12': { winner: T(5), loser: T(12), final: true },
    'R1-6v11': { winner: T(11), loser: T(6), final: true },
    'R1-7v10': { winner: T(7), loser: T(10), final: true },
    'R1-8v9': { winner: T(9), loser: T(8), final: true },
  };
  const sc = score(shape, picks, results);
  assert.equal(sc.points, 20);                          // 5 and 7
  assert.equal(sc.perSlot['R1-6v11'], 'wrong');
  assert.equal(sc.perSlot['R1-8v9'], 'wrong');
  // QF-1 picked 1 (alive) -> open; the bracket still has all of it except the two lost round-1 slots
  assert.equal(sc.perSlot['QF-1'], 'open');
  assert.equal(sc.maxLeft, 280 - 20);                   // lost 2 x 10
  assert.deepEqual([...eliminated(results)].sort(), [String(T(6)), String(T(8)), String(T(10)), String(T(12))].sort());
  // a quarter-final goes final: seed 1 LOSES to 9 -> the picks that carried 1 forward are dead
  const r2 = { ...results, 'QF-1': { winner: T(9), loser: T(1), final: true } };
  const sc2 = score(shape, picks, r2);
  assert.equal(sc2.perSlot['QF-1'], 'wrong');
  assert.equal(sc2.perSlot['SF-14'], 'dead');           // 1 is out
  assert.equal(sc2.perSlot.F, 'dead');
  assert.equal(sc2.maxLeft, 280 - 20 - 20 - 40 - 80);   // 2 lost R1, QF-1, SF-14, F
  assert.equal(sc2.perSlot['SF-23'], 'open');
  // a pick that was never made is dead
  assert.equal(score(shape, {}, results).maxLeft, 0);
});

test('the tiebreak: validation', () => {
  assert.deepEqual(cleanTiebreak({ champ: '31', opp: 24 }), { champ: 31, opp: 24 });
  for (const bad of [null, {}, { champ: 24, opp: 24 }, { champ: 20, opp: 24 }, { champ: 151, opp: 3 }, { champ: -1, opp: -5 }, { champ: 3.5, opp: 1 }, { champ: 31 }]) {
    assert.equal(cleanTiebreak(bad), null, JSON.stringify(bad));
  }
  assert.equal(complete(cfpShape(), {}, { champ: 31, opp: 24 }), false, 'no picks = not complete');
});

test('tiebreak order: total first, then margin, applied only once the title game is final', () => {
  const shape = cfpShape();
  const E = (id, tb, points = 100, maxLeft = 100) => ({ id, name: id, points, maxLeft, tiebreak: tb });
  const entries = [
    E('far', { champ: 40, opp: 10 }),             // total 50, margin 30
    E('totalNear', { champ: 30, opp: 24 }),       // total 54 (actual 55: miss 1), margin 6 (actual margin 7: miss 1)
    E('totalNearMarginFar', { champ: 40, opp: 15 }), // total 55 (miss 0), margin 25 (miss 18)
    E('totalNearMarginNear', { champ: 31, opp: 24 }), // total 55 (miss 0), margin 7 (miss 0)
    E('lower', { champ: 31, opp: 24 }, 90),
  ];
  const results = { F: { winner: 1, loser: 2, final: true, champPts: 31, oppPts: 24 } };
  assert.deepEqual(actualTitle(shape, results), { total: 55, margin: 7 });
  const after = rankEntries(entries, results, { titleFinal: true, shape });
  assert.deepEqual(after.map((r) => [r.id, r.rank]), [
    ['totalNearMarginNear', 1], ['totalNearMarginFar', 2], ['totalNear', 3], ['far', 4], ['lower', 5]]);
  // identical guesses stay tied
  const tied = rankEntries([E('a', { champ: 31, opp: 24 }), E('b', { champ: 31, opp: 24 })], results, { titleFinal: true, shape });
  assert.deepEqual(tied.map((r) => r.rank), [1, 1]);
  // BEFORE the title is final the tiebreak is ignored: equal points share a rank, listed by maxLeft then name
  const before = rankEntries([E('z', { champ: 31, opp: 24 }, 50, 200), E('a', { champ: 99, opp: 1 }, 50, 100), E('m', null, 60, 60)], {}, { titleFinal: false, shape });
  assert.deepEqual(before.map((r) => [r.id, r.rank]), [['m', 1], ['z', 2], ['a', 2]]);
  // titleFinal asked for but no title score on the result: still no tiebreak
  const noScore = rankEntries([E('x', { champ: 31, opp: 24 }), E('y', { champ: 99, opp: 1 })], { F: { winner: 1, loser: 2, final: true } }, { titleFinal: true, shape });
  assert.deepEqual(noScore.map((r) => r.rank), [1, 1]);
});

test('results: a game finds its slot by its two teams\' seeds', () => {
  const shape = cfpShape(); const field = fieldOf(12);
  const m = (h, a, hs, as, status = 'final') => ({ home_team_id: T(h), away_team_id: T(a), home_score: hs, away_score: as, status });
  const r = resultsFromMatches(shape, field, [
    m(12, 5, 17, 24),            // 5 v 12, away won
    m(9, 1, 20, 41),             // QF-1 (1 hosts the 8/9 winner)
    m(4, 5, 30, 10),             // QF-4
    m(1, 4, 14, 10),             // SF-14
    m(3, 2, 21, 28),             // 2 v 3 are in different quarters of one half: SF-23
    m(1, 2, 31, 24),             // F
    m(7, 10, 10, 10),            // level: skipped
    m(6, 11, 3, 0, 'live'),      // not final: skipped
    { home_team_id: 9999, away_team_id: T(1), home_score: 1, away_score: 0, status: 'final' }, // not in the field: skipped
  ]);
  assert.deepEqual(Object.keys(r).sort(), ['F', 'QF-1', 'QF-4', 'R1-5v12', 'SF-14', 'SF-23'].sort());
  assert.deepEqual(r['R1-5v12'], { winner: T(5), loser: T(12), final: true, champPts: 24, oppPts: 17 });
  assert.equal(r['QF-1'].winner, T(1));
  assert.equal(r.F.winner, T(1));
  assert.equal(r['SF-23'].winner, T(2));
});

test('results on the NCAA 64 shape use the same rule', () => {
  const shape = ncaaShape(64); const field = fieldOf(64);
  const r = resultsFromMatches(shape, field, [
    { home_team_id: T(1), away_team_id: T(64), home_score: 80, away_score: 50, status: 'final' },
    { home_team_id: T(32), away_team_id: T(33), home_score: 60, away_score: 61, status: 'final' },
  ]);
  assert.equal(r['R1-1v64'].winner, T(1));
  assert.equal(r['R1-32v33'].winner, T(33));
});

test('the house: Chalk = better seed every game, Fade = worse, Gut = deterministic, Homer skips', () => {
  const shape = cfpShape(); const field = fieldOf(12);
  const chalk = chalkBracket(shape, field);
  assert.equal(chalk.picks['R1-5v12'], T(5));
  assert.equal(chalk.picks.F, T(1));
  assert.equal(chalk.tiebreak.champ > chalk.tiebreak.opp, true);
  const fade = fadeBracket(shape, field);
  assert.equal(fade.picks['R1-5v12'], T(12));
  assert.equal(progress(shape, fade.picks).made, 11);
  assert.deepEqual(prune(shape, field, fade.picks).cleared, []);
  const a = pickBracket('gut', shape, field, 77); const b = pickBracket('gut', shape, field, 77); const c = pickBracket('gut', shape, field, 78);
  assert.deepEqual(a, b, 'same contest, same bracket');
  assert.notDeepEqual(a.picks, c.picks, 'another contest, another bracket');
  assert.equal(complete(shape, a.picks, a.tiebreak), true);
  assert.equal(pickBracket('homer', shape, field, 1), null);
  assert.equal(seededRng('x')(), seededRng('x')());
  assert.deepEqual(['chalk', 'fade', 'gut', 'homer'].map((k) => playsGame(k, 'bracket')), [true, true, true, false]);
  assert.ok(methodLine('chalk', 'bracket') && methodLine('fade', 'bracket') && methodLine('gut', 'bracket'));
  assert.equal(methodLine('homer', 'bracket'), null);
});

test('the flags: only the exact word on, fail closed; admin previews while off', () => {
  for (const v of [undefined, '', 'off', 'true', '1', 'yes', 'onn']) {
    assert.equal(bracketCfpOn({ BRACKET_CFP: v }), false, String(v));
    assert.equal(bracketCfpLobbyOn({ BRACKET_CFP_LOBBY: v }), false, String(v));
  }
  assert.equal(bracketCfpOn({ BRACKET_CFP: ' ON ' }), true);
  assert.equal(bracketCfpLobbyOn({ BRACKET_CFP_LOBBY: 'on' }), true);
  assert.equal(bracketCfpOn({ BRACKET_CFP_LOBBY: 'on' }), false, 'the lobby flag does not open the pages');
  assert.deepEqual(bracketAccess({ env: { BRACKET_CFP: 'on' }, userId: null }), { view: true, enter: false, mode: 'public' });
  assert.equal(bracketAccess({ env: { BRACKET_CFP: 'on' }, userId: 5 }).enter, true);
  assert.deepEqual(bracketAccess({ env: {}, userId: 987654321 }), { view: false, enter: false, mode: 'closed' });
  assert.deepEqual(bracketAccess({ env: {}, userId: null }), { view: false, enter: false, mode: 'closed' });
});

test('leagues: one alias rule - a (run, cfb) league also plays (bracket, cfb), nothing else follows', async () => {
  const { playsGame: plays, boardLeagues } = await import('../leagues/scope.js');
  const { LEAGUE_GAME_TYPES } = await import('../leagues/gameTypes.js');
  assert.deepEqual(LEAGUE_GAME_TYPES.find((g) => g.key === 'bracket'), { key: 'bracket', label: 'The Bracket', sports: ['cfb'] });
  const runCfb = { id: 1, name: 'r', scope: 'league', gameRows: [{ game_type: 'run', sport: 'cfb' }] };
  const runMlb = { id: 2, name: 'm', scope: 'league', gameRows: [{ game_type: 'run', sport: 'mlb' }] };
  const bracketOnly = { id: 3, name: 'b', scope: 'league', gameRows: [{ game_type: 'bracket', sport: 'cfb' }] };
  const crew = { id: 4, name: 'c', scope: 'crew', gameRows: [{ game_type: 'daily', sport: null }] };
  assert.equal(plays(runCfb, 'bracket', 'cfb'), true);
  assert.equal(plays(runCfb, 'run', 'cfb'), true);
  assert.equal(plays(runMlb, 'bracket', 'cfb'), false);
  assert.equal(plays(runCfb, 'bracket', 'nfl'), false);
  assert.equal(plays(bracketOnly, 'run', 'cfb'), false, 'the alias runs one way');
  assert.deepEqual(boardLeagues([runCfb, runMlb, bracketOnly, crew], 'bracket', 'cfb').map((l) => l.id), [1, 3, 4]);
  assert.deepEqual(boardLeagues([runCfb, runMlb, bracketOnly, crew], 'run', 'cfb').map((l) => l.id), [1, 4]);
});

test('a MISSING tiebreak loses every tie; several with none stay tied; points still come first', () => {
  const shape = cfpShape();
  const E = (id, tb, points) => ({ id, name: id, points, maxLeft: 100, tiebreak: tb });
  const results = { F: { winner: 1, loser: 2, final: true, champPts: 31, oppPts: 24 } };
  const rows = rankEntries([
    E('noneA', null, 100), E('far', { champ: 70, opp: 3 }, 100), E('noneB', null, 100), E('best', { champ: 31, opp: 24 }, 100), E('ahead', null, 110),
  ], results, { titleFinal: true, shape });
  assert.deepEqual(rows.map((r) => [r.id, r.rank]), [['ahead', 1], ['best', 2], ['far', 3], ['noneA', 4], ['noneB', 4]]);
});
