// lib/run/statusApply.test.mjs - the shared apply path (admin action + Watcher script) and the
// Watcher SOUL v1.5.10 cfp-status pins. DB-free: a fake tagged-template sql.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPlayerStatus, normalizeStatus } from './statusApply.js';
import { parseFlags, checkFlags, fingerprint } from '../../scripts/player-status-apply.mjs';
// The CFP is LISTED in this file (3 Dec: a football swap push goes out only for a listed game).
process.env.RUN_CFP = 'on'; process.env.RUN_CFP_LOBBY = 'on';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(path.join(REPO, rel), 'utf8');

/** Answers by statement text: player lookup, prior status, upsert, swap-alert targets. */
function fakeSql({ player = [{ id: 7 }], prior = [], targets = [] } = {}) {
  const calls = [];
  const fn = async (strings, ...values) => {
    const text = strings.join('?');
    calls.push({ text, values });
    if (/FROM players p JOIN teams/.test(text)) return player;
    if (/SELECT status FROM player_status/.test(text)) return prior;
    if (/INSERT INTO player_status/.test(text)) return [{ status: values[2], updated_at: '2026-12-10T12:00:00Z' }];
    return targets;
  };
  fn.calls = calls;
  return fn;
}

test('normalizeStatus maps the deliverable vocabulary and the stored form', () => {
  assert.equal(normalizeStatus('OUT'), 'out');
  assert.equal(normalizeStatus('Q'), 'q');
  assert.equal(normalizeStatus('OPTED_OUT'), 'opted_out');
  assert.equal(normalizeStatus('ACTIVE'), 'active');
  assert.equal(normalizeStatus('opted_out'), 'opted_out');
  assert.equal(normalizeStatus('DOUBTFUL'), null);
  assert.equal(normalizeStatus(''), null);
});

test('applyPlayerStatus: OUT writes the row as source admin / by watcher and fires the swap alert once', async () => {
  const sql = fakeSql();
  const sent = [];
  const send = async (key, recips) => { sent.push({ key, recips }); return { ok: true }; };
  // swapTargets reads its own queries; stub the alert module's send and count via sendSwapAlerts' targets.
  const r = await applyPlayerStatus({ playerId: '7', status: 'OUT', note: 'ankle', by: 'watcher' }, { sql, send });
  assert.equal(r.ok, true);
  assert.equal(r.status, 'out');
  assert.equal(r.applied, true);
  assert.equal(r.changed, true);
  const ins = sql.calls.find((c) => /INSERT INTO player_status/.test(c.text));
  assert.ok(ins, 'wrote player_status');
  assert.deepEqual(ins.values.slice(0, 5), ['cfb', 7, 'out', 'ankle', 'admin']);
  assert.equal(ins.values[5], 'watcher');
  assert.ok(r.alerted, 'swap alert path ran exactly once');
  assert.equal(sent.length, 0, 'no owners in the fake -> nothing pushed, but the alert path ran');
});

test('applyPlayerStatus: an owner holding the player gets ONE push, keyed to the change', async () => {
  const owner = [{ contest_id: 1, user_id: 5, slot: 'QB', pick: { name: 'A. Back', team: 'OSU', teamId: 3 }, lineup: null }];
  const sql = fakeSql({ targets: owner });
  const sent = [];
  const send = async (key, recips) => { sent.push({ key, recips }); return { ok: true }; };
  // No round games known -> his club has not started, so the slot can still move.
  const r = await applyPlayerStatus({ playerId: 7, status: 'out', by: 'watcher' }, { sql, send, gamesFor: async () => [] });
  assert.equal(r.ok, true);
  assert.equal(r.alerted.targets, 1);
  assert.equal(sent.length, 1, 'exactly one push');
  assert.match(sent[0].key, /^run-swap:1:7:/, 'keyed to contest, player and this change');
  assert.equal(sent[0].recips.length, 1);
});

test('applyPlayerStatus: Q and ACTIVE write but never alert (ACTIVE clears the flag)', async () => {
  for (const [status, expect] of [['Q', 'q'], ['ACTIVE', 'active']]) {
    const sql = fakeSql({ prior: [{ status: 'out' }] });
    let pushed = 0;
    const r = await applyPlayerStatus({ playerId: 7, status, by: 'watcher' }, { sql, send: async () => { pushed += 1; } });
    assert.equal(r.ok, true);
    assert.equal(r.status, expect);
    assert.equal(r.previous, 'out');
    assert.equal(r.alerted, null);
    assert.equal(pushed, 0);
  }
});

test('applyPlayerStatus refuses a bad status, a bad player and an unknown player without writing', async () => {
  const bad = fakeSql();
  assert.deepEqual(await applyPlayerStatus({ playerId: 7, status: 'DOUBTFUL' }, { sql: bad }), { ok: false, reason: 'bad_status' });
  assert.deepEqual(await applyPlayerStatus({ playerId: 'x', status: 'OUT' }, { sql: bad }), { ok: false, reason: 'bad_player' });
  assert.deepEqual(await applyPlayerStatus({ sport: 'mlb', playerId: 7, status: 'OUT' }, { sql: bad }), { ok: false, reason: 'bad_sport' });
  assert.equal(bad.calls.length, 0);
  const none = fakeSql({ player: [] });
  assert.deepEqual(await applyPlayerStatus({ playerId: 999, status: 'OUT' }, { sql: none }), { ok: false, reason: 'unknown_player' });
  assert.ok(!none.calls.some((c) => /INSERT INTO player_status/.test(c.text)));
});

test('the NFL: a status is accepted for sport nfl and looks the player up in the NFL league; mlb is still refused', async () => {
  const sql = fakeSql();
  const r = await applyPlayerStatus({ sport: 'nfl', playerId: '7', status: 'Q', note: 'hamstring', by: 'watcher' }, { sql, send: async () => ({ ok: true }) });
  assert.equal(r.ok, true);
  const lookup = sql.calls.find((c) => /FROM players p JOIN teams/.test(c.text));
  assert.ok(lookup.values.includes('nfl'), 'the league slug is the sport');
  const ins = sql.calls.find((c) => /INSERT INTO player_status/.test(c.text));
  assert.ok(ins.values.includes('nfl'), 'the row is written for sport nfl');
  assert.equal((await applyPlayerStatus({ sport: 'mlb', playerId: '7', status: 'OUT' }, { sql: fakeSql() })).reason, 'bad_sport');
  // the script's flags: nfl passes, mlb does not
  const ok = parseFlags(['--target', 'dev', '--sport', 'nfl', '--player', '7', '--status', 'OUT', '--reason', 'a b', '--source', 'https://x.test/r']);
  assert.equal(checkFlags(ok), null);
  assert.match(checkFlags({ ...ok, sport: 'mlb' }), /cfb or nfl/);
});

test('script: every flag is required, target explicit, status and player validated, fingerprint not url', () => {
  const ok = parseFlags(['--target', 'dev', '--sport', 'cfb', '--player', '7', '--status', 'OUT', '--reason', 'a b', '--source', 'https://x.test/r']);
  assert.equal(checkFlags(ok), null);
  for (const k of ['target', 'sport', 'player', 'status', 'reason', 'source']) {
    const f = { ...ok }; delete f[k];
    assert.match(checkFlags(f), new RegExp(`missing --${k}`));
  }
  assert.match(checkFlags({ ...ok, target: 'staging' }), /dev or prod/);
  assert.match(checkFlags({ ...ok, player: 'abc' }), /players\.id/);
  assert.match(checkFlags({ ...ok, source: 'not a url' }), /url/);
  assert.throws(() => parseFlags(['--player']), /needs a value/);
  assert.throws(() => parseFlags(['stray']), /unexpected/);
  assert.match(fingerprint('postgres://u:secret@h/db'), /^[0-9a-f]{12}$/);
  const src = read('scripts/player-status-apply.mjs');
  assert.ok(!/console\.log\([^)]*url\b[^)]*\)/.test(src.replace(/FINGERPRINT \$\{fingerprint\(url\)\}/, '')), 'never prints the url');
});

test('the admin action and the script share ONE function (source pin)', () => {
  const page = read('app/admin/player-status/page.js');
  const script = read('scripts/player-status-apply.mjs');
  assert.match(page, /import \{ applyPlayerStatus, STATUS_SPORTS \} from '@\/lib\/run\/statusApply'/);
  assert.match(page, /await applyPlayerStatus\(/);
  assert.match(script, /import\('\.\.\/lib\/run\/statusApply\.js'\)/);
  assert.match(script, /applyPlayerStatus\(/);
  for (const [name, src] of [['page', page], ['script', script]]) {
    assert.ok(!/\bsetStatus\(/.test(src), `${name} does not call setStatus directly`);
    assert.ok(!/\bsendSwapAlerts\(/.test(src), `${name} does not call sendSwapAlerts directly`);
  }
  const fn = read('lib/run/statusApply.js');
  assert.match(fn, /setStatus\(/);
  assert.match(fn, /sendSwapAlerts\(/);
  assert.match(fn, /source: 'admin'/);
});

test('Watcher SOUL cfp-status section: PLAINLY kept, window, script-only sources, apply_command', () => {
  const soul = read('crew/agents/watcher/SOUL.md');
  // the header version is pinned in crew/lib/watcherSoul.test.mjs (v1.5.11 onward)
  assert.ok(!/v1\.5\.9/.test(soul));
  assert.match(soul, /^PLAINLY: <one sentence>$/m);
  assert.match(soul, /The PLAINLY line: one sentence, first person/);
  assert.match(soul, /^## cfp-status \(v1\.5\.11; missed games v1\.5\.12\)$/m);
  assert.match(soul, /Dec 6 2026 - Jan 25 2027/);
  assert.match(soul, /Never ESPN\./);
  assert.match(soul, /availability comes ONLY from running `ssh sportsvyn-droplet cfp-status`/);
  assert.match(soul, /OUT\|Q\|OPTED_OUT\|ACTIVE/);
  // the APPLY line the Watcher files must be a command this script accepts (flags pinned here)
  assert.ok(soul.includes('cd ~/projects/sportsvyn && node scripts/player-status-apply.mjs --target prod --sport cfb --player <players.id> --status <OUT|Q|OPTED_OUT|ACTIVE> --reason "<one line>" --source <url>'));
  assert.match(soul, /NEVER RUN IT/);
  // every v1.5.9 rule survives
  for (const must of ['1. All droplet reads go through SSH alias', '4. One ticket per problem.', '8. Never print a secret', 'Final message (fixed shape)']) {
    assert.ok(soul.includes(must), must);
  }
});

test('applyPlayerStatus: an ACTIVE status keeps its note ("Cleared to return Sat"), and never alerts', async () => {
  const sql = fakeSql({ prior: [{ status: 'out' }] });
  const r = await applyPlayerStatus({ playerId: 7, status: 'ACTIVE', note: '  Cleared to return Sat ', by: 'admin' }, { sql });
  assert.equal(r.ok, true);
  assert.equal(r.status, 'active');
  const w = sql.calls.find((c) => /INSERT INTO player_status/.test(c.text));
  assert.ok(w.values.includes('Cleared to return Sat'), 'the trimmed note is written with the active status');
  assert.equal(r.alerted, null);
});

test('the admin page lists an Active player who carries a note', () => {
  assert.match(read('app/admin/player-status/page.js'), /ps\.status <> 'active' OR ps\.note IS NOT NULL/);
});
