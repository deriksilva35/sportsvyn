// lib/run/status.test.mjs - availability rules, the merge rule, the swap alert,
// the admin door and the migration. DB-free: a fake tagged-template sql.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canAdd, statusFor, setStatus, isBlocking, STATUSES } from './status.js';
import { swapTargets, sendSwapAlerts } from './statusAlerts.js';
import { renderCopy, PUSH_COPY } from '../push/copy.js';
// The CFP is LISTED in this file (3 Dec: a football swap push goes out only for a listed game).
process.env.RUN_CFP = 'on'; process.env.RUN_CFP_LOBBY = 'on';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(path.join(REPO, rel), 'utf8');

/** A fake sql: records the call and answers from a queue of row sets. */
function fakeSql(...answers) {
  const calls = [];
  const fn = async (strings, ...values) => {
    calls.push({ text: strings.join('?'), values });
    return answers.length ? answers.shift() : [];
  };
  fn.calls = calls;
  return fn;
}

test('canAdd: out and opted_out refuse with a reason; q warns; active/absent pass', () => {
  assert.deepEqual(canAdd('out'), { ok: false, reason: 'player_out', warning: null });
  assert.deepEqual(canAdd('opted_out'), { ok: false, reason: 'player_opted_out', warning: null });
  assert.equal(canAdd('q').ok, true);
  assert.equal(canAdd('q').warning, 'Questionable');
  assert.equal(canAdd('q', 'ankle').warning, 'Questionable · ankle');
  for (const s of ['active', undefined, null]) assert.deepEqual(canAdd(s), { ok: true, reason: null, warning: null });
  assert.deepEqual(STATUSES.filter(isBlocking), ['out', 'opted_out']);
});

test('statusFor: keys by string id, dedupes, and skips the query for no ids', async () => {
  const none = fakeSql();
  assert.equal((await statusFor('cfb', [], { sql: none })).size, 0);
  assert.equal(none.calls.length, 0);
  const s = fakeSql([{ player_id: 7, status: 'out', note: null, source: 'admin', updated_at: 'x', updated_by: 'a' }]);
  const m = await statusFor('cfb', [7, '7', 8], { sql: s });
  assert.equal(m.get('7').status, 'out');
  assert.equal(m.has('8'), false);
  assert.deepEqual(s.calls[0].values.at(-1), [7, 8]);
});

test('setStatus: changed compares against the previous status (no row = active)', async () => {
  const s = fakeSql([], [{ status: 'out', updated_at: new Date(1000) }]);
  const r = await setStatus({ sport: 'cfb', playerId: 7, status: 'out' }, { sql: s });
  assert.equal(r.changed, true);
  assert.equal(r.previous, 'active');
  const s2 = fakeSql([{ status: 'out' }], [{ status: 'out', updated_at: new Date(2000) }]);
  assert.equal((await setStatus({ sport: 'cfb', playerId: 7, status: 'out' }, { sql: s2 })).changed, false);
  await assert.rejects(() => setStatus({ sport: 'cfb', playerId: 7, status: 'hurt' }, { sql: s }));
});

test('merge rule: a refused provider write reports applied false; an ADMIN row always wins over the feed (3 Dec)', async () => {
  const s = fakeSql([{ status: 'active' }], []); // the upsert WHERE matched nothing
  const r = await setStatus({ sport: 'cfb', playerId: 7, status: 'out', source: 'provider', observedAt: '2026-01-01' }, { sql: s });
  assert.equal(r.applied, false);
  assert.equal(r.status, 'active');
  const text = s.calls[1].text;
  assert.match(text, /player_status\.source = 'provider'/);
  assert.doesNotMatch(text, /player_status\.updated_at </, 'a provider never replaces an admin row, however old');
  assert.match(text, /\? = 'admin'/);
});

const PICK = (id, teamId = 5) => ({ contest_id: id, board: [], meta: {}, user_id: 100 + id, slot: 'bat1', pick: { playerId: '7', teamId, name: 'A. Back', team: 'OSU' } });

test('swapTargets: nothing for q/active; an unlocked slot is alerted with its own key', async () => {
  assert.deepEqual(await swapTargets({ sport: 'cfb', playerId: 7, status: 'q', version: 1 }, { sql: fakeSql() }), []);
  const t = await swapTargets({ sport: 'cfb', playerId: 7, status: 'opted_out', version: 55 },
    { sql: fakeSql([PICK(1), PICK(2)]), gamesFor: async () => [] });
  assert.deepEqual(t.map((x) => x.eventKey), ['run-swap:1:7:55', 'run-swap:2:7:55']);
  assert.equal(t[0].params.status, 'OPTED OUT');
});

test('swapTargets: a slot whose club has started is sealed and not alerted', async () => {
  const started = async () => [{ status: 'live', homeTeamId: 5, awayTeamId: 6, kickoffAt: '2020-01-01T00:00:00Z' }];
  const t = await swapTargets({ sport: 'cfb', playerId: 7, status: 'out', version: 1 }, { sql: fakeSql([PICK(1, 5)]), gamesFor: started });
  assert.deepEqual(t, []);
});

test('sendSwapAlerts: one claim per contest+player+change, one recipient per owner; replay reuses the key', async () => {
  const sent = [];
  const send = async (key, recips) => { sent.push([key, recips.map((r) => r.userId)]); return { sent: recips.length }; };
  const run = () => sendSwapAlerts({ sport: 'cfb', playerId: 7, status: 'out', version: 9 },
    { sql: fakeSql([PICK(1), { ...PICK(1), slot: 'bat2' }]), gamesFor: async () => [], send });
  await run(); await run();
  assert.deepEqual(sent[0], ['run-swap:1:7:9', [101]], 'owner listed once even holding him twice');
  assert.equal(sent[0][0], sent[1][0], 'a replay of the same change reuses the claim key (notifyPersonalized sends once)');
  const later = await sendSwapAlerts({ sport: 'cfb', playerId: 7, status: 'out', version: 10 },
    { sql: fakeSql([PICK(1)]), gamesFor: async () => [], send });
  assert.equal(later.sent[0].key, 'run-swap:1:7:10', 'a later change is a new key');
});

test('copy: run-swap renders with its params and fits the lock screen', () => {
  const c = renderCopy('run-swap:1:7:9', { player: 'A. Back', status: 'OUT', club: 'OSU' });
  assert.match(c.body, /A\. Back is OUT\. Swap him before OSU kicks off\./);
  assert.ok(PUSH_COPY['run-swap'].title.length <= 30);
});

test('admin page: gated action, sport cfb or nfl (the league of the same slug), and blocking statuses trigger the alert', () => {
  const src = read('app/admin/player-status/page.js');
  assert.match(src, /'use server';\s*await requireAdmin\(\);/);
  assert.match(src, /l\.slug = \$\{SPORT\}/);
  assert.match(src, /STATUS_SPORTS\.includes/);
  assert.match(src, /applyPlayerStatus\(/); // blocking statuses alert inside the shared function (statusApply.test.mjs)
});

test('migration 156: table shape and unique (sport, player_id)', () => {
  const m = read('migrations/156_player_status.sql');
  assert.match(m, /REFERENCES players\(id\)/);
  assert.match(m, /status IN \('active', 'q', 'out', 'opted_out'\)/);
  assert.match(m, /source IN \('provider', 'admin'\)/);
  assert.match(m, /UNIQUE \(sport, player_id\)/);
});

test('swapTargets (3 Dec): no push for a TEST round, nor for a football game open by link but not listed', async () => {
  const P = (id, meta) => ({ contest_id: id, board: [], meta, user_id: 100 + id, slot: 'qb', pick: { playerId: '7', teamId: 5, name: 'A. Back', team: 'OSU' } });
  const t = await swapTargets({ sport: 'cfb', playerId: 7, status: 'out', version: 9 },
    { sql: fakeSql([P(1, { preview: true }), P(2, {})]), gamesFor: async () => [] });
  assert.deepEqual(t.map((x) => x.contestId), [2], 'the TEST round is skipped');
  const prev = process.env.RUN_CFP_LOBBY;
  try {
    delete process.env.RUN_CFP_LOBBY;
    assert.deepEqual(await swapTargets({ sport: 'cfb', playerId: 7, status: 'out', version: 9 },
      { sql: fakeSql([P(2, {})]), gamesFor: async () => [] }), [], 'unlisted: no push');
  } finally { process.env.RUN_CFP_LOBBY = prev; }
});

test('THE INJURY LINE: the status label once, " · ", then the note without its own copy of the label', async () => {
  const { statusLine, cleanNote, stripStatusPrefix } = await import('./status.js');
  const cases = [
    ['Questionable', 'Questionable - Questionable - Gibbs was limited in practice', 'Questionable · Gibbs was limited in practice'],
    ['Questionable', 'Questionable: Gibbs (hamstring) did not practice', 'Questionable · Gibbs (hamstring) did not practice'],
    ['Questionable', 'QUESTIONABLE — Gibbs was limited', 'Questionable · Gibbs was limited'],
    ['Questionable', 'Gibbs was limited Wednesday', 'Questionable · Gibbs was limited Wednesday'],
    ['Questionable', 'Questionable · Gibbs was limited', 'Questionable · Gibbs was limited'],
    ['Questionable', 'Questionable', 'Questionable'],
    ['Questionable', null, 'Questionable'],
    ['Questionable', 'Questionably fast', 'Questionable · Questionably fast'],
  ];
  for (const [label, note, want] of cases) {
    assert.equal(statusLine(label, note), want, String(note));
    assert.equal(statusLine(label, want.replace(/^Questionable · /, '') === want ? note : want), want, 'idempotent');
  }
  assert.equal(stripStatusPrefix('Out', 'Out: Out - knee'), 'knee');
  assert.equal(cleanNote('Out: Out - Lions placed him on the report'), 'Out · Lions placed him on the report');
  assert.equal(cleanNote('Out · Lions placed him'), 'Out · Lions placed him', 'already clean stays');
  assert.equal(cleanNote('Ankle sprain, week to week'), 'Ankle sprain, week to week', 'no prefix stays');
  assert.equal(cleanNote(cleanNote('IR - IR - knee')), 'IR · knee');
  assert.equal(cleanNote(null), null);
  assert.equal(canAdd('q', 'Questionable - Questionable - Gibbs was limited').warning, 'Questionable · Gibbs was limited');
  assert.equal(canAdd('q', 'Doubtful - Doubtful - knee').warning, 'Doubtful · knee');
});
