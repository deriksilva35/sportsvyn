// lib/run/cfpBracket.test.mjs - The Run · CFP's Bracket tab and bye strip: the PURE half (lib/run/cfpBracket.js)
// and the picker's bye / out tags (lib/run/cfpView.js pickRows). No database: the seeds and the games are
// handed in. The DEV "after Rd 1" fixture is lib/run/cfpBracket.db.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bracketModel, roundStripText, offClubs, roundName } from './cfpBracket.js';
import { pickRows, CFP_REASON, reasonLine } from './cfpView.js';
import { refuseReason } from './rules.js';

const ABBR = ['GA', 'UTAH', 'ND', 'WAKE', 'TEX', 'BYU', 'OSU', 'MIA', 'ALA', 'ORE', 'TENN', 'SMU'];
const SEEDS = ABBR.map((abbr, i) => ({ teamId: 100 + i + 1, seed: i + 1, abbr, name: abbr, colors: null }));
const T = (seed) => 100 + seed;
const game = (h, a, hs, as, extra = {}) => ({ home_team_id: T(h), away_team_id: T(a), home_score: hs, away_score: as, status: 'final', kickoff_at: '2026-12-19T20:30:00Z', tbd: false, bowl: null, ...extra });
// Rd 1 played: 9 beat 8, 5 beat 12, 11 beat 6 (upset), 7 beat 10.
const RD1 = [game(8, 9, 20, 24), game(5, 12, 31, 10), game(6, 11, 17, 21), game(7, 10, 28, 14)];
const QF_SCHEDULED = [{ ...game(1, 9, null, null), status: 'scheduled', kickoff_at: '2027-01-01T21:00:00Z', bowl: 'Peach Bowl' }];
const NOW_BEFORE = bracketModel({ season: 2026, seeds: SEEDS, matches: [] });
const AFTER_RD1 = bracketModel({ season: 2026, seeds: SEEDS, matches: [...RD1, ...QF_SCHEDULED] });

test('the model needs all twelve seeds; with fewer there is nothing to draw', () => {
  assert.equal(bracketModel({ season: 2026, seeds: SEEDS.slice(0, 11) }), null);
  assert.equal(bracketModel({ season: 2026, seeds: [] }), null);
});

test('THE BYE LIST comes from the registry\'s seeds 1-4, with the QF date each plays (announced schedule, PT)', () => {
  assert.deepEqual(NOW_BEFORE.byes.map((b) => [b.seed, b.team.abbr, b.slotId]), [[1, 'GA', 'QF-1'], [2, 'UTAH', 'QF-2'], [3, 'ND', 'QF-3'], [4, 'WAKE', 'QF-4']]);
  // QF-2's Fiesta Bowl kicks off 4:30 PM PT Dec 30 (00:30Z Dec 31): the date is the PT day.
  assert.deepEqual(NOW_BEFORE.byes.map((b) => b.plays), ['Jan 1', 'Dec 30', 'Jan 1', 'Jan 1']);
});

test('before any game: Rd 1 is eight teams in four games, nothing is out, no scores', () => {
  const r1 = NOW_BEFORE.rounds[0];
  assert.equal(r1.state, 'on');
  assert.equal(r1.games.length, 4);
  assert.deepEqual(r1.games.map((g) => g.sides.map((s) => s.team.abbr)), [['TEX', 'SMU'], ['BYU', 'TENN'], ['OSU', 'ORE'], ['MIA', 'ALA']]);
  assert.deepEqual(r1.games.map((g) => g.id), ['R1-5v12', 'R1-6v11', 'R1-7v10', 'R1-8v9']);
  assert.equal(NOW_BEFORE.out.size, 0);
  assert.ok(r1.games.every((g) => g.status === 'tbd' && g.sides.every((s) => s.score == null && s.state === 'alive')));
  // the kickoff is the announced one, in PT and labelled
  assert.match(r1.games.find((g) => g.id === 'R1-8v9').when, /^Fri Dec 18 · 5:00 PM PT$/);
  // later rounds: the bye side is known, the other side is TBD with the game it waits on
  const qf1 = NOW_BEFORE.rounds[1].games.find((g) => g.id === 'QF-1');
  assert.equal(qf1.sides[0].team.abbr, 'GA');
  assert.equal(qf1.sides[1].team, null);
  assert.equal(qf1.sides[1].state, 'tbd');
  assert.equal(qf1.sides[1].src, 'R1-8v9');
  assert.equal(qf1.bowl, null, 'the bowl comes from a staged match; the announced strip names it elsewhere');
});

test('OUT after a final: the loser is out, the winner advances to the QF slot, scores are on both sides', () => {
  assert.deepEqual([...AFTER_RD1.out].sort(), [T(6), T(8), T(10), T(12)].sort());
  const g89 = AFTER_RD1.rounds[0].games.find((g) => g.id === 'R1-8v9');
  assert.equal(g89.status, 'final');
  const bySeed = Object.fromEntries(g89.sides.map((s) => [s.seed, s]));
  assert.deepEqual([bySeed[8].state, bySeed[9].state, bySeed[8].score, bySeed[9].score], ['out', 'won', 20, 24]);
  const qf1 = AFTER_RD1.rounds[1].games.find((g) => g.id === 'QF-1');
  assert.deepEqual(qf1.sides.map((s) => s.team.abbr), ['GA', 'ALA'], 'the seed 9 winner meets the 1 seed');
  assert.deepEqual(qf1.sides.map((s) => s.state), ['alive', 'alive']);
  assert.equal(qf1.bowl, 'Peach Bowl');
  assert.match(qf1.when, /Jan 1 · 1:00 PM PT$/);
  // a team that lost never shows up in a later round
  const later = AFTER_RD1.rounds.slice(1).flatMap((r) => r.games.flatMap((g) => g.sides.map((s) => s.team?.teamId)));
  for (const lost of AFTER_RD1.out) assert.equal(later.includes(lost), false);
});

test('a live game shows its score and says live; a scheduled one shows no score', () => {
  const m = bracketModel({ season: 2026, seeds: SEEDS, matches: [game(8, 9, 7, 3, { status: 'live' }), game(5, 12, null, null, { status: 'scheduled' })] });
  const live = m.rounds[0].games.find((g) => g.id === 'R1-8v9');
  assert.equal(live.status, 'live');
  assert.deepEqual(live.sides.map((s) => [s.seed, s.score]).sort(), [[8, 7], [9, 3]]);
  assert.equal(m.out.size, 0, 'nobody is out of a game still being played');
  const sched = m.rounds[0].games.find((g) => g.id === 'R1-5v12');
  assert.equal(sched.status, 'scheduled');
  assert.ok(sched.sides.every((s) => s.score == null));
});

test('THE STRIP, per round chip', () => {
  assert.equal(roundStripText(NOW_BEFORE, 'first_round').text, 'Playing Rd 1: 8 teams · Bye: GA, UTAH, ND, WAKE');
  assert.equal(roundStripText(NOW_BEFORE, 'quarterfinal').text, 'Playing QF: 4 teams so far (4 still to be decided)');
  assert.equal(roundStripText(NOW_BEFORE, 'final').text, 'Playing Final: 0 teams so far (2 still to be decided)');
  // after Rd 1: it says who is still alive, and no longer says "Playing"
  assert.equal(roundStripText(AFTER_RD1, 'first_round').text, 'Rd 1 played · Alive: 8 teams');
  assert.equal(roundStripText(AFTER_RD1, 'first_round').alive, 8);
  assert.equal(roundStripText(AFTER_RD1, 'quarterfinal').text, 'Playing QF: 8 teams');
  // partway: games played so far are counted
  const part = bracketModel({ season: 2026, seeds: SEEDS, matches: [RD1[0], RD1[1]] });
  assert.equal(roundStripText(part, 'first_round').text, 'Playing Rd 1: 8 teams · Bye: GA, UTAH, ND, WAKE · 2 of 4 games played');
  assert.equal(roundStripText(null, 'first_round'), null);
  assert.equal(roundStripText(NOW_BEFORE, 'nope'), null);
  assert.deepEqual([roundName('first_round'), roundName('quarterfinal'), roundName('semifinal'), roundName('final')], ['Rd 1', 'QF', 'Semis', 'Final']);
});

test('the whole bracket played: the final strip names the champion', () => {
  const all = [...RD1,
    game(1, 9, 30, 10, { kickoff_at: '2027-01-01T21:00:00Z' }), game(2, 7, 28, 7), game(3, 11, 14, 24), game(4, 5, 21, 17),
    game(1, 4, 35, 14, { kickoff_at: '2027-01-14T01:00:00Z' }), game(11, 2, 20, 27, { kickoff_at: '2027-01-15T01:00:00Z' }),
    game(1, 2, 31, 24, { kickoff_at: '2027-01-26T00:30:00Z' })];
  const m = bracketModel({ season: 2026, seeds: SEEDS, matches: all });
  assert.equal(m.complete, true);
  assert.equal(roundStripText(m, 'final').text, 'Final played · Champion: GA');
  assert.equal(roundStripText(m, 'semifinal').text, 'Semis played · Alive: 2 teams');
});

// --- the picker's off-round players ----------------------------------------------------------------------------

const board = (clubs) => ({ sport: 'cfb', meta: { round: 'first_round' }, board: clubs });
const RD1_BOARD = SEEDS.map((s) => ({ teamId: s.teamId, abbr: s.abbr, seed: s.seed, bye: s.seed <= 4 }));
const QF_BOARD = [1, 2, 3, 4, 9, 11, 5, 7].map((seed) => ({ teamId: T(seed), abbr: ABBR[seed - 1], seed, bye: false }));

test('offClubs: seeds 1-4 are on the bye in Rd 1; in the QF the Rd 1 losers are out', () => {
  const rd1 = offClubs({ contest: board(RD1_BOARD), seeds: SEEDS });
  assert.deepEqual(rd1.map((c) => [c.abbr, c.state]), [['GA', 'bye'], ['UTAH', 'bye'], ['ND', 'bye'], ['WAKE', 'bye']]);
  const qf = offClubs({ contest: { sport: 'cfb', meta: { round: 'quarterfinal' }, board: QF_BOARD }, seeds: SEEDS });
  assert.deepEqual(qf.map((c) => [c.abbr, c.state]), [['BYU', 'out'], ['MIA', 'out'], ['ORE', 'out'], ['SMU', 'out']]);
  assert.deepEqual(offClubs({ contest: null, seeds: SEEDS }), []);
  assert.deepEqual(offClubs({ contest: { sport: 'nfl', meta: { round: 'wild_card' }, board: [] }, seeds: SEEDS }), [], 'the NFL has no bracket tab and no off list');
});

const P = (id, seed, pos, ppg) => ({ playerId: String(id), name: `P ${id}`, short: `P ${id}`, position: pos, kind: pos, teamId: T(seed), team: ABBR[seed - 1], seed, ppg, status: 'active' });
const POOL = { byClub: {
  [T(5)]: [P(1, 5, 'WR', 18), P(2, 5, 'WR', 9)],
  [T(7)]: [P(3, 7, 'WR', 15)],
  [T(1)]: [P(4, 1, 'WR', 30)],      // the best average in the list - on a bye
  [T(6)]: [P(5, 6, 'WR', 25)],      // out after Rd 1
} };
const lineup = {};
const NAMES = new Map(SEEDS.map((s) => [String(s.teamId), { UGA: 'Georgia' }[s.abbr] ?? s.abbr]));
NAMES.set(String(T(1)), 'Georgia'); NAMES.set(String(T(6)), 'BYU');
const rows = (round, off, offName) => pickRows(POOL, { slot: 'wr1', lineup, clubs: round === 'first_round' ? RD1_BOARD : QF_BOARD, games: [], now: new Date('2026-12-10T00:00:00Z'), sport: 'cfb', off: new Map(off), offName, teamNames: NAMES, pickRound: round });

test('PLAYER LIST (Rd 1): the bye player is tagged "Bye in Rd 1", cannot be added, and sorts LAST despite the best average', () => {
  const r = rows('first_round', [[String(T(1)), 'bye']], 'Rd 1');
  assert.deepEqual(r.map((x) => x.playerId), ['5', '1', '3', '2', '4'], 'everyone who plays by average, then the bye player');
  const bye = r.find((x) => x.playerId === '4');
  assert.equal(r[r.length - 1].playerId, '4');
  assert.equal(bye.tag, 'Bye in Rd 1');
  assert.equal(bye.off, 'bye');
  assert.equal(bye.canAdd, false);
  assert.equal(bye.playing, false);
  // the refusal CODE is rules.js's and unchanged; the CFP card's sentence now names the team
  assert.equal(bye.reason, 'club_has_bye');
  assert.equal(bye.reasonLine, "Georgia doesn't play in Round 1");
  assert.equal(CFP_REASON.club_has_bye, 'His team has a first-round bye - seeds 1-4 enter at the quarterfinal.', 'the generic sentence stays for callers with no team (and the NFL)');
  assert.equal(refuseReason({}, 'wr1', { playerId: '4', teamId: T(1), kind: 'WR', position: 'WR' }, { board: { clubs: RD1_BOARD }, sport: 'cfb' }), 'club_has_bye');
  // the players who play are not tagged and stay addable
  assert.deepEqual(r.filter((x) => x.off == null).map((x) => [x.playerId, x.tag, x.canAdd]), [['5', null, true], ['1', null, true], ['3', null, true], ['2', null, true]]);
});

test('PLAYER LIST (QF): an eliminated team\'s player is tagged "Out", greyed (not addable) and last; byes who now play are normal', () => {
  const r = rows('quarterfinal', [[String(T(6)), 'out']], 'QF');
  const out = r.find((x) => x.playerId === '5');
  assert.equal(out.tag, 'Out');
  assert.equal(out.off, 'out');
  assert.equal(out.canAdd, false);
  assert.equal(out.reason, 'club_not_alive');
  assert.equal(out.reasonLine, 'BYU is out');
  assert.equal(r[r.length - 1].playerId, '5');
  const ga = r.find((x) => x.playerId === '4');
  assert.equal(ga.tag, null, 'GA plays the QF: no tag');
  assert.equal(ga.canAdd, true);
  assert.equal(r[0].playerId, '4', 'and GA\'s 30.0 leads the QF list');
});

test('with no off clubs given, pickRows reads as it always did (a bye club on the board still reads as a bye)', () => {
  const r = pickRows({ byClub: { [T(1)]: [P(4, 1, 'WR', 30)], [T(5)]: [P(1, 5, 'WR', 18)] } }, { slot: 'wr1', clubs: RD1_BOARD, games: [], now: new Date('2026-12-10T00:00:00Z'), sport: 'cfb' });
  assert.deepEqual(r.map((x) => [x.playerId, x.off, x.tag]), [['1', null, null], ['4', 'bye', 'Bye in this round']]);
});

test('the named sentences: bye names the team and the round number, out names the team; fallbacks and the NFL keep the generic words', () => {
  assert.equal(reasonLine('club_has_bye', { team: 'Georgia', pickRound: 'first_round' }), "Georgia doesn't play in Round 1");
  assert.equal(reasonLine({ reason: 'club_has_bye' }, { team: 'Georgia', pickRound: 'quarterfinal' }), "Georgia doesn't play in Round 2");
  assert.equal(reasonLine('club_has_bye', { team: 'Georgia' }), "Georgia doesn't play in this round");
  assert.equal(reasonLine('club_not_alive', { team: 'Georgia', pickRound: 'semifinal' }), 'Georgia is out');
  assert.equal(reasonLine('club_not_alive', { team: 'UGA' }), 'UGA is out', 'the abbreviation stands in for a name');
  assert.equal(reasonLine('club_has_bye'), CFP_REASON.club_has_bye, 'no team: the generic sentence');
  assert.match(reasonLine('club_has_bye', { team: 'Buffalo', sport: 'nfl', pickRound: 'wild_card' }), /1 seed in each conference/, 'the NFL is unchanged');
  assert.equal(reasonLine('club_not_alive', { team: 'Buffalo', sport: 'nfl' }), CFP_REASON.club_not_alive);
});
