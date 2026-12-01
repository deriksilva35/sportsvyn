// crew/lib/watcherSoul.test.mjs - Watcher SOUL v1.5.11 (tue-guard) pins.
// (a) lobby-probe on every board-open and deploy run; error_page = live, hidden:<module> = soon.
// (b) a NEW app_errors signature on a lobby:* or page:* service = live on first occurrence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const soul = readFileSync(new URL('../agents/watcher/SOUL.md', import.meta.url), 'utf8');

test('Watcher SOUL header is v1.5.11 and no older version string survives', () => {
  assert.match(soul.split('\n')[0], /^# Watcher \(SPORTSVŶN\) · v1\.5\.11 · Dec 1 2026$/);
  assert.ok(!/v1\.5\.9\b/.test(soul));
  assert.match(soul, /^PLAINLY: <one sentence>$/m);
});

test('lobby-probe is an allowed read and runs on every board and deploy run', () => {
  assert.match(soul, /game-watch, lobby-probe\. Every script/);
  assert.match(soul, /on a board or deploy run, lobby-probe next/);
  assert.match(soul, /run it on EVERY board run \(board-state open or locks_in\) and EVERY deploy run/);
});

test('lobby-probe severities: error_page = live, hidden:<module> = soon, exit 2 is never a lobby ticket', () => {
  assert.match(soul, /reason=error_page = ticket severity live, key `lobby`/);
  assert.match(soul, /reason=hidden:<a,b> = one ticket per module, severity soon, key `lobby:<module>`/);
  assert.match(soul, /Exit 2 is a probe problem, never a lobby ticket/);
});

test('new lobby:* / page:* app_errors signature = live on first occurrence, overriding rule 5', () => {
  assert.match(soul, /starts with `lobby:` or `page:` and shows new=1 or more/);
  assert.match(soul, /severity live on its FIRST occurrence/);
  assert.match(soul, /The one exception is the section "lobby \+ page errors" below/);
  assert.match(soul, /Rule 4 still holds/);
});

test('the script the SOUL names exists in dispatch', () => {
  const cli = readFileSync(new URL('./cli.mjs', import.meta.url), 'utf8');
  assert.match(cli, /'lobby-probe': \['\.\/lobbyProbe\.mjs'/);
});
