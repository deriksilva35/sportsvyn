// lib/bracketGame/scoring.test.mjs - a league's bracket rules, PURE: validation, every scoring preset
// (custom too), score() with a points function, the tiebreak modes, the rules label, which brackets count in a
// league (cap, primary first), the table probe cache, and the legacy fallbacks that need no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cfpShape } from './shape.js';
import { score, rankEntries } from './score.js';
import { PRESETS, TIEBREAKS, DEFAULT_RULES, validateRules, pointsFor, perfectPoints, rulesLabel, scoringLabel } from './scoring.js';
import { selectLeagueEntries } from './leagueRules.js';
import { makeProbe } from './tables.js';
import { pickCurrent } from './entries.js';
import { viewHref, parseEntryId } from './hrefs.js';

const shape = cfpShape();
const field = new Map(Array.from({ length: 12 }, (_, i) => [i + 1, 100 + i + 1]));     // seed n = team 100 + n
const team = (seed) => 100 + seed;
const slot = (id) => shape.slots.find((s) => s.id === id);

test('DEFAULT_RULES and the lists', () => {
  assert.deepEqual(DEFAULT_RULES, { maxEntries: 1, preset: 'standard', roundPoints: null, tiebreak: 'title' });
  assert.deepEqual([...PRESETS], ['standard', 'upset', 'seedxround', 'flat', 'custom']);
  assert.deepEqual([...TIEBREAKS], ['title', 'total', 'none']);
});

test('validateRules: entries 1-5, a known preset and tiebreak, custom = one integer 0-1000 per round', () => {
  assert.deepEqual(validateRules({}, shape), { ok: true, rules: { maxEntries: 1, preset: 'standard', roundPoints: null, tiebreak: 'title' } });
  assert.equal(validateRules({ maxEntries: 5 }, shape).ok, true);
  assert.equal(validateRules({ maxEntries: '3' }, shape).rules.maxEntries, 3, 'a form posts strings');
  for (const n of [0, 6, 1.5, -1, 'x', null]) assert.equal(validateRules({ maxEntries: n }, shape).reason, n === null ? undefined : 'bad_entries', String(n));
  assert.equal(validateRules({ preset: 'nope' }, shape).reason, 'bad_preset');
  assert.equal(validateRules({ tiebreak: 'nope' }, shape).reason, 'bad_tiebreak');
  assert.deepEqual(validateRules({ preset: 'custom', roundPoints: ['5', '10', 20, 40] }, shape).rules.roundPoints, [5, 10, 20, 40]);
  assert.equal(validateRules({ preset: 'custom', roundPoints: [0, 0, 0, 0] }, shape).ok, true, '0 is allowed');
  assert.equal(validateRules({ preset: 'custom', roundPoints: [1000, 1000, 1000, 1000] }, shape).ok, true);
  for (const bad of [[1, 2, 3], [1, 2, 3, 4, 5], [1, 2, 3, 1001], [1, 2, 3, -1], [1, 2, 3, 1.5], [1, 2, 3, 'x'], null, 'x']) {
    assert.equal(validateRules({ preset: 'custom', roundPoints: bad }, shape).reason, 'bad_points', JSON.stringify(bad));
  }
  assert.equal(validateRules({ preset: 'flat', roundPoints: [9, 9, 9, 9] }, shape).rules.roundPoints, null, 'points only ride with custom');
});

test('EACH PRESET: standard / upset bonus / seed x round / flat / custom', () => {
  const std = pointsFor({ ...DEFAULT_RULES }, shape, field);
  assert.deepEqual([0, 1, 2, 3].map((r) => std(r, team(1))), [10, 20, 40, 80]);
  const up = pointsFor({ ...DEFAULT_RULES, preset: 'upset' }, shape, field);
  assert.equal(up(0, team(9)), 10 + 9, 'a 9 over an 8: standard + the winner\'s seed');
  assert.equal(up(0, team(8)), 10 + 8);
  assert.equal(up(3, team(1)), 80 + 1);
  const sxr = pointsFor({ ...DEFAULT_RULES, preset: 'seedxround' }, shape, field);
  assert.deepEqual([0, 1, 2, 3].map((r) => sxr(r, team(5))), [5, 10, 15, 20]);
  assert.equal(sxr(3, team(12)), 48);
  const flat = pointsFor({ ...DEFAULT_RULES, preset: 'flat' }, shape, field);
  assert.deepEqual([0, 1, 2, 3].map((r) => flat(r, team(7))), [1, 1, 1, 1]);
  const cus = pointsFor({ ...DEFAULT_RULES, preset: 'custom', roundPoints: [5, 10, 20, 40] }, shape, field);
  assert.deepEqual([0, 1, 2, 3].map((r) => cus(r, team(1))), [5, 10, 20, 40]);
  assert.equal(pointsFor({ ...DEFAULT_RULES, preset: 'custom', roundPoints: [0, 0, 0, 0] }, shape, field)(3, team(1)), 0);
});

test('perfectPoints: exact where it does not depend on who wins', () => {
  assert.equal(perfectPoints(DEFAULT_RULES, shape), 280);
  assert.equal(perfectPoints({ ...DEFAULT_RULES, preset: 'flat' }, shape), 11);
  assert.equal(perfectPoints({ ...DEFAULT_RULES, preset: 'custom', roundPoints: [1, 2, 3, 4] }, shape), 4 + 8 + 6 + 4);
  assert.equal(perfectPoints({ ...DEFAULT_RULES, preset: 'upset' }, shape), null);
  assert.equal(perfectPoints({ ...DEFAULT_RULES, preset: 'seedxround' }, shape), null);
});

test('score(): the default is the shape\'s points (callers unchanged); a points function re-scores the SAME picks', () => {
  // the chalk bracket: every game won by the higher seed
  const picks = { 'R1-5v12': team(5), 'R1-6v11': team(6), 'R1-7v10': team(7), 'R1-8v9': team(8), 'QF-1': team(1), 'QF-2': team(2), 'QF-3': team(3), 'QF-4': team(4), 'SF-14': team(1), 'SF-23': team(2), F: team(1) };
  const results = {};
  for (const s of shape.slots) results[s.id] = { winner: picks[s.id], loser: 999, final: true };
  assert.equal(score(shape, picks, results).points, 280);
  assert.equal(score(shape, picks, results, {}).points, 280);
  assert.equal(score(shape, picks, results, { points: pointsFor({ ...DEFAULT_RULES, preset: 'flat' }, shape, field) }).points, 11);
  assert.equal(score(shape, picks, results, { points: pointsFor({ ...DEFAULT_RULES, preset: 'custom', roundPoints: [5, 10, 20, 40] }, shape, field) }).points, 4 * 5 + 4 * 10 + 2 * 20 + 40);
  // upset: 10 per R1 + seeds 5+6+7+8 = 36 -> 4*10+26 ; QF 4*20 + (1+2+3+4); SF 2*40 + (1+2); F 80 + 1
  assert.equal(score(shape, picks, results, { points: pointsFor({ ...DEFAULT_RULES, preset: 'upset' }, shape, field) }).points, (40 + 26) + (80 + 10) + (80 + 3) + (80 + 1));
  // seed x round: R1 26 x 1; QF (1+2+3+4) x 2; SF (1+2) x 3; F 1 x 4
  assert.equal(score(shape, picks, results, { points: pointsFor({ ...DEFAULT_RULES, preset: 'seedxround' }, shape, field) }).points, 26 + 20 + 9 + 4);
});

test('score(): an open slot is worth the PICKED team\'s seed under a seed-based rule', () => {
  const picks = { 'R1-8v9': team(9), 'R1-5v12': team(12) };
  const results = { 'R1-8v9': { winner: team(9), loser: team(8), final: true } };
  const up = score(shape, picks, results, { points: pointsFor({ ...DEFAULT_RULES, preset: 'upset' }, shape, field) });
  assert.equal(up.points, 10 + 9);
  assert.equal(up.maxLeft, (10 + 9) + (10 + 12), 'the open 12-over-5 is still worth 22');
  assert.equal(up.perSlot['R1-5v12'], 'open');
});

const E = (id, points, maxLeft, tiebreak, name = id) => ({ id, name, points, maxLeft, tiebreak });
const TITLE = { 'F': { winner: 1, loser: 2, final: true, champPts: 31, oppPts: 24 } };       // total 55, margin 7

test('TIEBREAK modes: title (total then margin) | total only | none', () => {
  // all on 10 points. a: 31-24 (exact). b: 30-25 (total exact 55, margin 5). c: 28-24 (total 52, margin 4). d: no guess.
  const es = [E('d', 10, 10, null), E('c', 10, 10, { champ: 28, opp: 24 }), E('b', 10, 10, { champ: 30, opp: 25 }), E('a', 10, 10, { champ: 31, opp: 24 })];
  const run = (tiebreak) => rankEntries(es, TITLE, { titleFinal: true, tiebreak });
  const title = run('title');
  assert.deepEqual(title.map((r) => [r.id, r.rank]), [['a', 1], ['b', 2], ['c', 3], ['d', 4]], 'title: total, then margin');
  assert.deepEqual(rankEntries(es, TITLE, { titleFinal: true }).map((r) => r.rank), title.map((r) => r.rank), 'the default is the title rule');
  const total = run('total');
  assert.deepEqual(total.map((r) => [r.id, r.rank]), [['a', 1], ['b', 1], ['c', 3], ['d', 4]], 'total only: a and b share (both total 55)');
  const none = run('none');
  assert.deepEqual(none.map((r) => r.rank), [1, 1, 1, 1], 'none: a tie is a shared rank');
  // points still decide first, in every mode
  const lead = rankEntries([E('x', 20, 20, null), E('y', 10, 10, { champ: 31, opp: 24 })], TITLE, { titleFinal: true, tiebreak: 'none' });
  assert.deepEqual(lead.map((r) => [r.id, r.rank]), [['x', 1], ['y', 2]]);
});

test('rulesLabel / scoringLabel', () => {
  assert.equal(rulesLabel(DEFAULT_RULES), 'Standard · 1 bracket each');
  assert.equal(rulesLabel({ ...DEFAULT_RULES, preset: 'upset', maxEntries: 2 }), 'Upset bonus · 2 brackets each');
  assert.equal(scoringLabel({ ...DEFAULT_RULES, preset: 'seedxround' }), 'Seed x round');
  assert.equal(scoringLabel({ ...DEFAULT_RULES, preset: 'flat' }), 'Flat 1');
  assert.equal(scoringLabel({ ...DEFAULT_RULES, preset: 'custom', roundPoints: [5, 10, 20, 40] }), 'Custom 5/10/20/40');
  assert.equal(rulesLabel({ ...DEFAULT_RULES, preset: 'custom', roundPoints: [5, 10, 20, 40], maxEntries: 5 }), 'Custom 5/10/20/40 · 5 brackets each');
});

const BR = (userId, entryId, primary, createdAt, extra = {}) => ({ userId, entryId, primary, createdAt, isHouse: false, ...extra });

test('WHICH BRACKETS COUNT IN A LEAGUE (join-first): only the ones PLACED in it - no fallback to the primary; the cap keeps primary first, then oldest; never the house; members only', () => {
  const L = 7;
  const at = (e, ...where) => ({ ...e, placedIn: where });
  const all = [
    at(BR(1, 11, false, '2026-12-02'), L), at(BR(1, 10, true, '2026-12-01'), 0, L), at(BR(1, 12, false, '2026-12-03'), L),
    at(BR(2, 20, true, '2026-12-01'), 0), at(BR(2, 21, false, '2026-12-02'), L),
    at(BR(3, 30, true, '2026-12-01'), 0, L),
    at(BR(4, 40, true, '2026-12-01', { isHouse: true }), 0, L),
    at(BR(5, 50, true, '2026-12-01'), 0),
  ];
  const members = new Set([1, 2, 4, 5]);
  const ids = (r) => r.map((e) => e.entryId);
  assert.deepEqual(ids(selectLeagueEntries(all, members, L, 3)), [10, 11, 12, 21], 'three allowed: primary first, then oldest; the house and non-members never');
  assert.deepEqual(ids(selectLeagueEntries(all, members, L, 2)), [10, 11, 21], 'the cap lowered to 2: only the first two of user 1');
  assert.deepEqual(ids(selectLeagueEntries(all, members, L, 1)), [10, 21], 'cap 1: user 1\'s primary; user 2 placed a non-primary and it counts');
  assert.equal(ids(selectLeagueEntries(all, members, L, 3)).includes(20), false, 'user 2\'s primary is NOT here: it was never placed in this league');
  assert.equal(ids(selectLeagueEntries(all, members, L, 3)).includes(50), false, 'a member who placed nothing here has no row - no fallback');
  assert.deepEqual(ids(selectLeagueEntries(all, null, L, 1)), [10, 21, 30], 'no member filter (crew-wide): still never the house');
  assert.deepEqual(ids(selectLeagueEntries(all, members, 99, 5)), [], 'another league: nothing placed there');
  // legacy entries (no placements read yet: placedIn null) are one primary each, as before
  assert.deepEqual(selectLeagueEntries([{ userId: 5, entryId: null, primary: true, isHouse: false, placedIn: null }], null, L, 3).length, 1);
});

test('THE TABLE PROBE: a positive answer is cached forever, a negative one for 30 s, an error is thrown and never read as "absent"', async () => {
  let t = 0; let calls = 0; let answer = false;
  const probe = makeProbe(async () => { calls += 1; return answer; }, { now: () => t });
  assert.equal(await probe(), false); assert.equal(calls, 1);
  t = 29_999; assert.equal(await probe(), false); assert.equal(calls, 1, 'cached while under 30 s');
  answer = true; t = 30_000;
  assert.equal(await probe(), true); assert.equal(calls, 2, 're-checked at 30 s');
  answer = false; t = 10_000_000;
  assert.equal(await probe(), true); assert.equal(calls, 2, 'a positive is cached forever');
  let n = 0;
  const bad = makeProbe(async () => { n += 1; throw new Error('db down'); }, { now: () => 0 });
  await assert.rejects(bad(), /db down/);
  await assert.rejects(bad(), /db down/);
  assert.equal(n, 2, 'an error is not cached as "missing"');
});

test('pickCurrent and the toggle keep ?b: the bracket being edited is the one asked for, else the primary', () => {
  const list = [{ id: 7, name: 'A', primary: true }, { id: 9, name: 'B', primary: false }];
  assert.equal(pickCurrent(list, '9').id, 9);
  assert.equal(pickCurrent(list, 9).id, 9);
  assert.equal(pickCurrent(list, ['9', '7']).id, 9);
  assert.equal(pickCurrent(list, null).id, 7, 'default: the primary');
  assert.equal(pickCurrent(list, '123').id, 7, 'not one of yours: the primary');
  assert.equal(pickCurrent(list, 'junk').id, 7);
  assert.equal(pickCurrent([{ id: 9, name: 'B', primary: false }], null).id, 9);
  assert.equal(pickCurrent([], '1'), null);
  assert.equal(viewHref('picks', 9), '/bracket/cfp?b=9&view=picks');
  assert.equal(viewHref('bracket', null), '/bracket/cfp?view=bracket');
});

test('parseEntryId: a positive 32-bit integer or null', () => {
  assert.equal(parseEntryId('7'), 7);
  assert.equal(parseEntryId(7), 7);
  for (const bad of [undefined, null, '', 'x', '1.5', '0', '-1', ['x'], '2147483648', NaN, {}]) assert.equal(parseEntryId(bad), null, String(bad));
});

test('pickCurrent: a junk ?b is the primary', () => {
  const list = [{ id: 3, primary: false }, { id: 5, primary: true }];
  assert.equal(pickCurrent(list, 'abc').id, 5);
    assert.equal(pickCurrent(list, '3').id, 3);
});
