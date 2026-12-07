// lib/time/contestLock.test.mjs - THE CONTEST LOCK LINE reads the same for everyone (7 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contestLockLabel, contestLockDay, CONTEST_LOCK_TZ } from './contestLock.js';
import { install } from '../testing/nextResolve.mjs';

const LOCK = '2026-12-19T01:00:00Z';   // Fri 18 Dec 2026, 5:00 PM PT

test('no cookie -> "Fri Dec 18 · 5:00 PM PT": the line takes no reader zone at all', () => {
  assert.equal(CONTEST_LOCK_TZ, 'America/Los_Angeles');
  assert.equal(contestLockLabel(LOCK), 'Fri Dec 18 · 5:00 PM PT');
  assert.equal(contestLockDay(LOCK), 'Fri Dec 18');
  assert.equal(contestLockLabel('2026-07-01T00:00:00Z'), 'Tue Jun 30 · 5:00 PM PT', 'PT in summer too, never PDT');
  assert.equal(contestLockLabel(null), '');
});

test('the /bracket/cfp header and nudge: lockLabel(contest) is the shared line, no tz argument', async () => {
  install();
  const { lockLabel } = await import('../../app/bracket/cfp/load.js');
  assert.equal(lockLabel({ locksAt: LOCK }), 'Fri Dec 18 · 5:00 PM PT');
  assert.equal(lockLabel(null), null);
  const load = readFileSync(new URL('../../app/bracket/cfp/load.js', import.meta.url), 'utf8');
  assert.match(load, /locksLabel: lockLabel\(contest\), nudgeWhen: lockLabel\(contest\)/, 'header and nudge read the one line');
});
