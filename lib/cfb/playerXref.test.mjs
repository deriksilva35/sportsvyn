// lib/cfb/playerXref.test.mjs - the BDL -> CFBD identity bridge.
// Pure matcher tests, plus a real-DB test of the write (jsonb merge, dry run).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { matchIdentities, applyMatches } from './playerXref.js';
import { sql } from '../db.js';

const ident = (o) => ({ bdlId: 1, firstName: 'Jackson', lastName: 'Arnold', position: 'QB', jersey: '11', teamId: 10, ...o });
const player = (o) => ({ id: 100, fullName: 'Jackson Arnold', position: 'QB', jersey: 11, teamId: 10, bdlNcaaf: null, ...o });

test('exact name + team matches', () => {
  const r = matchIdentities([ident()], [player()]);
  assert.equal(r.matched.length, 1);
  assert.equal(r.matched[0].playerId, 100);
  assert.equal(r.matched[0].via, 'name+team');
});

test('normalization: accents, punctuation and one suffix do not defeat the match', () => {
  const r = matchIdentities(
    [ident({ firstName: 'D.J.', lastName: 'Uiagalelei Jr.' })],
    [player({ fullName: 'DJ Uiagalelei' })],
  );
  assert.equal(r.matched.length, 1);
});

test('team context ties break: same name on two clubs resolves to the line\'s club', () => {
  const r = matchIdentities([ident({ teamId: 20 })], [player({ id: 100, teamId: 10 }), player({ id: 200, teamId: 20 })]);
  assert.deepEqual(r.matched.map((m) => m.playerId), [200]);
});

test('same name twice on one club: position then jersey break the tie', () => {
  const two = [player({ id: 1, position: 'QB', jersey: 11 }), player({ id: 2, position: 'WR', jersey: 11 })];
  assert.equal(matchIdentities([ident()], two).matched[0].playerId, 1);
  const jer = [player({ id: 1, position: 'WR', jersey: 5 }), player({ id: 2, position: 'WR', jersey: 11 })];
  const r = matchIdentities([ident({ position: 'WR' })], jer);
  assert.equal(r.matched[0].playerId, 2);
  assert.equal(r.matched[0].via, 'name+team+jersey');
});

test('ambiguous is skipped and reported, never guessed', () => {
  const twins = [player({ id: 1, position: 'QB', jersey: 11 }), player({ id: 2, position: 'QB', jersey: 11 })];
  const r = matchIdentities([ident()], twins);
  assert.equal(r.matched.length, 0);
  assert.equal(r.ambiguous.length, 1);
  assert.deepEqual(r.ambiguous[0].candidates, [1, 2]);
});

test('a name found only on another club is unmatched, not a name-only guess', () => {
  const r = matchIdentities([ident({ teamId: 10 })], [player({ teamId: 99 })]);
  assert.equal(r.matched.length, 0);
  assert.equal(r.unmatched.length, 1);
});

test('two BDL ids claiming one player are both conflicts', () => {
  const r = matchIdentities([ident({ bdlId: 1 }), ident({ bdlId: 2 })], [player()]);
  assert.equal(r.matched.length, 0);
  assert.equal(r.conflicts.length, 2);
});

test('already-filled: same id is "already", a different id is ambiguous and skipped', () => {
  assert.equal(matchIdentities([ident({ bdlId: 7 })], [player({ bdlNcaaf: '7' })]).already.length, 1);
  const r = matchIdentities([ident({ bdlId: 8 })], [player({ bdlNcaaf: '7' })]);
  assert.equal(r.matched.length, 0);
  assert.equal(r.ambiguous.length, 1);
});

test('dry run writes nothing: applyMatches never touches the driver', async () => {
  const boom = () => { throw new Error('driver touched on a dry run'); };
  assert.equal(await applyMatches(boom, [{ playerId: 1, bdlId: 2 }]), 0);
  assert.equal(await applyMatches(boom, [{ playerId: 1, bdlId: 2 }], { dryRun: true }), 0);
});

// ---- real DB: the merge keeps every other external_ids key --------------------
const SLUG = `zz-xref-test-${process.pid}`;
let pid = null;

after(async () => {
  if (pid != null) await sql`DELETE FROM players WHERE id = ${pid}`;
  const left = await sql`SELECT 1 FROM players WHERE slug = ${SLUG}`;
  assert.equal(left.length, 0, 'teardown left the sentinel player behind');
});

test('apply merges bdl_ncaaf and keeps other keys; a re-run and an existing id are no-ops', async () => {
  const [row] = await sql`
    INSERT INTO players (slug, full_name, external_ids)
    VALUES (${SLUG}, 'Xref Sentinel', ${JSON.stringify({ cfbd_player_id: 'zz1', other: { nested: 1 } })}::jsonb)
    RETURNING id`;
  pid = row.id;
  const n = await applyMatches(sql, [{ playerId: pid, bdlId: 424242 }], { dryRun: false });
  assert.equal(n, 1);
  const [a] = await sql`SELECT external_ids FROM players WHERE id = ${pid}`;
  assert.deepEqual(a.external_ids, { cfbd_player_id: 'zz1', other: { nested: 1 }, bdl_ncaaf: '424242' });
  // resumable: second run writes nothing and never overwrites
  const again = await applyMatches(sql, [{ playerId: pid, bdlId: 999 }], { dryRun: false });
  assert.equal(again, 0);
  const [b] = await sql`SELECT external_ids->>'bdl_ncaaf' AS v FROM players WHERE id = ${pid}`;
  assert.equal(b.v, '424242');
});
