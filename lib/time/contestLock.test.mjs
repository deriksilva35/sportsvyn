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

test('THE BRACKET AND RUN PAGES SHOW KICKOFFS IN PT (8 Dec 2026): both gates hand the pages CONTEST_PAGE_TZ, never the reader zone', async () => {
  const { CONTEST_PAGE_TZ } = await import('./contestLock.js');
  assert.equal(CONTEST_PAGE_TZ, 'America/Los_Angeles');
  for (const f of ['../../app/bracket/cfp/gate.js', '../../app/run/cfp/gate.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(src, /tz: CONTEST_PAGE_TZ,/, `${f} hands the pages PT`);
    assert.doesNotMatch(src, /readViewerTz/, `${f} no longer reads the reader zone`);
  }
  // A first-round card: the announced 8-9 kickoff (Fri Dec 18, 5:00 PM PT) reads PT, labelled - not "8:00 PM ET".
  install();
  const { gamesFrom } = await import('../../app/bracket/cfp/load.js');
  const { cfpShape } = await import('../bracketGame/shape.js');
  const field = new Map(Array.from({ length: 12 }, (_, i) => [i + 1, 200 + i + 1]));
  const g = gamesFrom({ season: 2026, shape: cfpShape(), field }, [], CONTEST_PAGE_TZ);
  assert.equal(g['R1-8v9'].when, 'Fri Dec 18 · 5:00 PM PT');
});
