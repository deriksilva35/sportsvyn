// lib/run/footballAvailability.test.mjs - the "did he play?" rule, PURE: missed the last game, 2+ of
// the last 5, the streak count, never played, and the two sentences it prints.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availabilityOf, availabilityLine, summaryLine } from './footballAvailability.js';

const iso = (d) => `2026-11-${String(d).padStart(2, '0')}T20:00:00.000Z`;
/** newest first: 'P' played, 'D' did not */
const log = (s) => [...s].map((c, i) => ({ kickoffAt: iso(28 - i * 3), dnp: c === 'D' }));
const fmt = (i) => `d${new Date(i).getUTCDate()}`;

test('no warning when he played the last game and missed at most one of the last five', () => {
  assert.equal(availabilityOf(log('PPPPP')).warn, false);
  assert.equal(availabilityOf(log('PDPPP')).warn, false, 'one miss, not the last game');
  assert.equal(availabilityOf(log('PPPPPDDDD')).warn, false, 'misses older than the last five do not count');
  assert.equal(availabilityLine(availabilityOf(log('PPPPP')), fmt), null);
});

test('warns when he missed his team\'s last game, even one', () => {
  const av = availabilityOf(log('DPPPP'));
  assert.equal(av.warn, true);
  assert.equal(av.streak, 1);
  assert.equal(availabilityLine(av, fmt), `Last played d25 · missed 1 straight`);
});

test('warns on 2+ of the last 5 when he did play the last game, with its own sentence', () => {
  const av = availabilityOf(log('PDPDP'));
  assert.equal(av.warn, true);
  assert.equal(av.streak, 0);
  assert.equal(av.missedOfLast5, 2);
  assert.equal(availabilityLine(av, fmt), "Missed 2 of his team's last 5");
});

test('the streak counts back from the newest game and stops at the first one he played', () => {
  const av = availabilityOf(log('DDDDDPPD'));
  assert.equal(av.streak, 5);
  assert.equal(av.lastPlayedAt, iso(28 - 5 * 3));
  assert.equal(av.firstMissedAt, iso(28 - 4 * 3), 'the oldest game of the streak');
  assert.equal(availabilityLine(av, fmt), 'Last played d13 · missed 5 straight');
});

test('never played this season: warns, and says so (and a club with no games says nothing)', () => {
  const av = availabilityOf(log('DDD'));
  assert.equal(av.neverPlayed, true);
  assert.equal(av.warn, true);
  assert.equal(av.lastPlayedAt, null);
  assert.equal(availabilityLine(av, fmt), "Has not played in any of his team's 3 games");
  const none = availabilityOf([]);
  assert.deepEqual([none.warn, none.neverPlayed, none.total], [false, false, 0]);
  assert.equal(availabilityLine(none, fmt), null);
  assert.equal(summaryLine(none, fmt), null);
});

test('the summary line above the log', () => {
  assert.equal(summaryLine(availabilityOf(log('PPPPPPPPPPPP')), fmt), 'Played 12 of 12');
  assert.equal(summaryLine(availabilityOf(log('DDDDPPPPPPPP')), fmt), 'Played 8 of 12 · missed 4 straight since d19');
  assert.equal(summaryLine(availabilityOf(log('PDPPPP')), fmt), 'Played 5 of 6 · missed 1');
});
