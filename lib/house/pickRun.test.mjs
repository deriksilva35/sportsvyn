// lib/house/pickRun.test.mjs - the house fills a short league, by the rules.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chalkRun, gutRun, homerRun, pickRun } from './pickRun.js';
import { playsGame, PERSONA_BY_KEY } from './personas.js';
import { SLOTS } from '../run/rules.js';

const CLUBS = [
  { teamId: 1, abbr: 'KC', bye: false }, { teamId: 2, abbr: 'LAD', bye: false },
  { teamId: 3, abbr: 'ATL', bye: false }, { teamId: 4, abbr: 'TEX', bye: true },
];
const BOARD = { round: 'wild_card', firstPitch: '2026-09-29T18:00:00Z', clubs: CLUBS };
const CTX = { board: BOARD, used: new Map(), now: new Date('2026-09-29T12:00:00Z') };
const P = (id, kind, teamId, ppg, team) => ({ playerId: String(id), name: `P${id}`, short: `P${id}`, kind, teamId, team, ppg });

const POOL = [
  P(1, 'arm', 1, 20, 'KC'), P(2, 'arm', 2, 18, 'LAD'), P(3, 'arm', 3, 16, 'ATL'), P(20, 'arm', 4, 30, 'TEX'),
  ...[[4, 1, 12, 'KC'], [5, 1, 11, 'KC'], [6, 1, 10, 'KC'], [7, 1, 9.5, 'KC'],
    [8, 2, 9, 'LAD'], [9, 2, 8.5, 'LAD'], [10, 2, 8, 'LAD'], [11, 2, 7.5, 'LAD'],
    [12, 3, 7, 'ATL'], [13, 3, 6.5, 'ATL'], [14, 3, 6, 'ATL'],
    [21, 4, 40, 'TEX']].map(([id, t, ppg, ab]) => P(id, 'bat', t, ppg, ab)),
];

// ---- the NFL playoffs: the same five, the same persona rules (run-nfl-1) -------------------------
const NFL_CLUBS = [
  { teamId: 1, abbr: 'KC', bye: false, seed: 2 }, { teamId: 2, abbr: 'HOU', bye: false, seed: 7 },
  { teamId: 3, abbr: 'LAR', bye: false, seed: 5 }, { teamId: 4, abbr: 'DEN', bye: true, seed: 1 },
];
const NFL_CTX = { board: { round: 'wild_card', clubs: NFL_CLUBS }, used: new Map(), now: new Date('2027-01-16T12:00:00Z'), sport: 'nfl' };
const FP = (id, position, teamId, ppg, team) => ({ playerId: String(id), name: `N${id}`, short: `N${id}`, kind: position, position, teamId, team, ppg });
const NFL_POOL = [
  FP(1, 'QB', 1, 22, 'KC'), FP(2, 'QB', 2, 25, 'HOU'), FP(3, 'QB', 4, 40, 'DEN'),
  FP(4, 'RB', 1, 15, 'KC'), FP(5, 'RB', 3, 17, 'LAR'),
  FP(6, 'WR', 2, 16, 'HOU'), FP(7, 'WR', 3, 14, 'LAR'), FP(8, 'WR', 1, 13, 'KC'), FP(9, 'WR', 4, 30, 'DEN'),
  FP(10, 'TE', 3, 11, 'LAR'),
];

test('NFL: the chalk fills the NFL six from the registry (QB, RB, WR, TE, FLEX, FLEX), never a bye club, FLEX by RB/WR/TE', () => {
  const c = chalkRun(NFL_POOL, NFL_CTX);
  assert.deepEqual(Object.keys(c).sort(), ['flex', 'flex2', 'qb', 'rb', 'te', 'wr1']);
  assert.equal(c.te.position, 'TE', 'the TE slot holds a TE');
  assert.equal(c.qb.playerId, '2', 'the best QB on a club that is playing: the 1 seed\'s 40 ppg QB is on a bye');
  assert.ok(Object.values(c).every((p) => p.teamId !== 4), 'the bye club (DEN, seed 1) is never picked');
  assert.ok(['RB', 'WR', 'TE'].includes(c.flex.position));
  assert.ok(['RB', 'WR', 'TE'].includes(c.flex2.position));
  assert.equal(new Set(Object.values(c).map((p) => p.playerId)).size, 6, 'nobody twice');
  // no club cap in football: the chalk may take as many from one club as are best
  const heavy = chalkRun([FP(1, 'QB', 1, 30, 'KC'), FP(2, 'RB', 1, 29, 'KC'), FP(3, 'WR', 1, 28, 'KC'), FP(4, 'WR', 1, 27, 'KC'), FP(5, 'TE', 1, 26, 'KC')], NFL_CTX);
  assert.equal(Object.keys(heavy).length, 5, 'five from one club: no cap');
  // every pick carries its position (football lineups do)
  assert.ok(Object.values(c).every((p) => p.position));
});

test('NFL: the homer takes KC / GB / DAL / BUF first (they ARE its clubs here); the fade still has no row', () => {
  const h = homerRun(NFL_POOL, NFL_CTX);
  assert.equal(h.qb.team, 'KC', 'KC\'s QB over the better HOU one');
  assert.equal(h.rb.team, 'KC');
  assert.equal(homerRun(NFL_POOL, { ...NFL_CTX, sport: 'cfb' }).qb.team, 'HOU', 'a CFP board has no homer clubs: all chalk');
  assert.equal(pickRun('fade', NFL_POOL, NFL_CTX), null);
});

test('THE FADE HAS NO ROW HERE EITHER (ruling R1)', () => {
  assert.equal(playsGame('fade', 'run'), false);
  assert.equal(pickRun('fade', POOL, CTX), null);
  for (const k of ['chalk', 'gut', 'homer']) assert.equal(playsGame(k, 'run'), true, k);
  assert.match(PERSONA_BY_KEY.chalk.method.run, /club cap/);
});

test('THE CHALK FILLS NINE, and the club cap binds it', () => {
  const c = chalkRun(POOL, CTX);
  assert.deepEqual(Object.keys(c).sort(), [...SLOTS].sort());
  // THREE MAX PER CLUB, counting the arms.
  const perClub = new Map();
  for (const s of SLOTS) perClub.set(c[s].teamId, (perClub.get(c[s].teamId) ?? 0) + 1);
  assert.ok([...perClub.values()].every((n) => n <= 3), 'no club over three');
  assert.equal([...perClub.values()].reduce((a, b) => a + b, 0), 9);
  // A BYE CLUB IS NEVER PICKED, however good its players are - Texas has the
  // best arm and the best bat in the pool and gets neither slot.
  assert.ok(!Object.values(c).some((p) => p.teamId === 4), 'Texas has a bye');
  assert.equal(c.arm1.playerId, '1', 'the best arm that is actually playing');
});

test('THE BURN BINDS THE HOUSE ACROSS ROUNDS', () => {
  const ctx = { ...CTX, used: new Map([['1', 'wild_card'], ['4', 'wild_card']]) };
  const c = chalkRun(POOL, ctx);
  assert.equal(c.arm1.playerId, '2', 'the best arm is spent');
  assert.ok(!Object.values(c).some((p) => p.playerId === '4'));
  assert.equal(Object.keys(c).length, 9);
});

test('A POOL IT CANNOT FILL LEAVES SLOTS OPEN - a DNF, not an illegal nine', () => {
  const thin = [P(1, 'arm', 1, 20, 'KC'), P(4, 'bat', 1, 12, 'KC'), P(5, 'bat', 1, 11, 'KC')];
  const c = chalkRun(thin, CTX);
  // Three from one club is the cap, so only three of the nine can be filled.
  assert.equal(Object.keys(c).length, 3);
  assert.equal(c.bat3, undefined);
});

test('THE GUT DIFFERS FROM THE CHALK and is still legal', () => {
  const c = gutRun(POOL, CTX, () => 0.999);
  assert.equal(Object.keys(c).length, 9);
  const perClub = new Map();
  for (const s of SLOTS) perClub.set(c[s].teamId, (perClub.get(c[s].teamId) ?? 0) + 1);
  assert.ok([...perClub.values()].every((n) => n <= 3));
  assert.ok(!Object.values(c).some((p) => p.teamId === 4));
  assert.notDeepEqual(Object.values(c).map((p) => p.playerId), Object.values(chalkRun(POOL, CTX)).map((p) => p.playerId));
});

test('THE HOMER TAKES ITS OWN WHERE THE ROUND HAS THEM', () => {
  const c = homerRun(POOL, CTX);
  // KC is one of HOMER_TEAMS: the arm and two bats, then the cap binds.
  assert.equal(c.arm1.teamId, 1);
  assert.equal(SLOTS.filter((s) => c[s].teamId === 1).length, 3);
  // A round with none of its teams is all chalk.
  const none = POOL.map((p) => ({ ...p, team: 'SEA' }));
  assert.deepEqual(
    Object.values(homerRun(none, CTX)).map((p) => p.playerId),
    Object.values(chalkRun(none, CTX)).map((p) => p.playerId),
  );
});

test('ctx.initial: filled slots are kept untouched and only the EMPTY ones are chosen, gated against them', () => {
  const clubs = [{ teamId: 1, abbr: 'OSU', bye: false }, { teamId: 2, abbr: 'UGA', bye: false }];
  const cfb = { board: { round: 'quarterfinal', clubs }, used: new Map(), now: new Date('2026-12-30T12:00:00Z'), sport: 'cfb' };
  const F = (id, position, teamId, ppg) => ({ playerId: String(id), name: `F${id}`, short: `F${id}`, kind: position, position, teamId, team: teamId === 1 ? 'OSU' : 'UGA', ppg });
  const pool = [F(1, 'QB', 1, 25), F(2, 'RB', 1, 20), F(3, 'WR', 1, 18), F(4, 'WR', 2, 17), F(5, 'TE', 2, 15), F(6, 'WR', 2, 14), F(7, 'RB', 2, 13)];
  const full = chalkRun(pool, cfb);
  assert.deepEqual(Object.keys(full), ['qb', 'rb', 'wr1', 'wr2', 'flex', 'flex2'], 'six slots, flex twice');
  assert.equal(new Set(Object.values(full).map((p) => p.playerId)).size, 6);
  // A five filed before flex2 existed: the re-run adds only flex2, a player not already on it.
  const five = Object.fromEntries(Object.entries(full).filter(([s]) => s !== 'flex2'));
  const topped = chalkRun(pool, { ...cfb, initial: five });
  for (const s of Object.keys(five)) assert.deepEqual(topped[s], five[s], `${s} untouched`);
  assert.ok(topped.flex2 && !Object.values(five).some((p) => p.playerId === topped.flex2.playerId), 'flex2 is a new player');
  assert.deepEqual(topped, full, 'the same six the first filing would have made');
  // A full entry stays exactly as it is.
  assert.deepEqual(chalkRun(pool, { ...cfb, initial: full }), full);
});
