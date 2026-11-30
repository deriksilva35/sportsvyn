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
  assert.deepEqual(s.opened, { runRounds: 1 });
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
