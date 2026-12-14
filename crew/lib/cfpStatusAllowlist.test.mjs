// crew/lib/cfpStatusAllowlist.test.mjs - the live allow-list (crew/cfp-status.allowlist.json) loads clean.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAllowlist, DEFAULT_CAPS } from './cfpStatus.mjs';

const doc = JSON.parse(readFileSync(new URL('../cfp-status.allowlist.json', import.meta.url), 'utf8'));
// The exact teams.name of the twelve seeded clubs, read from PROD on 6 Dec 2026
// (team_records.playoff_seed, cfb 2026) - the rows players.current_team_id points to.
const FIELD = ['Georgia', 'Utah', 'Notre Dame', 'Wake Forest', 'Texas', 'Tennessee', 'Miami', 'BYU',
  'Indiana', 'Texas Tech', 'Iowa', 'Boise State'];

test('every url loads: https, no espn, nothing refused, at most 25', () => {
  const a = loadAllowlist(doc);
  assert.deepEqual(a.refused, []);
  assert.equal(a.urls.length, doc.urls.length);
  assert.ok(a.urls.length <= 25);
  for (const u of a.urls) assert.equal(new URL(u.url).protocol, 'https:');
});

test('one page per CFP team, named exactly as teams.name; the rest are team-less', () => {
  const teams = doc.urls.map((u) => u.team).filter((t) => t != null);
  assert.deepEqual([...teams].sort(), [...FIELD].sort());
  assert.equal(new Set(doc.urls.map((u) => u.url)).size, doc.urls.length);
});

test('caps are the defaults', () => {
  assert.deepEqual(loadAllowlist(doc).caps, { ...DEFAULT_CAPS });
});
