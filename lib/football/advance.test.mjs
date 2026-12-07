// lib/football/advance.test.mjs - the CFP advance's pure parts (run-cfp-1 piece E).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stageDone, parseImportOutput, journalLine, cfbSeasonOf, kickUnitName, ADVANCE_UNIT } from './advance.js';

const fin = (n, s = 'final') => Array.from({ length: n }, () => ({ status: s }));

test('stageDone: needs the whole round on the books, a final, and nothing still to play', () => {
  assert.equal(stageDone('first_round', fin(4)), true);
  assert.equal(stageDone('first_round', [...fin(3), { status: 'live' }]), false);
  assert.equal(stageDone('first_round', [...fin(3), { status: 'scheduled' }]), false);
  assert.equal(stageDone('first_round', fin(3)), false, 'one game of four not listed yet: not over');
  assert.equal(stageDone('quarterfinal', [...fin(2), ...fin(2, 'scheduled')]), false, 'Dec 30 played, Jan 1 not');
  assert.equal(stageDone('quarterfinal', fin(4)), true);
  assert.equal(stageDone('final', fin(1)), true);
  assert.equal(stageDone('final', fin(1, 'postponed')), false, 'nothing decided');
  assert.equal(stageDone('nope', fin(4)), false);
  assert.equal(stageDone('semifinal', []), false);
});

test('the January games belong to the autumn season', () => {
  assert.equal(cfbSeasonOf(new Date('2027-01-25T04:00:00Z')), 2026);
  assert.equal(cfbSeasonOf(new Date('2026-12-06T20:00:00Z')), 2026);
});

const OK = `TARGET x | FP y | APPLY | seeds from CFBD

2026: 11 postseason games in our schedule
  seeds 12 clubs (CFBD)

  round                  games
  First Round              4
  Quarterfinal             4
  Semifinal                0
  National Championship    0
  placed by: playoff 8

  would write 8 stage(s), 12 seed(s)

APPLIED  staged 8 | seeds 12 | unplaced 0

  the run
    first_round    CREATED id=7 · 8 clubs alive of 12 · locks 2026-12-18T22:00
    quarterfinal   round-incomplete (0 of 4)
`;

test('the import output reads back into one summary and one journal line', () => {
  const s = parseImportOutput(OK);
  assert.equal(s.applied, true);
  assert.equal(s.staged, 8);
  assert.equal(s.seeded, 12);
  assert.equal(s.opened.runRounds, 1);
  assert.equal(s.opened.rounds.length, 1);
  assert.deepEqual(s.unplaced, []);
  assert.equal(journalLine(s, { trigger: 'event' }), '[cfb-advance] event staged 8 / opened {run rounds 1} / unplaced none');
});

test('UNPLACED games are named in the line (the alert path)', () => {
  const s = parseImportOutput(OK.replace('\n  the run', '\n  COULD NOT PLACE (left as they are):\n    cfb-2026-post-w1-a-b  [x]\n\n  the run'));
  assert.deepEqual(s.unplaced, ['cfb-2026-post-w1-a-b']);
  assert.match(journalLine(s, { trigger: 'timer' }), /UNPLACED cfb-2026-post-w1-a-b$/);
});

test('a refusal and a run that never applied say so instead of pretending', () => {
  assert.equal(journalLine(parseImportOutput('REFUSE: database url missing in env'), { trigger: 'manual' }), '[cfb-advance] manual REFUSED: database url missing in env');
  assert.match(journalLine(parseImportOutput('nothing'), { trigger: 'timer' }), /DID NOT APPLY/);
});

test('the nothing-to-do apply line still parses as applied (the daily timer must not alert before selection day)', () => {
  const s = parseImportOutput('2026: 0 postseason games\n  nothing to import\n\nAPPLIED  staged 0 | seeds 0 | unplaced 0\n');
  assert.equal(s.applied, true);
  assert.equal(journalLine(s, { trigger: 'timer' }), '[cfb-advance] timer staged 0 / opened {run rounds 0} / unplaced none');
});

test('the kick unit is named for season and stage; it starts the cfb-advance event unit', () => {
  assert.equal(kickUnitName(2026, 'quarterfinal'), 'sportsvyn-cfb-advance-kick-2026-quarterfinal');
  assert.equal(ADVANCE_UNIT, 'sportsvyn-cfb-advance@event.service');
});

test('the poller kicks the CFP advance with the CFB finals, contained; the unit template is the deploy folder', () => {
  const read = (f) => readFileSync(fileURLToPath(new URL(`../../${f}`, import.meta.url)), 'utf8');
  const index = read('services/live-poller/index.mjs');
  assert.match(index, /import \{ kickIfStageDone \} from '\.\.\/\.\.\/lib\/football\/advanceKick\.js';/);
  assert.match(index, /if \(lg\.slug === 'cfb' && r\.finalIds\?\.length\) \{\s*try \{ await kickIfStageDone\(sql, r\.finalIds, \{ log \}\); \} catch/);
  const tpl = read('services/cfb-advance/systemd/sportsvyn-cfb-advance@.service');
  assert.match(tpl, /^WorkingDirectory=%h\/deploy\/sportsvyn\/current$/m);
  assert.match(tpl, /services\/cfb-advance\/index\.mjs --trigger %i$/m);
  assert.match(read('services/cfb-advance/systemd/sportsvyn-cfb-advance.timer'), /^Unit=sportsvyn-cfb-advance@timer\.service$/m);
  // the service spawns the CFB import, never the MLB one
  assert.match(read('services/cfb-advance/index.mjs'), /scripts\/cfb-postseason-import\.mjs/);
  assert.doesNotMatch(read('services/cfb-advance/index.mjs'), /mlb-postseason-import/);
});

// ---- THE TWO OPERATOR CHECKS (6 Dec 2026): CFBD listing deadline, Rd 1 open ----
import {
  listingVerdict, CFP_LISTING_DEADLINE, unlistedEventId, roundOpenEventId, etDay,
} from './advance.js';
import { copyFor } from '../push/copy.js';

test('listing verdict: listed beats everything; none before the deadline waits; at/after it is overdue', () => {
  const deadline = CFP_LISTING_DEADLINE[2026];
  assert.equal(deadline, '2026-12-10T20:00:00Z');            // Thu 10 Dec 12:00 PT
  assert.equal(listingVerdict({ listed: 4, now: '2026-12-12T00:00:00Z', deadline }), 'listed');
  assert.equal(listingVerdict({ listed: 0, now: '2026-12-10T19:59:59Z', deadline }), 'waiting');
  assert.equal(listingVerdict({ listed: 0, now: '2026-12-10T20:05:00Z', deadline }), 'overdue');
  assert.equal(listingVerdict({ listed: 0, now: '2026-12-10T20:05:00Z', deadline: null }), 'no-deadline');
});

test('the overdue push is once per ET day; the round push once per round', () => {
  assert.equal(unlistedEventId(2026, '2026-12-10T20:05:00Z'), 'ops-cfp-unlisted:2026:2026-12-10');
  assert.equal(unlistedEventId(2026, '2026-12-11T13:00:00Z'), 'ops-cfp-unlisted:2026:2026-12-11');
  assert.equal(etDay('2026-12-11T03:00:00Z'), '2026-12-10');   // still Thursday in the East
  assert.equal(roundOpenEventId(2026, 'first_round'), 'ops-cfp-round-open:2026:first_round');
});

test('every ops-cfp push the job sends has copy (an unknown prefix is silently skipped)', () => {
  for (const id of ['ops-cfp-unplaced:2026:x', unlistedEventId(2026), roundOpenEventId(2026, 'first_round')]) {
    const c = copyFor(id);
    assert.ok(c && c.title && c.body, `copy for ${id}`);
  }
  assert.match(copyFor('ops-cfp-unlisted:2026:2026-12-10').body, /CFP games still not in CFBD - run manual fallback/);
  assert.match(copyFor('ops-cfp-round-open:2026:first_round').body, /CFP Rd 1 open - turn on RUN_CFP_LOBBY/);
});

test('the import output names the round it created; the journal line carries the CFBD count', () => {
  const text = 'APPLIED  staged 4 | seeds 12 | unplaced 0\n\n  the run\n    first_round    CREATED id=9 · 8 clubs alive of 12 · locks 2026-12-19T01:00\n    quarterfinal   no-series-yet\n';
  const s = parseImportOutput(text);
  assert.deepEqual(s.opened.rounds, ['first_round']);
  s.listed = 0; s.listing = 'overdue';
  assert.match(journalLine(s, { trigger: 'timer' }), /\/ cfbd cfp games 0 OVERDUE$/);
});

test('the job wires both checks, never inserts, never flips the flag; the timer also runs at 20:05Z', () => {
  const read = (f) => readFileSync(fileURLToPath(new URL(`../../${f}`, import.meta.url)), 'utf8');
  const src = read('services/cfb-advance/index.mjs');
  assert.match(src, /listingVerdict\(/);
  assert.match(src, /s\.listing === 'overdue'\) await unlistedAlert\(\)/);
  assert.match(src, /s\.opened\.rounds\.includes\('first_round'\)\) await roundOpenAlert\('first_round'\)/);
  assert.doesNotMatch(src, /cfp-manual-schedule\.mjs['"],/);           // never spawned
  assert.doesNotMatch(src, /INSERT INTO matches/);
  assert.doesNotMatch(src, /process\.env\.RUN_CFP_LOBBY\s*=(?!=)|api\.vercel\.com/);
  const timer = read('services/cfb-advance/systemd/sportsvyn-cfb-advance.timer');
  assert.match(timer, /^OnCalendar=\*-\*-\* 13:00:00 UTC$/m);
  assert.match(timer, /^OnCalendar=\*-\*-\* 20:05:00 UTC$/m);
});
