// lib/run/submitSix.test.mjs - the Submit six state (pure) and its server write (DEV, sentinel rows).
// Sentinel season 2093, users / contest under this run's mark; after() removes them and asserts it.
// NOTHING is created on PROD (this file never reads PROD_DATABASE_URL).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureMark } from '../testing/fixtureMark.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
(function loadEnv(p) {
  let t; try { t = readFileSync(p, 'utf8'); } catch { return; }
  for (const line of t.split('\n')) {
    const s = line.trim(); if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('='); if (eq < 0) continue;
    const k = s.slice(0, eq).trim();
    let v = s.slice(eq + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
})(path.join(REPO, '.env.local'));

const { submitState, sixSignature, markerOf } = await import('./submitSix.js');
const { runSport } = await import('./sports.js');
const { sql } = await import('../db.js');
const { submitSix } = await import('./submitSixDb.js');

const pick = (id) => ({ playerId: String(id), teamId: 1, kind: 'WR', name: `p${id}` });
const six = (sport, n, base = 100) => Object.fromEntries(runSport(sport).slots.slice(0, n).map((s, i) => [s, pick(base + i)]));

for (const sport of ['cfb', 'nfl']) {
  test(`${sport}: Pick N more -> Submit six -> Submitted -> Submit changes`, () => {
    const slots = runSport(sport).slots;
    assert.equal(slots.length, 6);
    // fewer than six: "Pick N more", disabled
    let st = submitState({ lineup: six(sport, 4), sport });
    assert.deepEqual([st.state, st.label, st.enabled, st.empty], ['pick_more', 'Pick 2 more', false, 2]);
    assert.equal(submitState({ lineup: {}, sport }).label, 'Pick 6 more');
    // full, never submitted
    const full = six(sport, 6);
    st = submitState({ lineup: full, sport });
    assert.deepEqual([st.state, st.label, st.enabled], ['submit', 'Submit six', true]);
    // submitted and unchanged
    const marker = { at: '2026-12-26T00:00:00.000Z', sig: sixSignature(full, slots) };
    st = submitState({ lineup: full, sport, marker });
    assert.deepEqual([st.state, st.label, st.enabled], ['submitted', 'Submitted \u2713', false]);
    // a swap -> Submit changes
    const swapped = { ...full, [slots[0]]: pick(999) };
    st = submitState({ lineup: swapped, sport, marker });
    assert.deepEqual([st.state, st.label, st.enabled], ['submit_changes', 'Submit changes', true]);
    // a clear -> Pick 1 more (must be full to resubmit)
    const cleared = { ...full }; delete cleared[slots[1]];
    assert.equal(submitState({ lineup: cleared, sport, marker }).label, 'Pick 1 more');
    // putting the submitted players back = the submitted six again
    assert.equal(submitState({ lineup: { ...swapped, [slots[0]]: full[slots[0]] }, sport, marker }).state, 'submitted');
  });
}

test('markerOf reads only a well-formed marker', () => {
  assert.equal(markerOf(null), null);
  assert.equal(markerOf({ six_submit: 'x' }), null);
  assert.deepEqual(markerOf({ six_submit: { at: 'a', sig: 's' }, other: 1 }), { at: 'a', sig: 's' });
});

// ---------------------------------------------------------------- the server write
const MARK = fixtureMark('submit6');
const SEASON = 2093;
const users = [];
let contestId = null;
let settledId = null;
const NOW = new Date('2093-12-10T12:00:00Z');

async function wipe() {
  for (const c of await sql`SELECT id FROM contests WHERE game_type = 'run' AND season_year = ${SEASON} AND meta->>'mark' = ${MARK.run}`) {
    await sql`DELETE FROM contest_entries WHERE contest_id = ${c.id}`;
    await sql`DELETE FROM contests WHERE id = ${c.id}`;
  }
  if (users.length) await sql`DELETE FROM users WHERE id = ANY(${users})`;
}

before(async () => {
  for (const tag of ['a', 'b', 'c']) {
    const [u] = await sql`INSERT INTO users (email, handle) VALUES (${MARK.email(tag)}, ${MARK.handle(tag)}) RETURNING id`;
    users.push(u.id);
  }
  const mk = async (day, settled) => (await sql`
    INSERT INTO contests (game_type, sport, season_year, week, puzzle_date, board, opens_at, locks_at, settles_at, settled, meta)
    VALUES ('run', 'nfl', ${SEASON}, NULL, ${day}, '[]'::jsonb, ${new Date(NOW.getTime() - 86_400_000).toISOString()},
            ${new Date(NOW.getTime() + 86_400_000).toISOString()}, ${new Date(NOW.getTime() + 3 * 86_400_000).toISOString()},
            ${settled}, ${JSON.stringify({ mark: MARK.run, round: 'wild_card', roundIndex: 1, preview: true })}::jsonb)
    RETURNING id`)[0].id;
  contestId = await mk('2093-12-10', false);
  settledId = await mk('2093-12-09', true);
});

after(async () => {
  await wipe();
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM contests WHERE meta->>'mark' = ${MARK.run}`;
  assert.equal(n, 0, 'sentinel contests removed');
});

const setSix = (uid, cid, lineup, meta = {}) => sql`
  INSERT INTO contest_entries (contest_id, user_id, lineup, meta)
  VALUES (${cid}, ${uid}, ${JSON.stringify(lineup)}::jsonb, ${JSON.stringify(meta)}::jsonb)
  ON CONFLICT (contest_id, user_id) DO UPDATE SET lineup = EXCLUDED.lineup, meta = EXCLUDED.meta`;
const readEntry = async (uid, cid) => (await sql`SELECT lineup, meta, submitted_at, updated_at FROM contest_entries WHERE contest_id = ${cid} AND user_id = ${uid}`)[0];

test('submitSix: refuses fewer than six, writes nothing', async () => {
  await setSix(users[0], contestId, six('nfl', 4));
  const r = await submitSix(users[0], contestId, { now: NOW });
  assert.deepEqual([r.ok, r.reason, r.empty], [false, 'incomplete', 2]);
  assert.equal((await readEntry(users[0], contestId)).meta.six_submit, undefined);
});

test('submitSix: a full six stores the marker and touches nothing else (submitted_at is the tie-break, not ours)', async () => {
  const lineup = six('nfl', 6);
  await setSix(users[0], contestId, lineup, { keep: 'me' });
  const before = await readEntry(users[0], contestId);
  const r = await submitSix(users[0], contestId, { now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.submittedAt, NOW.toISOString());
  const after = await readEntry(users[0], contestId);
  assert.equal(after.meta.keep, 'me', 'jsonb || is shallow: a sibling meta key survives');
  assert.equal(after.meta.six_submit.at, NOW.toISOString());
  assert.deepEqual(after.lineup, before.lineup);
  assert.equal(String(after.submitted_at), String(before.submitted_at), 'submitted_at (last write) untouched');
  assert.equal(String(after.updated_at), String(before.updated_at));
  assert.equal(submitState({ lineup: after.lineup, sport: 'nfl', marker: markerOf(after.meta) }).state, 'submitted');
  // an edit afterwards reads as Submit changes, server-truthfully
  const edited = { ...after.lineup, qb: pick(777) };
  await sql`UPDATE contest_entries SET lineup = ${JSON.stringify(edited)}::jsonb WHERE contest_id = ${contestId} AND user_id = ${users[0]}`;
  const e2 = await readEntry(users[0], contestId);
  assert.equal(submitState({ lineup: e2.lineup, sport: 'nfl', marker: markerOf(e2.meta) }).state, 'submit_changes');
  // and submitting again makes it Submitted again
  assert.equal((await submitSix(users[0], contestId, { now: NOW })).ok, true);
  const e3 = await readEntry(users[0], contestId);
  assert.equal(submitState({ lineup: e3.lineup, sport: 'nfl', marker: markerOf(e3.meta) }).state, 'submitted');
});

test("submitSix: only ever the caller's own six - another user's entry is never written", async () => {
  await setSix(users[1], contestId, six('nfl', 6, 300));
  // user c has no entry at all: refused, and b's row is untouched
  const r = await submitSix(users[2], contestId, { now: NOW });
  assert.deepEqual([r.ok, r.reason], [false, 'incomplete']);
  assert.equal((await readEntry(users[1], contestId)).meta.six_submit, undefined);
  // a is submitted; b still is not
  assert.ok((await readEntry(users[0], contestId)).meta.six_submit);
});

test('submitSix: allowed with a player locked; refused once settled, on a missing round, and for a league the reader is not in', async () => {
  // (locked players do not matter to the marker: it reads the lineup, never the clock)
  await setSix(users[1], settledId, six('nfl', 6));
  assert.equal((await submitSix(users[1], settledId, { now: NOW })).reason, 'settled');
  assert.equal((await submitSix(users[1], 2_000_000_000, { now: NOW })).reason, 'no_board');
  assert.equal((await submitSix(users[1], contestId, { now: new Date('2093-01-01T00:00:00Z') })).reason, 'not_open');
  const r = await submitSix(users[1], contestId, { now: NOW, leagueId: 2_000_000_000, joinFirst: true });
  assert.deepEqual([r.ok, r.reason], [false, 'not_entered']);
});
