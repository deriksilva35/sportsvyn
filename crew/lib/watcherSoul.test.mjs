// crew/lib/watcherSoul.test.mjs - Watcher SOUL v1.5.11 (tue-guard) pins.
// (a) lobby-probe on every board-open and deploy run; error_page = live, hidden:<module> = soon.
// (b) a NEW app_errors signature on a lobby:* or page:* service = live on first occurrence.
// cfp-status (watcher-1.5.11): read ONLY through the cfp-status script, on its own runs; nightly without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const soul = readFileSync(new URL('../agents/watcher/SOUL.md', import.meta.url), 'utf8');

test('Watcher SOUL header is v1.5.12 and no older version string survives', () => {
  assert.match(soul.split('\n')[0], /^# Watcher \(SPORTSVŶN\) · v1\.5\.12 · Dec 1 2026$/);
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
  assert.match(soul, /On a cfp-status run only: run cfp-status via sportsvyn-droplet and write deliverables rows\./);
  assert.match(soul, /read a web page or search the web yourself/);
  for (const gone of [/plain page reads/i, /public feeds/i, /read public news/i, /official team or conference availability pages/i]) assert.doesNotMatch(soul, gone);
});

test('a cfp-status run is known ONLY from the crew-trigger line; the exact strings live in ONE place', () => {
  const block = soul.match(/CFP-STATUS TRIGGER LINES - the ONLY place these strings live[^\n]*\n((?:  .*\n)+)/);
  assert.ok(block, 'the trigger-lines block');
  const lines = block[1].trim().split('\n').map((l) => l.trim()).filter((l) => l.startsWith('trigger='));
  assert.deepEqual(lines, ['trigger=cfp-status reason=window', 'trigger=cfp-status reason=prelock match=<match_id>']);
  assert.equal(soul.split('trigger=cfp-status reason=window').length - 1, 1, 'the window line appears once');
  assert.equal(soul.split('trigger=cfp-status reason=prelock match=<match_id>').length - 1, 1, 'the prelock line appears once');
  assert.match(block[1], /starts with `trigger=cfp-status reason=prelock`, then ` match=` and a match id, a `match_id` that cfp-locks prints/);
  assert.match(soul, /ONLY when the first line `crew-trigger take sportsvyn-watcher` prints matches one of the CFP-STATUS TRIGGER LINES above/);
  assert.match(soul, /Never decide it from the clock, the date or the job text/);
  assert.match(soul, /Any other trigger line, and the 06:00 nightly, = no cfp check/);
  assert.match(soul, /cron \| deploy \| board \| ci \| asc \| manual \| cfp-status\./);
  assert.match(soul, /CrewOS's poll-triggers send them \(not OpenClaw jobs\)/);
  assert.match(soul, /A cfp-status run \(CFP-STATUS TRIGGER LINES\) is never a board run/);
  assert.doesNotMatch(soul, /job message|as their own jobs|board\.open\.at|board\.prelock|nightly only|Outside those dates/i);
});

test('cfp-status runs: 09:00 + 17:00 PT and 3 h before each lock, own budget, cfp check only; nightly unchanged', () => {
  assert.match(soul, /09:00 and 17:00 PT daily Dec 6 2026 - Jan 25 2027, plus an automatic run 3 h before each CFP lock \(one per match\)/);
  assert.match(soul, /A cfp-status run does the cfp check and nothing else/);
  assert.match(soul, /\$0\.10 per cfp-status run/);
  assert.match(soul, /Nightly 06:00 PT \(30 runs\/month\): adds PROVIDER and COST rules\. Unchanged; it never does the cfp-status check\./);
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

test('rule 6: the monthly cap is CrewOS\'s, never a number in the SOUL (ops review, #123)', () => {
  const rule6 = soul.split('\n').find((l) => l.startsWith('6. Budget:'));
  assert.match(rule6, /the monthly cap set in CrewOS\./);
  assert.doesNotMatch(rule6, /monthly cap \$\d/);
});

test('prelock runs check the two clubs of their match only; window runs every alive club', () => {
  assert.match(soul, /a WINDOW run checks every club alive in the open \(else the next\) CFP Run round/);
  assert.match(soul, /A PRELOCK run checks ONLY the two clubs of its match: run `cfp-locks`, find the match_id from the trigger line/);
  assert.match(soul, /ignore every excerpt about any other club/);
  assert.match(soul, /A prelock match_id that cfp-locks does not list = no proposals/);
});

test('v1.5.12: lobby-probe status=warn (token) = one soon ticket keyed by the fingerprint, NEEDS DERIK; expired = SETUP', () => {
  assert.match(soul, /status=warn \(exit 0, v1\.5\.12\) is the probe's login token, never the lobby/);
  assert.match(soul, /key = the SUMMARY's `fingerprint=` value \(probe-token-expiring \| probe-token-expiry-unknown\), a NEEDS DERIK hand step/);
  assert.match(soul, /reason=token_expired \(exit 2\) is SETUP, key lobby-probe/);
});

test('v1.5.12: cfp-status picks the missed players (cap 20, ranked); window = missed:, prelock = its match in missed_by_match:', () => {
  assert.match(soul, /then one `missed: \{\.\.\.\}` line, then one `missed_by_match: \{\.\.\.\}` line, then its SUMMARY/);
  assert.match(soul, /cfp-status picks the players to check for you - never add, drop or re-rank any/);
  assert.match(soul, /ranked by season PPR average \(per game played\) highest first, then the longest current miss streak, then the most recent miss, and at most 20 are checked per run/);
  assert.match(soul, /A candidate is a QB\/RB\/WR\/TE on a club in scope who has played this season and missed his team's last game or 2\+ of its last 5/);
  assert.match(soul, /A WINDOW run uses the `missed:` line \(the round's clubs\); a PRELOCK run uses ONLY the entry of its match_id in `missed_by_match:`/);
  assert.match(soul, /every player in `checked` gets a status check this run/);
  assert.match(soul, /none = name him in summary\.scan as `missed games, no source: <player> \(<team>\)`, never a proposal/);
  assert.match(soul, /WHAT line says `checked <checked> of <candidates>; skipped <skipped>` \(e\.g\. checked 20 of 279; skipped 259\)/);
  assert.match(soul, /deliverable's summary carries `missed: "checked <checked> of <candidates>; skipped <skipped>"` and `next_skipped` \(the up-to-5 names exactly as printed\)/);
  assert.match(soul, /apply_command, missed, next_skipped\}\}/);
});
