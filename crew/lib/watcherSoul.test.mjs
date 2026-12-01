// crew/lib/watcherSoul.test.mjs - Watcher SOUL v1.5.11 (tue-guard) pins.
// (a) lobby-probe on every board-open and deploy run; error_page = live, hidden:<module> = soon.
// (b) a NEW app_errors signature on a lobby:* or page:* service = live on first occurrence.
// cfp-status (watcher-1.5.11): read ONLY through the cfp-status script, on its own runs; nightly without it.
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
  assert.match(soul, /game-watch, lobby-probe, /);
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

test('cfp-status: the script is the only reader; no free web reading survives from v1.5.10', () => {
  assert.match(soul, /game-watch, lobby-probe, cfp-locks, cfp-status\. Every script/);
  assert.match(soul, /availability comes ONLY from running `ssh sportsvyn-droplet cfp-status` \(no arguments\)/);
  assert.match(soul, /Never ESPN\./);
  assert.match(soul, /cites a source URL that cfp-status RETURNED in this run/);
  assert.match(soul, /No URL from cfp-status, no proposal/);
  assert.match(soul, /During the cfp-status window only: run cfp-status via sportsvyn-droplet and write deliverables rows\./);
  assert.match(soul, /read a web page or search the web yourself/);
  for (const gone of [/plain page reads/i, /public feeds/i, /read public news/i, /official team or conference availability pages/i]) assert.doesNotMatch(soul, gone);
});

test('cfp-status runs are their own jobs: 09:00 + 17:00 PT, 3 h before each lock, own budget; nightly without it', () => {
  assert.match(soul, /09:00 and 17:00 PT daily, plus one run 3 h before each CFP lock \(lock times from `cfp-locks`\)/);
  assert.match(soul, /as their own jobs or through the poll-triggers board\.open\.at \/ board\.prelock/);
  assert.match(soul, /whether CrewOS fired it as its own job or through the poll-triggers board\.open\.at \/ board\.prelock/);
  assert.match(soul, /A cfp-status run does the cfp check and nothing else/);
  assert.match(soul, /\$0\.10 per cfp-status run/);
  assert.match(soul, /Nightly 06:00 PT \(30 runs\/month\): adds PROVIDER and COST rules\. Unchanged; it excludes the cfp-status check\./);
  assert.match(soul, /Every other run never does it, the 06:00 nightly included/);
  assert.doesNotMatch(soul, /nightly only|nightly 06:00 PT run only/i);
});

test('deliverables: ask-first via exit.publish, kind cfp-status, the APPLY line exactly', () => {
  assert.match(soul, /OUTPUT: ASK-FIRST, via exit\.publish like the Data Keeper\. One `deliverables` row per proposed change, status = waiting, kind "cfp-status"/);
  assert.ok(soul.includes('`cd ~/projects/sportsvyn && node scripts/player-status-apply.mjs --target prod --sport cfb --player <players.id> --status <OUT|Q|OPTED_OUT|ACTIVE> --reason "<one line>" --source <url>`'));
  assert.match(soul, /NEVER RUN IT/);
});

test('every script the SOUL names is registered in dispatch and the CLI table', () => {
  const dispatch = readFileSync(new URL('../bin/dispatch', import.meta.url), 'utf8');
  for (const n of ['lobby-probe', 'cfp-locks', 'cfp-status']) {
    assert.match(dispatch, new RegExp(`^ALLOWED=\\(.*\\b${n}\\b`, 'm'), n);
  }
});
